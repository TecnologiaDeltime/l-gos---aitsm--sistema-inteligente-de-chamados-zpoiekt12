/// <reference path="../pb_data/types.d.ts" />
/**
 * 0583 — Reaplicação FINAL do recálculo do prazo de solução por expediente.
 *
 * Histórico: a 0579 gravou nada (parse NaN com espaço em vez de "T"), a 0580
 * foi aplicada com o parser quebrado, a 0581 tinha findRecordsByFilter com
 * limit 0 (zero registros) e a 0582 — apesar de marcada como aplicada — não
 * produziu log [0582] nenhum nem alterou prazos (chamado CLI-001 - 00006
 * continuou com deadline 2026-12-05 00:18:02.838Z, fora da janela 09:00–18:00).
 *
 * Correções garantidas nesta versão:
 *   - Parse normalizado (espaço -> "T"; sem sufixo de fuso = UTC);
 *   - Consulta PAGINADA em lotes de 100 com filtro id != "" (nunca limit 0);
 *   - Loop de expediente ancorado no CALENDÁRIO LOCAL: ao esgotar a janela do
 *     dia o cursor fica no fim dela e o avanço é dateKey + 1 dia; a próxima
 *     iteração reancora o cursor no INÍCIO da janela do próximo dia útil
 *     (seg–sex 09:00–18:00 conforme company_settings);
 *   - Guard estourado => falha VISÍVEL (log + contagem), nada gravado;
 *   - Soma sla_pause_total_minutes ao prazo da atividade (em MINUTOS — os
 *     campos sla_*_time de contracts são minutos, seed 240 = 4h);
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
      console.log('[0583] sem company_settings — calendário contínuo, nada a recalcular')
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
     * Prazo por expediente: cursor ancorado no calendário LOCAL. Ao esgotar a
     * janela do dia ele fica no fim dela e o avanço é dateKey + 1 dia; a
     * iteração seguinte reancora o cursor no INÍCIO da janela do próximo dia
     * com expediente. Guard estourado => null (falha visível, nada gravado).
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
          '[0583] guard de 500 iterações estourou — prazo NÃO calculado (falha visível, nada gravado)',
        )
        return null
      }
      return new Date(cursorMs).toISOString()
    }

    const week = buildWeek(cs.get('business_hours'))
    if (!week) {
      console.log('[0583] sem expediente configurado — nada a recalcular')
      return
    }
    const holidays = buildHolidays(cs.get('holidays'))
    let offsetMin = TZ_OFFSET_SAO_PAULO_MIN
    const tz = cs.getString('timezone') || ''
    if (tz && tz !== 'America/Sao_Paulo') {
      const offParsed = parseInt(tz, 10)
      if (!isNaN(offParsed)) offsetMin = offParsed * 60
    }

    // Consulta PAGINADA (limit 0 na API do PocketBase devolve ZERO registros).
    const BATCH = 100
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
          "id != \"\" && status != 'Resolvido' && status != 'Encerrado' && status != 'Cancelado' && sla_solution_deadline != ''",
          '-created',
          BATCH,
          offset,
        )
      } catch (qErr) {
        console.error('[0583] falha na consulta paginada: ' + qErr)
        break
      }
      if (!batch || batch.length === 0) {
        if (processed === 0) console.log('[0583] nenhum chamado aberto com prazo para recalcular')
        break
      }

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
              '[0583] prazo de solução estendido p/ expediente: #' +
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
          console.error('[0583] erro no chamado ' + rec.id + ': ' + err)
        }
      }

      offset += batch.length
      if (batch.length < BATCH) break
    }

    console.log(
      '[0583] concluído: ' +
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
    console.log('[0583] rollback — nada a desfazer (recálculo nunca encurta prazo)')
  },
)
