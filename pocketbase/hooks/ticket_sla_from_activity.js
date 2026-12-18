/// <reference path="../pb_data/types.d.ts" />

/**
 * ticket_sla_from_activity.js — Aplica o SLA cadastrado na atividade/subatividade
 * do catálogo (tkt_categories) ao chamado sempre que a categoria é (re)categorizada.
 *
 * Cobre os três caminhos de categorização, pois todos passam por um update em tickets:
 *  1. Correção manual do operador (TicketCategoryCard -> updateTicket)
 *  2. "Reclassificar IA" na Triagem por IA (rota /backend/v1/ai/portal-triage)
 *  3. Triagem automática do portal na abertura (mesma rota, $app.save)
 *
 * Fonte ÚNICA de SLA: catálogo de atividades (precedência por campo:
 * subatividade > atividade principal; se ambos faltarem, padrões do sistema).
 * Não altera prazos de chamados já Resolvidos/Encerrados/Cancelados nem reinicia
 * o prazo de resposta quando a primeira resposta já foi registrada.
 *
 * Regra do JSVM: helpers publicados via globalThis (A1_sla_business_hours.js) —
 * referências bare de topo de outro arquivo lançam ReferenceError dentro do callback.
 */
onRecordUpdate((e) => {
  try {
    var rec = e.record
    var newCat = rec.getString('category') || ''
    var newSub = rec.getString('subcategory') || ''

    // Valor antigo (ainda persistido no banco durante o BeforeUpdate)
    var oldCat = ''
    var oldSub = ''
    try {
      var old = $app.findRecordById('tickets', rec.id)
      if (old) {
        oldCat = old.getString('category') || ''
        oldSub = old.getString('subcategory') || ''
      }
    } catch (_) {}

    if (newCat === oldCat && newSub === oldSub) return e.next()

    var status = rec.getString('status') || ''
    if (status === 'Resolvido' || status === 'Encerrado' || status === 'Cancelado') {
      return e.next()
    }

    if (!newCat && !newSub) return e.next()

    // Precedência POR CAMPO: subatividade > atividade principal.
    // Se a subatividade define só um dos prazos, o outro vem da atividade principal.
    var resp = 0
    var sol = 0
    var actName = ''
    if (newSub) {
      try {
        var sub = $app.findRecordById('tkt_categories', newSub)
        // Atividade excluída (soft-delete) NUNCA aplica SLA — duplicatas
        // excluídas do catálogo causavam prazo errado (caso 'Computador
        // não liga': 240min da duplicata excluída vs 480min da ativa).
        if (sub && sub.getBool('deleted')) sub = null
        if (sub) {
          resp = sub.getInt('sla_response_minutes') || 0
          sol = sub.getInt('sla_solution_minutes') || 0
          actName = sub.getString('name') || ''
        }
      } catch (_) {}
    }
    if (newCat && (resp <= 0 || sol <= 0)) {
      try {
        var main = $app.findRecordById('tkt_categories', newCat)
        if (main && main.getBool('deleted')) main = null
        if (main) {
          if (resp <= 0) resp = main.getInt('sla_response_minutes') || 0
          if (sol <= 0) sol = main.getInt('sla_solution_minutes') || 0
          if (!actName) actName = main.getString('name') || ''
        }
      } catch (_) {}
    }

    // Padrões do sistema por campo quando o catálogo não define o prazo
    if (resp <= 0) resp = 30
    if (sol <= 0) sol = 240

    var now = new Date()

    // Pauses acumuladas de SLA: somam ao prazo de solução para que o
    // recálculo na recategorização não consuma o tempo já parado.
    var pauseTotalMin = rec.getInt('sla_pause_total_minutes') || 0

    // Contabilidade por expediente (empresa operadora) — helper 100% INLINE.
    // REGRA (comprovada): globalThis.bhComputeDeadline publicado por
    // A1_sla_business_hours.js NÃO é visível entre pools de VM da JSVM e o
    // fallback de calendário contínuo gravava prazo FORA do expediente
    // (caso 'Prazo 18/12, 23:52' no card SLA Solução). Sem cadastro de
    // expediente => null => calendário contínuo 24x7 (comportamento correto).
    var bhDeadline = function (fromMs, minutes) {
      if (!minutes || minutes <= 0) return null
      var cs = null
      try {
        var rows = $app.findRecordsByFilter('company_settings', 'id != ""', '', 1, 0)
        if (rows && rows.length > 0) cs = rows[0]
      } catch (_) {}
      if (!cs) return null
      var parsed = null
      try {
        parsed = JSON.parse(String(cs.get('business_hours')))
      } catch (_) {}
      if (!parsed) return null
      var hhmm = function (s) {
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
      var week = []
      var hasAny = false
      for (var d = 0; d < 7; d++) {
        var day = parsed[String(d)] || parsed[d] || null
        var en = !!(day && (day.enabled === true || day.enabled === 'true'))
        var st = day ? hhmm(day.start) : -1
        var ed = day ? hhmm(day.end) : -1
        var ok = en && st >= 0 && ed > st
        week.push({ enabled: ok, start: ok ? st : -1, end: ok ? ed : -1 })
        if (ok) hasAny = true
      }
      if (!hasAny) return null
      var offsetMin = -180
      var tz = cs.getString('timezone') || ''
      if (tz && tz !== 'America/Sao_Paulo') {
        var op = parseInt(tz, 10)
        if (!isNaN(op)) offsetMin = op * 60
      }
      var hol = null
      try {
        var hp = JSON.parse(String(cs.get('holidays')))
        if (hp && hp.length) {
          hol = {}
          for (var hi = 0; hi < hp.length; hi++) {
            var it = hp[hi]
            if (!it) continue
            var ds = typeof it === 'string' ? it : String(it.date || '')
            var ymd = ds.match(/^(\d{4})-(\d{2})-(\d{2})/)
            if (ymd) hol[ymd[1] + '-' + ymd[2] + '-' + ymd[3]] = true
            else {
              var dm = ds.match(/^(\d{1,2})\/(\d{1,2})$/)
              if (dm) hol['*-' + ('0' + dm[2]).slice(-2) + '-' + ('0' + dm[1]).slice(-2)] = true
              else hol[ds] = true
            }
          }
        }
      } catch (_) {}
      var keyOf = function (utcMs) {
        var d = new Date(utcMs + offsetMin * 60000)
        return (
          d.getUTCFullYear() +
          '-' +
          ('0' + (d.getUTCMonth() + 1)).slice(-2) +
          '-' +
          ('0' + d.getUTCDate()).slice(-2)
        )
      }
      var nextKey = function (k) {
        var d = new Date(new Date(k + 'T00:00:00Z').getTime() + 86400000)
        return (
          d.getUTCFullYear() +
          '-' +
          ('0' + (d.getUTCMonth() + 1)).slice(-2) +
          '-' +
          ('0' + d.getUTCDate()).slice(-2)
        )
      }
      var winFor = function (k) {
        var d0 = new Date(k + 'T00:00:00Z')
        var day = week[d0.getUTCDay()]
        if (!day || !day.enabled) return null
        if (hol && (hol[k] || hol['*-' + k.slice(5)])) return null
        var base = d0.getTime() - offsetMin * 60000
        return { start: base + day.start * 60000, end: base + day.end * 60000 }
      }
      var remaining = minutes
      var guard = 0
      var cursor = fromMs
      var dKey = keyOf(cursor)
      while (remaining > 0 && guard < 400) {
        guard++
        var win = winFor(dKey)
        if (!win) {
          dKey = nextKey(dKey)
          continue
        }
        if (cursor < win.start) cursor = win.start
        if (cursor >= win.end) {
          dKey = nextKey(dKey)
          continue
        }
        var avail = Math.floor((win.end - cursor) / 60000)
        if (avail >= remaining) {
          cursor += remaining * 60000
          remaining = 0
          break
        }
        remaining -= avail
        cursor = win.end
        dKey = nextKey(dKey)
      }
      if (remaining > 0) return null
      return new Date(cursor).toISOString()
    }

    var respDeadline = bhDeadline(now.getTime(), resp)
    var solDeadline = bhDeadline(now.getTime(), sol + pauseTotalMin)
    if (!respDeadline) respDeadline = new Date(now.getTime() + resp * 60000).toISOString()
    if (!solDeadline) {
      solDeadline = new Date(now.getTime() + (sol + pauseTotalMin) * 60000).toISOString()
    }

    // Prazo de resposta: só reinicia se a primeira resposta ainda não foi registrada
    if (!rec.getString('sla_response_at')) {
      rec.set('sla_response_deadline', respDeadline)
    }
    // Solução: NUNCA encurta prazo já gravado (protege chamados já abertos).
    var curSdStr = rec.getString('sla_solution_deadline')
    var curSdMs = curSdStr ? new Date(curSdStr).getTime() : 0
    if (isNaN(curSdMs)) curSdMs = 0
    if (!curSdMs || new Date(solDeadline).getTime() > curSdMs) {
      rec.set('sla_solution_deadline', solDeadline)
    }
    rec.set('sla_source', 'Atividade: ' + (actName || 'Catálogo'))

    console.log(
      '[SLA da Atividade] aplicado no chamado #' +
        (rec.getString('number') || rec.id) +
        ' | atividade: ' +
        (actName || newSub || newCat) +
        ' | resp: ' +
        resp +
        'min | sol: ' +
        sol +
        'min',
    )
  } catch (err) {
    console.error('[SLA da Atividade] erro ao aplicar SLA da atividade:', err)
  }

  return e.next()
}, 'tickets')
