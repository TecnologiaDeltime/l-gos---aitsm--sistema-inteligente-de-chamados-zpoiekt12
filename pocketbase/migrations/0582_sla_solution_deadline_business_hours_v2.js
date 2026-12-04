/// <reference path="../pb_data/types.d.ts" />
/**
 * 0582 — Reaplicação DEFINITIVA do recálculo do prazo de solução por expediente.
 *
 * A 0579 gravou nada (parse NaN), a 0580 foi aplicada com parser quebrado e a
 * 0581 tinha DOIS defeitos que a fizeram rodar "com sucesso" sem gravar nada:
 *   (a) findRecordsByFilter(..., limit 0, offset 0) — LIMIT 0 devolve ZERO
 *       registros no JSVM, então o loop nunca processou chamado nenhum;
 *   (b) addBusinessMinutes somava 24h ao cursor ao esgotar a janela do dia —
 *       o cursor caía exatamente no FIM da janela do dia seguinte, o teste
 *       "cursor >= win.end" disparava de novo e o loop pulava um dia por
 *       iteração (prazo absurdo anos à frente).
 * Correções nesta versão:
 *   - Consulta PAGINADA em lotes de 200 (nunca limit 0);
 *   - Loop de expediente ancorado no CALENDÁRIO LOCAL: ao esgotar a janela,
 *     o cursor fica no fim dela e o avanço é por dateKey + 1 dia — a próxima
 *     iteração reancora o cursor no INÍCIO da janela do próximo dia útil;
 *   - Guard estourado => falha ALTA (log + contagem), nunca prazo absurdo;
 *   - Parse normalizado (espaço -> "T"; sem sufixo = UTC — mantido da 0581);
 *   - Soma sla_pause_total_minutes ao prazo da atividade;
 *   - Base = "created" do chamado (mesma base do hook de criação);
 *   - NUNCA encurta prazo já gravado (só grava se o novo for MAIOR);
 *   - Pula Resolvido/Encerrado/Cancelado e atividades deleted=true/active=false;
 *   - Idempotente: segunda execução produz o mesmo valor => sem gravação.
 */
