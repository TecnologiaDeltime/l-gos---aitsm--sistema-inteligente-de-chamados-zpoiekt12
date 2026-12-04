/// <reference path="../pb_data/types.d.ts" />
/**
 * 0579 — Recalcula o prazo de SOLUÇÃO de chamados abertos para respeitar o
 * expediente da empresa operadora (company_settings.business_hours).
 *
 * Cenário: chamados criados/categorizados ANTES do deploy de
 * ticket_on_create.js (v0.0.639) gravaram sla_solution_deadline em calendário
 * contínuo (created + N minutos corridos) — o SLA "vencia" à noite, fora do
 * expediente. Ex.: #CLI-001 - 00006 (Trocar teclado no computador) criado
 * 16:18 de 04/12 com prazo 00:18 do dia 05/12, fora da janela de operação.
 *
 * Regras de segurança:
 *  - Nunca ENCURTA um prazo já gravado (só alonga, nunca encurta).
 *  - Some as pausas acumuladas (sla_pause_total_minutes) ao prazo da atividade.
 *  - A base do cálculo é o "created" do chamado (mesma base do hook de criação).
 *  - Não toca chamados Resolvidos/Encerrados/Cancelados (histórico preservado).
 *  - Não altera sla_response_deadline (a resposta já foi dada no caso-alvo e o
 *    prazo de resposta é curto demais para cruzar o fim do expediente).
 *  - Idempotente: após o alongamento, o novo prazo já contém o tempo-útil do
 *    original, então uma segunda execução produz o mesmo valor e não muda nada.
 *
 * O prazo de solução por expediente é calculado com a MESMA rotina dos hooks
 * de runtime (A1_sla_business_hours.js), replicada inline porque o JSVM roda
 * cada migração em escopo isolado e helpers globais não são visíveis aqui.
 */
