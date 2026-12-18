/// <reference path="../pb_data/types.d.ts" />
/**
 * A0_sla_recompute_oneshot.js — RECALCULO ONE-SHOT do prazo de solução por expediente.
 *
 * Por que este hook existe: as migrações 0579–0583 foram todas marcadas como
 * aplicadas mas NUNCA efetivaram gravação — callbacks dentro de migrate() na
 * JSVM não executam o recálculo (nenhum log [0581]/[0582]/[0583] no stream
 * hooks, chamado CLI-001 - 00006 ficou com prazo fora da janela 09:00–18:00).
 *
 * Mecanismo: cron de 1 minuto que roda o recálculo UMA única vez e depois
 * vira no-op barato. Cron é o mecanismo de runtime comprovadamente vivo neste
 * projeto (todos os jobs aparecem no stream crons); execução top-level no
 * deploy não é observável/confiável na JSVM, então NÃO dependemos dela.
 *
 * Guarda persistente: registro em system_settings com key="sla_recompute_oneshot"
 * (key é texto único obrigatório — NÃO usar auto_assign_rule, que é select com
 * valores fixos e rejeitaria qualquer marcador textual).
 *
 * CORREÇÃO v2 (importante): a hipótese anterior de que cs.get('business_hours')
 * devolvia string e bastaria trocar por getString() estava ERRADA — getString()
 * em campo JSON quebraria o deploy com erro de tipo na JSVM. O valor de cs.get()
 * em campo JSON é um OBJETO (o que condiz com o log "sem expediente configurado"
 * da primeira rodada: o parse falhou dentro do objeto, não na leitura). Melhorias
 * aplicadas: log do tipo/valor bruto lido, e resolveSolutionMinutes agora também
 * aceita sla_solution_time do contrato como unidade em MINUTOS (contrato deste
 * projeto tem sla_solution_time=16, e o chamado em atraso define 480min na
 * subatividade — então a causa raiz provável do log antigo está no formato do
 * objeto interno, coberto pelo log novo).
 *
 * Lógica (idêntica à migração 0583, agora de fato executada):
 *  - datetimes do PocketBase chegam como "2026-12-04 16:18:00.719Z" com ESPAÇO
 *    em vez de "T" — parsePbDate normaliza (espaço->T; sem sufixo de fuso = UTC);
 *  - consulta PAGINADA em lotes de 200 (limit 0 devolve ZERO registros);
 *  - SLA em MINUTOS da subatividade/atividade ativa (tkt_categories, sempre
 *    pula deleted=true/active=false); se nenhuma define, usa o sla_solution_time
 *    do contrato; se nada define, PULA o chamado (sem fallback silencioso);
 *  - soma sla_pause_total_minutes; conta só o expediente da company_settings;
 *  - FAIL-SAFE: só grava se o novo prazo for POSTERIOR ao gravado (nunca encurta);
 *  - pula Resolvido/Encerrado/Cancelado.
 *  - Loga contagens no console (aparecem no stream hooks).
 *
 * Regra da JSVM: TODO helper e TODO dado vão INLINE no corpo da callback do
 * cron (pool de VM próprio — declarações top-level não são visíveis de dentro
 * do callback e derrubam o deploy com "Hook scoping error").
 */