migrate(
  (app) => {
    // --- Expediente da empresa operadora (espelha A1_sla_business_hours.js) ---
    let cs = null
    try {
      const rows = app.findRecordsByFilter('company_settings', 'id != ""', '', 1, 0)
      if (rows && rows.length > 0) cs = rows[0]
    } catch (_) {}

    if (!cs) {
      console.log('[0582] sem company_settings — calendário contínuo, nada a recalcular')
      return
    }

    const TZ_OFFSET_SAO_PAULO_MIN = -180

    /** Datetimes do PocketBase vêm como "2026-12-04 16:18:00.719Z" (espaço, não "T"). */
    function parsePbDate(s) {
      if (!s) return NaN
      let str = String(s).trim()
      if (!str) return NaN
      str = str.replace(' ', 'T')
      if (!/[Zz]|[+-]\d{2}:?\d{2}$/.test(str)) str += 'Z'
      const ms = new Date(str).getTime()
      return isNaN(ms) ? NaN : ms
    }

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

    function nextLocalDateKey(dateKey) {
      const d = new Date(new Date(dateKey + 'T00:00:00Z').getTime() + 24 * 3600 * 1000)
      return (
        d.getUTCFullYear() +
        '-' +
        ('0' + (d.getUTCMonth() + 1)).slice(-2) +
        '-' +
        ('0' + d.getUTCDate()).slice(-2)
      )
    }

    /**
     * Prazo por expediente (loop CORRIGIDO): ao esgotar a janela do dia o cursor
     * permanece no fim dela e o avanço é pelo CALENDÁRIO LOCAL (dateKey + 1 dia);
     * a iteração seguinte reancora o cursor no INÍCIO da janela do próximo dia
     * com expediente. Guard estourado => null (falha visível, nunca prazo absurdo).
     */
    function addBusinessMinutes(fromMs, minutes, week, holidays, offsetMin) {
      let remaining = minutes
      let guard = 0
      let cursorMs = fromMs
      let lastDateKey = localDateKey(cursorMs, offsetMin)
      let win = windowOnDate(week, holidays, lastDateKey, offsetMin)
      while (remaining > 0 && guard < 500) {
        guard++
        if (!win) {
          lastDateKey = nextLocalDateKey(lastDateKey)
          win = windowOnDate(week, holidays, lastDateKey, offsetMin)
          continue
        }
        if (cursorMs < win.start) {
          cursorMs = win.start
        }
        if (cursorMs >= win.end) {
          lastDateKey = nextLocalDateKey(lastDateKey)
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
        cursorMs = win.end
        lastDateKey = nextLocalDateKey(lastDateKey)
        win = windowOnDate(week, holidays, lastDateKey, offsetMin)
      }
      if (remaining > 0) {
        console.error(
          '[0582] guard de 500 iterações estourou no chamado — prazo NÃO calculado (falha visível, nada gravado)',
        )
        return null
      }
      return new Date(cursorMs).toISOString()
    }

    const week = buildWeek(cs.get('business_hours'))
    if (!week) {
      console.log('[0582] sem expediente configurado — nada a recalcular')
      return
    }
    const holidays = buildHolidays(cs.get('holidays'))
    let offsetMin = TZ_OFFSET_SAO_PAULO_MIN
    const tz = cs.getString('timezone') || ''
    if (tz && tz !== 'America/Sao_Paulo') {
      const offParsed = parseInt(tz, 10)
      if (!isNaN(offParsed)) offsetMin = offParsed * 60
    }

    // Consulta PAGINADA (o limit 0 da 0581 devolvia ZERO registros no JSVM).
    const BATCH = 200
    const MAX_TOTAL = 5000
    let adjusted = 0
    let kept = 0
    let skipped = 0
    let guardFailed = 0
    let processed = 0
    let offset = 0

    while (offset < MAX_TOTAL) {
      let batch = []
      try {
        batch = app.findRecordsByFilter(
          'tickets',
          "status != 'Resolvido' && status != 'Encerrado' && status != 'Cancelado' && sla_solution_deadline != ''",
          '-created',
          BATCH,
          offset,
        )
      } catch (qErr) {
        console.error('[0582] falha na consulta paginada: ' + qErr)
        break
      }
      if (!batch || batch.length === 0) break

      for (const rec of batch) {
        processed++
        try {
          const curSdStr = rec.getString('sla_solution_deadline') || ''
          const curSdMs = parsePbDate(curSdStr)
          if (isNaN(curSdMs)) {
            skipped++
            continue
          }

          // SLA da atividade (subatividade > atividade; pula deleted=true/active=false)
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
          if (sol <= 0) sol = 240

          const pauseTotalMin = rec.getInt('sla_pause_total_minutes') || 0
          const createdMs = parsePbDate(rec.getString('created'))
          if (isNaN(createdMs)) {
            skipped++
            continue
          }

          const newSd = addBusinessMinutes(
            createdMs,
            sol + pauseTotalMin,
            week,
            holidays,
            offsetMin,
          )
          if (!newSd) {
            guardFailed++
            continue
          }
          const newSdMs = new Date(newSd).getTime()

          if (newSdMs > curSdMs) {
            rec.set('sla_solution_deadline', newSd)
            app.save(rec)
            adjusted++
            console.log(
              '[0582] prazo de solução estendido p/ expediente: #' +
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
          console.error('[0582] erro no chamado ' + rec.id + ': ' + err)
        }
      }

      offset += batch.length
      if (batch.length < BATCH) break
    }

    console.log(
      '[0582] concluído: ' +
        processed +
        ' processado(s), ' +
        adjusted +
        ' estendido(s), ' +
        kept +
        ' em conformidade, ' +
        skipped +
        ' sem data válida, ' +
        guardFailed +
        ' com guard estourado — nenhum prazo encurtado',
    )
  },
  (app) => {
    console.log('[0582] rollback — nada a desfazer (recálculo nunca encurta prazo)')
  },
)