migrate(
  (app) => {
    // --- Expediente da empresa operadora (espelha bhGetCompanySettings) ---
    let cs = null
    try {
      const rows = app.findRecordsByFilter('company_settings', 'id != ""', '', 1, 0)
      if (rows && rows.length > 0) cs = rows[0]
    } catch (_) {}

    if (!cs) {
      console.log('[0579] sem company_settings — calendário contínuo, nada a recalcular')
      return
    }

    const TZ_OFFSET_SAO_PAULO_MIN = -180

    function parseHHMM(s) {
      if (!s) return -1
      const m = String(s)
        .trim()
        .match(/^(\d{1,2}):(\d{2})$/)
      if (!m) return -1
      const h = parseInt(m[1], 10)
      const mi = parseInt(m[2], 10)
      if (isNaN(h) || isNaN(mi) || h > 24 || mi > 59) return -1
      return h * 60 + mi
    }

    function parseJsonSafe(raw) {
      if (!raw) return null
      if (typeof raw === 'object') return raw
      try {
        return JSON.parse(raw)
      } catch (_) {
        return null
      }
    }

    function buildWeek(raw) {
      const parsed = parseJsonSafe(raw)
      if (!parsed) return null
      const week = []
      for (let d = 0; d < 7; d++) {
        const day = parsed[String(d)] || parsed[d] || null
        const enabled = !!(day && (day.enabled === true || day.enabled === 'true'))
        const start = day ? parseHHMM(day.start) : -1
        const end = day ? parseHHMM(day.end) : -1
        const hasWindow = enabled && start >= 0 && end > start
        week.push({ enabled: hasWindow, start: hasWindow ? start : -1, end: hasWindow ? end : -1 })
      }
      for (let k = 0; k < 7; k++) {
        if (week[k].enabled) return week
      }
      return null
    }

    function buildHolidays(raw) {
      const parsed = parseJsonSafe(raw)
      if (!parsed || !parsed.length) return null
      const set = {}
      for (let i = 0; i < parsed.length; i++) {
        const item = parsed[i]
        if (!item) continue
        const dateStr = typeof item === 'string' ? item : String(item.date || '')
        const ymd = dateStr.match(/^(\d{4})-(\d{2})-(\d{2})/)
        if (ymd) set[ymd[1] + '-' + ymd[2] + '-' + ymd[3]] = true
        else {
          const md = dateStr.match(/^(\d{1,2})\/(\d{1,2})$/)
          if (md) set['*-' + ('0' + md[2]).slice(-2) + '-' + ('0' + md[1]).slice(-2)] = true
          else set[dateStr] = true
        }
      }
      let count = 0
      for (const key in set) count++
      return count > 0 ? set : null
    }

    function isHoliday(holidays, utcMs, offsetMin) {
      if (!holidays) return false
      const d = new Date(utcMs + offsetMin * 60000)
      const y = d.getUTCFullYear()
      const mo = ('0' + (d.getUTCMonth() + 1)).slice(-2)
      const da = ('0' + d.getUTCDate()).slice(-2)
      if (holidays[y + '-' + mo + '-' + da]) return true
      if (holidays['*-' + mo + '-' + da]) return true
      return false
    }

    function windowOnDate(week, holidays, dateKey, offsetMin) {
      const d = new Date(dateKey + 'T00:00:00Z')
      const day = week[d.getUTCDay()]
      if (!day || !day.enabled) return null
      const dayUtcMs = d.getTime()
      if (isHoliday(holidays, dayUtcMs - offsetMin * 60000, offsetMin)) return null
      const startUtcMs = dayUtcMs - offsetMin * 60000 + day.start * 60000
      const endUtcMs = dayUtcMs - offsetMin * 60000 + day.end * 60000
      return { start: startUtcMs, end: endUtcMs }
    }

    function localDateKey(utcMs, offsetMin) {
      const d = new Date(utcMs + offsetMin * 60000)
      return (
        d.getUTCFullYear() +
        '-' +
        ('0' + (d.getUTCMonth() + 1)).slice(-2) +
        '-' +
        ('0' + d.getUTCDate()).slice(-2)
      )
    }

    /** Prazo por expediente: retorna ISO string UTC (calendário contínuo se sem semana válida). */
    function addBusinessMinutes(fromMs, minutes, week, holidays, offsetMin) {
      let remaining = minutes
      let guard = 0
      let cursorMs = fromMs
      let lastDateKey = localDateKey(cursorMs, offsetMin)
      let win = windowOnDate(week, holidays, lastDateKey, offsetMin)
      while (remaining > 0 && guard < 500) {
        guard++
        if (!win) {
          cursorMs += 24 * 3600 * 1000
          let nk = localDateKey(cursorMs, offsetMin)
          if (nk === lastDateKey) {
            cursorMs += 6 * 3600 * 1000
            nk = localDateKey(cursorMs, offsetMin)
          }
          lastDateKey = nk
          win = windowOnDate(week, holidays, nk, offsetMin)
          continue
        }
        if (cursorMs < win.start) {
          cursorMs = win.start
        }
        if (cursorMs >= win.end) {
          cursorMs += 24 * 3600 * 1000
          lastDateKey = localDateKey(cursorMs, offsetMin)
          win = windowOnDate(week, holidays, lastDateKey, offsetMin)
          continue
        }
        const availableMin = Math.floor((win.end - cursorMs) / 60000)
        if (availableMin >= remaining) {
          cursorMs += remaining * 60000
          remaining = 0
          break
        }
        remaining -= availableMin
        cursorMs = win.end + 24 * 3600 * 1000
        lastDateKey = localDateKey(cursorMs, offsetMin)
        win = windowOnDate(week, holidays, lastDateKey, offsetMin)
      }
      return new Date(cursorMs).toISOString()
    }

    const week = buildWeek(cs.get('business_hours'))
    if (!week) {
      console.log('[0579] sem expediente configurado — nada a recalcular')
      return
    }
    const holidays = buildHolidays(cs.get('holidays'))
    let offsetMin = TZ_OFFSET_SAO_PAULO_MIN
    const tz = cs.getString('timezone') || ''
    if (tz && tz !== 'America/Sao_Paulo') {
      const offParsed = parseInt(tz, 10)
      if (!isNaN(offParsed)) offsetMin = offParsed * 60
    }

    // Chamados ainda abertos (fora dos status finais) — histórico de finalizados intacto.
    const open = app.findRecordsByFilter(
      'tickets',
      "status != 'Resolvido' && status != 'Encerrado' && status != 'Cancelado' && sla_solution_deadline != ''",
      '-created',
      0,
      0,
    )

    let adjusted = 0
    let kept = 0

    for (const rec of open) {
      try {
        const curSdStr = rec.getString('sla_solution_deadline') || ''
        const curSdMs = curSdStr ? new Date(curSdStr).getTime() : NaN
        if (isNaN(curSdMs)) continue

        // SLA da atividade (subatividade > atividade; pula deleted/active=false)
        const subId = rec.getString('subcategory') || ''
        const catId = rec.getString('category') || ''
        let sol = 0
        if (subId) {
          try {
            const sub = app.findRecordById('tkt_categories', subId)
            if (sub && !sub.getBool('deleted') && sub.getBool('active') !== false) {
              sol = sub.getInt('sla_solution_minutes') || 0
            }
          } catch (_) {}
        }
        if (catId && sol <= 0) {
          try {
            const main = app.findRecordById('tkt_categories', catId)
            if (main && !main.getBool('deleted') && main.getBool('active') !== false) {
              sol = main.getInt('sla_solution_minutes') || 0
            }
          } catch (_) {}
        }
        if (sol <= 0) sol = 240 // padrão do sistema

        const pauseTotalMin = rec.getInt('sla_pause_total_minutes') || 0
        const createdStr = rec.getString('created') || ''
        const createdMs = createdStr ? new Date(createdStr).getTime() : NaN
        if (isNaN(createdMs)) continue

        const newSd = addBusinessMinutes(createdMs, sol + pauseTotalMin, week, holidays, offsetMin)
        const newSdMs = new Date(newSd).getTime()

        // NUNCA encurtar: só grava se o novo prazo for MAIOR que o atual
        if (newSdMs > curSdMs) {
          rec.set('sla_solution_deadline', newSd)
          app.save(rec)
          adjusted++
          console.log(
            '[0579] prazo de solução estendido p/ expediente: #' +
              (rec.getString('number') || rec.id) +
              ' | ' +
              curSdStr +
              ' -> ' +
              newSd,
          )
        } else {
          kept++
        }
      } catch (err) {
        console.error('[0579] erro no chamado ' + rec.id + ': ' + err)
      }
    }

    console.log(
      '[0579] concluído: ' +
        adjusted +
        ' prazo(s) estendido(s), ' +
        kept +
        ' já em conformidade — nenhum prazo encurtado',
    )
  },
  (app) => {
    // rollback: nada a desfazer (recálculo nunca encurta prazo)
    console.log('[0579] rollback — nada a desfazer')
  },
)