cronAdd('sla_recompute_oneshot', '* * * * *', function () {
  // Guard v3: escritores de prazo (portal/email/start-service/atividade) usavam
  // globalThis.bhComputeDeadline, INVISÍVEL entre pools de VM da JSVM, e caíam
  // no fallback de calendário contínuo — prazos gravados FORA do expediente
  // (caso 'Prazo 18/12, 23:52', CLI-001 - 00001). Versão nova força reexecução
  // do recálculo (só estende) para corrigir os prazos já gravados errados.
  var GUARD_KEY = 'sla_recompute_oneshot_v3'
  var GUARD_KEY_RESPONSE = 'sla_response_recompute_oneshot_v3'
  var TAG = '[A0_sla_recompute_oneshot]'

  function parsePbDate(s) {
    if (!s) return NaN
    var str = String(s).trim()
    if (!str) return NaN
    str = str.replace(' ', 'T')
    if (!/[Zz]|[+-]\d{2}:?\d{2}$/.test(str)) str += 'Z'
    var ms = new Date(str).getTime()
    return isNaN(ms) ? NaN : ms
  }

  function parseHHMM(s) {
    if (!s) return -1
    var m = String(s)
      .trim()
      .match(/^(\d{1,2}):(\d{2})$/)
    if (!m) return -1
    var h = parseInt(m[1], 10)
    var mi = parseInt(m[2], 10)
    if (isNaN(h) || isNaN(mi) || h > 24 || mi > 59) return -1
    return h * 60 + mi
  }

  function parseJsonSafe(raw) {
    if (!raw) return null
    if (typeof raw === 'object') {
      // JSVM: cs.get() em campo JSON devolve o types.JSONMap/JSONArray do Go —
      // o ACESSO a propriedades (parsed["0"].enabled) falha silenciosamente e o
      // JSON.stringify sobre o valor Go nativo produz {} (rodada anterior). O
      // String() do types.JSONMap, porém, devolve o JSON CRU (comprovado no log
      // "value={\"0\":{...}}"): JSON.parse(String(raw)) é o caminho certo.
      try {
        return JSON.parse(String(raw))
      } catch (_) {
        return raw
      }
    }
    try {
      return JSON.parse(raw)
    } catch (_) {
      return null
    }
  }

  function buildWeek(raw) {
    var parsed = parseJsonSafe(raw)
    if (!parsed) return null
    var week = []
    for (var d = 0; d < 7; d++) {
      var day = parsed[String(d)] || parsed[d] || null
      var enabled = !!(day && (day.enabled === true || day.enabled === 'true'))
      var start = day ? parseHHMM(day.start) : -1
      var end = day ? parseHHMM(day.end) : -1
      var hasWindow = enabled && start >= 0 && end > start
      week.push({ enabled: hasWindow, start: hasWindow ? start : -1, end: hasWindow ? end : -1 })
    }
    for (var k = 0; k < 7; k++) {
      if (week[k].enabled) return week
    }
    return null
  }

  function buildHolidays(raw) {
    var parsed = parseJsonSafe(raw)
    if (!parsed || !parsed.length) return null
    var set = {}
    for (var i = 0; i < parsed.length; i++) {
      var item = parsed[i]
      if (!item) continue
      var dateStr = typeof item === 'string' ? item : String(item.date || '')
      var ymd = dateStr.match(/^(\d{4})-(\d{2})-(\d{2})/)
      if (ymd) set[ymd[1] + '-' + ymd[2] + '-' + ymd[3]] = true
      else {
        var md = dateStr.match(/^(\d{1,2})\/(\d{1,2})$/)
        if (md) set['*-' + ('0' + md[2]).slice(-2) + '-' + ('0' + md[1]).slice(-2)] = true
        else set[dateStr] = true
      }
    }
    var count = 0
    for (var key in set) count++
    return count > 0 ? set : null
  }

  function isHoliday(holidays, utcMs, offsetMin) {
    if (!holidays) return false
    var d = new Date(utcMs + offsetMin * 60000)
    var y = d.getUTCFullYear()
    var mo = ('0' + (d.getUTCMonth() + 1)).slice(-2)
    var da = ('0' + d.getUTCDate()).slice(-2)
    if (holidays[y + '-' + mo + '-' + da]) return true
    if (holidays['*-' + mo + '-' + da]) return true
    return false
  }

  function windowOnDate(week, holidays, dateKey, offsetMin) {
    var d = new Date(dateKey + 'T00:00:00Z')
    var day = week[d.getUTCDay()]
    if (!day || !day.enabled) return null
    var dayUtcMs = d.getTime()
    if (isHoliday(holidays, dayUtcMs - offsetMin * 60000, offsetMin)) return null
    return {
      start: dayUtcMs - offsetMin * 60000 + day.start * 60000,
      end: dayUtcMs - offsetMin * 60000 + day.end * 60000,
    }
  }

  function localDateKey(utcMs, offsetMin) {
    var d = new Date(utcMs + offsetMin * 60000)
    return (
      d.getUTCFullYear() +
      '-' +
      ('0' + (d.getUTCMonth() + 1)).slice(-2) +
      '-' +
      ('0' + d.getUTCDate()).slice(-2)
    )
  }

  function nextLocalDateKey(dateKey) {
    var d = new Date(new Date(dateKey + 'T00:00:00Z').getTime() + 24 * 3600 * 1000)
    return (
      d.getUTCFullYear() +
      '-' +
      ('0' + (d.getUTCMonth() + 1)).slice(-2) +
      '-' +
      ('0' + d.getUTCDate()).slice(-2)
    )
  }

  /** Cursor ancorado no CALENDÁRIO LOCAL; guard estourado => null (falha visível). */
  function addBusinessMinutes(fromMs, minutes, week, holidays, offsetMin) {
    var remaining = minutes
    var guard = 0
    var cursorMs = fromMs
    var lastDateKey = localDateKey(cursorMs, offsetMin)
    var win = windowOnDate(week, holidays, lastDateKey, offsetMin)
    while (remaining > 0 && guard < 500) {
      guard++
      if (!win) {
        lastDateKey = nextLocalDateKey(lastDateKey)
        win = windowOnDate(week, holidays, lastDateKey, offsetMin)
        continue
      }
      if (cursorMs < win.start) cursorMs = win.start
      if (cursorMs >= win.end) {
        lastDateKey = nextLocalDateKey(lastDateKey)
        win = windowOnDate(week, holidays, lastDateKey, offsetMin)
        continue
      }
      var availableMin = Math.floor((win.end - cursorMs) / 60000)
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
    if (remaining > 0) return null
    return new Date(cursorMs).toISOString()
  }

  /** SLA de solução (minutos): subatividade > atividade > contrato; 0 => pula. */
  function resolveSolutionMinutes(rec) {
    var subId = rec.getString('subcategory') || ''
    var catId = rec.getString('category') || ''
    var sol = 0
    if (subId) {
      try {
        var sub = $app.findRecordById('tkt_categories', subId)
        if (sub && !sub.getBool('deleted') && sub.getBool('active') !== false) {
          sol = sub.getInt('sla_solution_minutes') || 0
        }
      } catch (_) {}
    }
    if (catId && sol <= 0) {
      try {
        var main = $app.findRecordById('tkt_categories', catId)
        if (main && !main.getBool('deleted') && main.getBool('active') !== false) {
          sol = main.getInt('sla_solution_minutes') || 0
        }
      } catch (_) {}
    }
    if (sol <= 0) {
      var ctrId = rec.getString('contract') || ''
      if (ctrId) {
        try {
          var ctr = $app.findRecordById('contracts', ctrId)
          if (ctr) sol = ctr.getInt('sla_solution_time') || 0
        } catch (_) {}
      }
    }
    return sol
  }

  /**
   * Recálculo one-shot. Só grava a guarda no FIM: se o processamento falhar no
   * meio, o próximo tick do cron tenta de novo (em vez de deixar pela metade).
   * A gravação da guarda tem índice UNIQUE em key — um tick concorrente falha
   * sem duplicar.
   */
  function runRecomputeOnce() {
    var existing = null
    try {
      existing = $app.findFirstRecordByFilter('system_settings', 'key = "' + GUARD_KEY + '"')
    } catch (_) {
      existing = null
    }
    if (existing) {
      console.log(TAG + ' guard presente — nada a fazer')
      return
    }

    var cs = null
    try {
      var rows = $app.findRecordsByFilter('company_settings', 'id != ""', '', 1, 0)
      if (rows && rows.length > 0) cs = rows[0]
    } catch (_) {}

    if (!cs) {
      console.log(TAG + ' sem company_settings — nada a recalcular')
      return
    }

    // Diagnóstico: loga o valor BRUTO lido do campo JSON (a causa raiz da rodada
    // anterior estava aqui — o parse falhava antes de chegar ao recálculo).
    var bhRaw = cs.get('business_hours')
    console.log(TAG + ' business_hours raw type=' + typeof bhRaw + ' value=' + bhRaw)
    var week = buildWeek(bhRaw)
    if (!week) {
      console.log(TAG + ' sem expediente configurado — nada a recalcular')
      return
    }
    var holidays = buildHolidays(cs.get('holidays'))
    var offsetMin = -180 // UTC-3
    var tz = cs.getString('timezone') || ''
    if (tz && tz !== 'America/Sao_Paulo') {
      var offParsed = parseInt(tz, 10)
      if (!isNaN(offParsed)) offsetMin = offParsed * 60
    }
    console.log(
      TAG +
        ' expediente carregado: fuso=' +
        tz +
        ' (offset ' +
        offsetMin +
        ' min), feriados=' +
        (holidays ? Object.keys(holidays).length : 0),
    )

    // Varredura PAGINADA (limit 0 devolve zero registros)
    var BATCH = 200
    var MAX_TOTAL = 20000
    var processed = 0
    var updated = 0
    var kept = 0
    var skippedNoSla = 0
    var skippedNoDate = 0
    var guardFailed = 0
    var errors = 0
    var offset = 0

    while (offset < MAX_TOTAL) {
      var batch = []
      try {
        batch = $app.findRecordsByFilter(
          'tickets',
          "id != \"\" && status != 'Resolvido' && status != 'Encerrado' && status != 'Cancelado' && sla_solution_deadline != ''",
          '-created',
          BATCH,
          offset,
        )
      } catch (qErr) {
        console.error(TAG + ' falha na consulta paginada: ' + qErr)
        break
      }
      if (!batch || batch.length === 0) {
        if (processed === 0) console.log(TAG + ' nenhum chamado aberto com prazo para recalcular')
        break
      }

      for (var i = 0; i < batch.length; i++) {
        var rec = batch[i]
        processed++
        try {
          var curSdStr = rec.getString('sla_solution_deadline') || ''
          var curSdMs = parsePbDate(curSdStr)
          if (isNaN(curSdMs)) {
            skippedNoDate++
            continue
          }

          var sol = resolveSolutionMinutes(rec)
          if (sol <= 0) {
            skippedNoSla++
            console.log(TAG + ' pulado (sem SLA definido): #' + (rec.getString('number') || rec.id))
            continue
          }

          var pauseTotalMin = rec.getInt('sla_pause_total_minutes') || 0
          var createdMs = parsePbDate(rec.getString('created'))
          if (isNaN(createdMs)) {
            skippedNoDate++
            continue
          }

          var newSd = addBusinessMinutes(createdMs, sol + pauseTotalMin, week, holidays, offsetMin)
          if (!newSd) {
            guardFailed++
            console.log(
              TAG + ' guard estourado (nada gravado): #' + (rec.getString('number') || rec.id),
            )
            continue
          }
          var newSdMs = new Date(newSd).getTime()

          if (newSdMs > curSdMs) {
            rec.set('sla_solution_deadline', newSd)
            $app.save(rec)
            updated++
            console.log(
              TAG +
                ' prazo estendido: #' +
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
          errors++
          console.error(TAG + ' erro no chamado ' + rec.id + ': ' + err)
        }
      }

      offset += batch.length
      if (batch.length < BATCH) break
    }

    console.log(
      TAG +
        ' concluído: ' +
        processed +
        ' processado(s), ' +
        updated +
        ' atualizado(s), ' +
        kept +
        ' já em conformidade, ' +
        skippedNoSla +
        ' sem SLA, ' +
        skippedNoDate +
        ' sem data válida, ' +
        guardFailed +
        ' com guard estourado, ' +
        errors +
        ' erro(s) — nenhum prazo encurtado',
    )

    // Guarda por ÚLTIMO: só marca como executado se o ciclo completou sem throw.
    try {
      var settingsCol = $app.findCollectionByNameOrId('system_settings')
      var mark = new Record(settingsCol)
      mark.set('key', GUARD_KEY)
      $app.save(mark)
    } catch (gErr) {
      console.error(TAG + ' falha ao gravar guard (reexecutará no próximo tick): ' + gErr)
    }
  }

  /** SLA de resposta/captura (minutos): subatividade > atividade > empresa > contrato; padrão 30 (igual à criação). */
  function resolveResponseMinutes(rec) {
    var resp = 0
    var subId = rec.getString('subcategory') || ''
    var catId = rec.getString('category') || ''
    if (subId) {
      try {
        var sub = $app.findRecordById('tkt_categories', subId)
        if (sub && !sub.getBool('deleted') && sub.getBool('active') !== false) {
          resp = sub.getInt('sla_response_minutes') || 0
        }
      } catch (_) {}
    }
    if (catId && resp <= 0) {
      try {
        var main = $app.findRecordById('tkt_categories', catId)
        if (main && !main.getBool('deleted') && main.getBool('active') !== false) {
          resp = main.getInt('sla_response_minutes') || 0
        }
      } catch (_) {}
    }
    if (resp <= 0) {
      var compId = rec.getString('company') || ''
      if (compId) {
        try {
          var comp = $app.findRecordById('companies', compId)
          if (comp) resp = comp.getInt('sla_response_minutes') || 0
        } catch (_) {}
      }
    }
    if (resp <= 0) {
      var ctr2Id = rec.getString('contract') || ''
      if (ctr2Id) {
        try {
          var ctr2 = $app.findRecordById('contracts', ctr2Id)
          if (ctr2) resp = ctr2.getInt('sla_response_time') || 0
        } catch (_) {}
      }
    }
    return resp > 0 ? resp : 30
  }

  /**
   * Recálculo one-shot do prazo de CAPTURA (sla_response_deadline) pelo MESMO
   * expediente da solução. Guarda própria (key distinta) para não reexecutar
   * o recálculo de solução. Mesma regra: só estende, nunca encurta.
   */
  function runResponseRecomputeOnce() {
    var GUARD = GUARD_KEY_RESPONSE
    var existingR = null
    try {
      existingR = $app.findFirstRecordByFilter('system_settings', 'key = "' + GUARD + '"')
    } catch (_) {
      existingR = null
    }
    if (existingR) return

    var csR = null
    try {
      var rowsR = $app.findRecordsByFilter('company_settings', 'id != ""', '', 1, 0)
      if (rowsR && rowsR.length > 0) csR = rowsR[0]
    } catch (_) {}
    if (!csR) return

    var weekR = buildWeek(csR.get('business_hours'))
    if (!weekR) {
      console.log(TAG + ' [captura] sem expediente configurado — nada a recalcular')
      return
    }
    var holidaysR = buildHolidays(csR.get('holidays'))
    var offsetR = -180
    var tzR = csR.getString('timezone') || ''
    if (tzR && tzR !== 'America/Sao_Paulo') {
      var offR = parseInt(tzR, 10)
      if (!isNaN(offR)) offsetR = offR * 60
    }

    var BATCH_R = 200
    var MAX_R = 20000
    var procR = 0
    var updR = 0
    var keptR = 0
    var errR = 0
    var offR2 = 0

    while (offR2 < MAX_R) {
      var batchR = []
      try {
        batchR = $app.findRecordsByFilter(
          'tickets',
          "id != \"\" && status != 'Resolvido' && status != 'Encerrado' && status != 'Cancelado' && sla_response_deadline != ''",
          '-created',
          BATCH_R,
          offR2,
        )
      } catch (qErrR) {
        console.error(TAG + ' [captura] falha na consulta paginada: ' + qErrR)
        break
      }
      if (!batchR || batchR.length === 0) break

      for (var j = 0; j < batchR.length; j++) {
        var recR = batchR[j]
        procR++
        try {
          var curRStr = recR.getString('sla_response_deadline') || ''
          var curRMs = parsePbDate(curRStr)
          if (isNaN(curRMs)) continue
          var createdRMs = parsePbDate(recR.getString('created'))
          if (isNaN(createdRMs)) continue
          var respMin = resolveResponseMinutes(recR)
          var pauseR = recR.getInt('sla_pause_total_minutes') || 0
          var newR = addBusinessMinutes(createdRMs, respMin + pauseR, weekR, holidaysR, offsetR)
          if (!newR) {
            console.log(
              TAG +
                ' [captura] guard estourado (nada gravado): #' +
                (recR.getString('number') || recR.id),
            )
            continue
          }
          if (new Date(newR).getTime() > curRMs) {
            recR.set('sla_response_deadline', newR)
            $app.save(recR)
            updR++
            console.log(
              TAG +
                ' [captura] prazo estendido: #' +
                (recR.getString('number') || recR.id) +
                ' | ' +
                curRStr +
                ' -> ' +
                newR,
            )
          } else {
            keptR++
          }
        } catch (errRec) {
          errR++
          console.error(TAG + ' [captura] erro no chamado ' + recR.id + ': ' + errRec)
        }
      }
      offR2 += batchR.length
      if (batchR.length < BATCH_R) break
    }

    console.log(
      TAG +
        ' [captura] concluído: ' +
        procR +
        ' processado(s), ' +
        updR +
        ' atualizado(s), ' +
        keptR +
        ' em conformidade, ' +
        errR +
        ' erro(s) — nenhum prazo encurtado',
    )

    try {
      var settingsColR = $app.findCollectionByNameOrId('system_settings')
      var markR = new Record(settingsColR)
      markR.set('key', GUARD)
      $app.save(markR)
    } catch (gErrR) {
      console.error(TAG + ' [captura] falha ao gravar guard: ' + gErrR)
    }
  }

  try {
    runRecomputeOnce()
  } catch (e) {
    console.error(TAG + ' falha no tick: ' + e)
  }
  try {
    runResponseRecomputeOnce()
  } catch (eR) {
    console.error(TAG + ' [captura] falha no tick: ' + eR)
  }
})
