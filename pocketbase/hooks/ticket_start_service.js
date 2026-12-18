routerAdd(
  'POST',
  '/backend/v1/tickets/{id}/start',
  (e) => {
    // FONTE ÚNICA DE SLA (Resposta/Solução): catálogo de atividades
    // (tkt_categories), precedência POR CAMPO: subatividade > atividade
    // principal. Se o prazo atual NÃO veio da atividade (sla_source sem o
    // prefixo "Atividade:"), recalcula pelo catálogo — corrige chamados que
    // ficaram com prazo curto herdado de Cliente/Contrato/Padrão. O fallback
    // existente (Cliente > Contrato > Padrão 30/240) só se aplica quando a
    // atividade NÃO define o campo. Não altera expediente nem pausas.
    var applyActivitySla = function (t) {
      try {
        var createdStr = t.getString('created')
        var createdMs = createdStr ? new Date(createdStr).getTime() : Date.now()
        if (isNaN(createdMs)) createdMs = Date.now()

        var subId = t.getString('subcategory')
        var mainId = t.getString('category')
        var compId = t.getString('company')
        var cntrId = t.getString('contract')
        var src = t.getString('sla_source') || ''
        var fromActivity = src.indexOf('Atividade:') === 0
        var actName = ''
        var aResp = 0
        var aSol = 0

        if (subId) {
          try {
            var subRec = $app.findRecordById('tkt_categories', subId)
            // Atividade excluída (soft-delete) NUNCA aplica SLA — duplicatas
            // excluídas do catálogo causavam prazo errado (caso 'Computador
            // não liga': 240min da duplicata excluída vs 480min da ativa).
            if (subRec && subRec.getBool('deleted')) subRec = null
            if (subRec) {
              aResp = subRec.getInt('sla_response_minutes') || 0
              aSol = subRec.getInt('sla_solution_minutes') || 0
              actName = subRec.getString('name') || ''
            }
          } catch (_) {}
        }
        if (mainId && (aResp <= 0 || aSol <= 0)) {
          try {
            var mainRec = $app.findRecordById('tkt_categories', mainId)
            if (mainRec && mainRec.getBool('deleted')) mainRec = null
            if (mainRec) {
              if (aResp <= 0) aResp = mainRec.getInt('sla_response_minutes') || 0
              if (aSol <= 0) aSol = mainRec.getInt('sla_solution_minutes') || 0
              if (!actName) actName = mainRec.getString('name') || ''
            }
          } catch (_) {}
        }
        var actHasSla = aResp > 0 || aSol > 0
        var pauseTotalMin = t.getInt('sla_pause_total_minutes') || 0

        // SLA Resposta: recalcula quando veio de outra fonte ou falta.
        // NUNCA reinicia se a primeira resposta já foi registrada.
        if (
          !t.getString('sla_response_at') &&
          aResp > 0 &&
          (!fromActivity || !t.getString('sla_response_deadline'))
        ) {
          var rd = bhCompute(createdMs, aResp)
          if (!rd) rd = new Date(createdMs + aResp * 60000).toISOString()
          t.set('sla_response_deadline', rd)
        }

        // SLA Solução: recalcula quando veio de outra fonte ou falta; quando
        // o prazo já é da atividade, preserva prorrogações de pausa.
        // Pausas acumuladas somam ao prazo e o prazo já gravado NUNCA é
        // encurtado (protege chamados já abertos de perder prazo).
        if (aSol > 0 && (!fromActivity || !t.getString('sla_solution_deadline'))) {
          var sd = bhCompute(createdMs, aSol + pauseTotalMin)
          if (!sd) sd = new Date(createdMs + (aSol + pauseTotalMin) * 60000).toISOString()
          var curSdStr = t.getString('sla_solution_deadline')
          var curSdMs = curSdStr ? new Date(curSdStr).getTime() : 0
          if (isNaN(curSdMs)) curSdMs = 0
          if (!curSdMs || new Date(sd).getTime() > curSdMs) {
            t.set('sla_solution_deadline', sd)
          }
        }

        // Fallback existente (Cliente > Contrato > Padrão 30/240) apenas para
        // os campos que a atividade não definiu e que continuam sem prazo.
        if (!t.getString('sla_response_deadline')) {
          var fbResp = 0
          if (compId) {
            try {
              var compRec = $app.findRecordById('companies', compId)
              if (compRec) fbResp = compRec.getInt('sla_response_minutes') || 0
            } catch (_) {}
          }
          if (fbResp <= 0 && cntrId) {
            try {
              var cntrRec = $app.findRecordById('contracts', cntrId)
              if (cntrRec) fbResp = cntrRec.getInt('sla_response_time') || 0
            } catch (_) {}
          }
          if (fbResp <= 0) fbResp = 30
          var rd2 = bhCompute(createdMs, fbResp)
          if (!rd2) rd2 = new Date(createdMs + fbResp * 60000).toISOString()
          t.set('sla_response_deadline', rd2)
        }
        if (!t.getString('sla_solution_deadline')) {
          var fbSol = 0
          if (compId) {
            try {
              var compRec2 = $app.findRecordById('companies', compId)
              if (compRec2) fbSol = compRec2.getInt('sla_solution_minutes') || 0
            } catch (_) {}
          }
          if (fbSol <= 0 && cntrId) {
            try {
              var cntrRec2 = $app.findRecordById('contracts', cntrId)
              // Unidade confirmada no schema/dados: contracts.sla_solution_time
              // é em MINUTOS (seed 240 = 4h; UI exibe via formatMinutes).
              if (cntrRec2) fbSol = cntrRec2.getInt('sla_solution_time') || 0
            } catch (_) {}
          }
          if (fbSol <= 0) fbSol = 240
          var sd2 = bhCompute(createdMs, fbSol + pauseTotalMin)
          if (!sd2) sd2 = new Date(createdMs + (fbSol + pauseTotalMin) * 60000).toISOString()
          // Fallback NUNCA encurta prazo já gravado.
          var curSd2Str = t.getString('sla_solution_deadline')
          var curSd2Ms = curSd2Str ? new Date(curSd2Str).getTime() : 0
          if (isNaN(curSd2Ms)) curSd2Ms = 0
          if (!curSd2Ms || new Date(sd2).getTime() > curSd2Ms) {
            t.set('sla_solution_deadline', sd2)
          }
        }

        if (actHasSla) {
          t.set('sla_source', 'Atividade: ' + (actName || 'Catálogo'))
        }
      } catch (slaErr) {
        try {
          $app.logger().error('applyActivitySla failed', 'error', slaErr.message)
        } catch (_) {}
      }
    }

    var id = e.request.pathValue('id')
    var userId = e.auth ? e.auth.id : ''
    if (!userId) return e.unauthorizedError('auth required')

    // Helper de prazo 100% inline (JSVM). REGRA (comprovada): globalThis.bhComputeDeadline
    // publicado por A1_sla_business_hours.js NÃO é visível entre pools de VM da JSVM
    // e o fallback de calendário contínuo gravava prazo FORA do expediente (caso
    // 'Prazo 18/12, 23:52' no card SLA Solução). Sem cadastro de expediente => null
    // => calendário contínuo 24x7 (comportamento correto).
    var bhCompute = function (fromMs, minutes) {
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

    var ticket = null
    try {
      ticket = $app.findRecordById('tickets', id)
    } catch (fErr) {
      return e.json(404, {
        error:
          'Chamado não encontrado (pode ter sido removido por outro usuário). Atualize a lista e tente novamente.',
      })
    }

    // Gate de captura (v0.0.689, mensagem corrigida v0.0.694): chamado aberto
    // não capturado não inicia o atendimento. Isentos: superuser, role admin e
    // chamados fechados/resolvidos. (A gravação abaixo usa $app.save() e não
    // dispara o gate de request.)
    var isSuperuser = false
    try {
      isSuperuser = e.hasSuperuserAuth()
    } catch (_) {}
    var isAdmin = false
    try {
      isAdmin = userId && String(e.auth.getString('role') || '') === 'admin'
    } catch (_) {}
    if (!isSuperuser && !isAdmin && ticket) {
      var gateStatus = ''
      try {
        gateStatus = String(ticket.getString('status') || '')
      } catch (_) {}
      var gateCaptured = ''
      try {
        gateCaptured = String(ticket.getString('captured_by') || '')
      } catch (_) {}
      var isGateExemptStatus =
        gateStatus === 'Resolvido' || gateStatus === 'Encerrado' || gateStatus === 'Cancelado'
      if (!gateCaptured && !isGateExemptStatus) {
        return e.json(400, {
          error:
            'Chamado não capturado — capture o chamado antes de iniciar o atendimento (regra de gestão de atendimento).',
        })
      }
    }

    // BLOQUEIO DE CICLO DUPLO: helper 100% inline (JSVM — funções de topo de
    // arquivo NÃO são visíveis dentro dos callbacks). Se o operador já tem
    // ciclo aberto em OUTRO chamado (não finalizado), o Play é recusado 409.
    var findOpenCycleInOtherTicket = function (currentTicketId, uid) {
      if (!uid) return null
      try {
        // Comparação de campo DATE com "" (operator_cycle_start != '') é
        // rejeitada pelo parser de filtros — consulta só por usuário/id e o
        // ciclo aberto é verificado em JS (campo vazio ou época nula).
        var others = $app.findRecordsByFilter(
          'tickets',
          "operator_cycle_user = '" + uid + "' && id != '" + currentTicketId + "'",
          '-operator_cycle_start',
          5,
          0,
        )
        for (var i = 0; i < others.length; i++) {
          var t = others[i]
          var st = t.getString('status')
          if (st === 'Resolvido' || st === 'Encerrado' || st === 'Cancelado') continue
          var cycStart = t.getString('operator_cycle_start')
          if (!cycStart || cycStart.indexOf('0001-01-01') === 0) continue
          return { id: t.id, number: t.getString('number') || t.id }
        }
      } catch (cErr) {
        // Falha na consulta NUNCA bloqueia o Play (fail-open): loga e deixa passar.
        try {
          $app.logger().error('ticket_start_service: cycle-check failed', 'error', cErr.message)
        } catch (_) {}
      }
      return null
    }
    var cycleBlock = findOpenCycleInOtherTicket(id, userId)
    if (cycleBlock) {
      return e.json(409, {
        error:
          'Você já possui um ciclo de trabalho iniciado no chamado #' +
          cycleBlock.number +
          '. Finalize aquele ciclo antes de iniciar um novo.',
        active_ticket_number: cycleBlock.number,
        active_ticket_id: cycleBlock.id,
      })
    }

    var existingStart = ticket.getString('sla_response_start')
    if (existingStart) {
      return e.json(400, { error: 'Atendimento já iniciado' })
    }

    // DESACOPLAMENTO (Captura): este endpoint NÃO finaliza mais o SLA Resposta.
    // sla_response_at / sla_response_time_seconds / sla_response_compliance
    // passam a ser definidos EXCLUSIVAMENTE pelo endpoint de captura
    // (A0_ticket_capture.js). Aqui o atendimento apenas:
    // 1. garante os prazos de SLA (resposta e solução) quando ainda não
    //    existirem — apuração do catálogo, sem marcar cumprimento;
    // 2. move o chamado para "Em Atendimento";
    // 3. abre o ciclo de trabalho do operador, se não houver.
    var now = new Date().toISOString()

    // Fonte ÚNICA de SLA Resposta/Solução: atividade do catálogo (subatividade
    // > atividade; fallback Cliente > Contrato > Padrão 30/240 só se a
    // atividade não define o campo). Detalhes no helper applyActivitySla.
    // DESACOPLAMENTO (Captura): nenhum sla_status/sla_response_compliance é
    // definido aqui — o SLA Resposta só é finalizado pela CAPTURA do chamado.
    applyActivitySla(ticket)

    var currentStatus = ticket.getString('status')
    if (currentStatus !== 'Em Atendimento') {
      ticket.set('status', 'Em Atendimento')
    }

    // Iniciar automaticamente o ciclo de trabalho do operador se ainda não houver ciclo aberto
    if (!ticket.getString('operator_cycle_start')) {
      ticket.set('operator_cycle_start', now)
      ticket.set('operator_cycle_user', userId)
    }

    // Save blindado: qualquer exceção em hooks de update do chamado não pode
    // derrubar a rota ("erro na operação"). Fallback SQL direto garante que o
    // atendimento/ciclo abrem mesmo se o save via record API falhar.
    try {
      $app.save(ticket)
    } catch (saveErr) {
      try {
        $app
          .logger()
          .error(
            'start: save failed, fallback SQL',
            'error',
            (saveErr && saveErr.message) || String(saveErr),
          )
      } catch (_) {}
      try {
        $app
          .db()
          .newQuery(
            'UPDATE tickets SET sla_response_deadline = {:rd}, sla_solution_deadline = {:sd}, status = {:st}, operator_cycle_start = {:oc}, operator_cycle_user = {:ou} WHERE id = {:id}',
          )
          .bind({
            rd: ticket.getString('sla_response_deadline'),
            sd: ticket.getString('sla_solution_deadline'),
            st: ticket.getString('status'),
            oc: ticket.getString('operator_cycle_start'),
            ou: ticket.getString('operator_cycle_user'),
            id: id,
          })
          .execute()
      } catch (sqlErr) {
        return e.json(500, {
          error: 'Não foi possível iniciar o atendimento agora. Tente novamente em instantes.',
        })
      }
    }

    try {
      var historyCol = $app.findCollectionByNameOrId('ticket_history')
      var hist = new Record(historyCol)
      hist.set('ticket', id)
      hist.set('user', userId)
      hist.set('action', 'Iniciar Atendimento')
      hist.set('field', 'sla_response_start')
      hist.set('old_value', '')
      hist.set(
        'new_value',
        'Atendimento iniciado em ' +
          now +
          '. Prazos de SLA garantidos. SLA Resposta permanece aberto até a CAPTURA do chamado (botão Capturar).',
      )
      $app.save(hist)
    } catch (hErr) {
      $app.logger().error('ticket_start_service: history logging failed', 'error', hErr.message)
    }

    return e.json(200, {
      success: true,
      sla_response_start: now,
      sla_response_at: ticket.getString('sla_response_at'),
      status: ticket.getString('status'),
      sla_status: ticket.getString('sla_status'),
    })
  },
  $apis.requireAuth(),
)

routerAdd(
  'POST',
  '/backend/v1/tickets/{id}/pause-sla',
  (e) => {
    var id = e.request.pathValue('id')
    var userId = e.auth ? e.auth.id : ''
    if (!userId) return e.unauthorizedError('auth required')

    // Helper de prazo 100% inline (JSVM). REGRA (comprovada): globalThis.bhComputeDeadline
    // NÃO é visível entre pools de VM da JSVM — calendário contínuo gravava prazo
    // FORA do expediente (caso 'Prazo 18/12, 23:52'). Helper completo inline abaixo.
    var bhCompute = (function () {
      function compute(fromMs, minutes) {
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
      return compute
    })()

    var data = e.requestInfo().body || {}
    var reason = data.reason ? String(data.reason).trim() : ''
    var justification = data.justification ? String(data.justification).trim() : ''

    if (!reason) {
      return e.json(400, { error: 'Motivo é obrigatório' })
    }
    if (!justification || justification.length < 5) {
      return e.json(400, { error: 'Justificativa deve ter no mínimo 5 caracteres' })
    }

    var ticket = null
    try {
      ticket = $app.findRecordById('tickets', id)
    } catch (fErr) {
      return e.json(404, {
        error:
          'Chamado não encontrado (pode ter sido removido por outro usuário). Atualize a lista e tente novamente.',
      })
    }
    if (ticket.getBool('sla_paused')) {
      return e.json(400, { error: 'SLA já está pausado' })
    }

    var nowIso = new Date().toISOString()

    // 1. Gravar registro em sla_pauses
    var pauseCol = $app.findCollectionByNameOrId('sla_pauses')
    var pauseRec = new Record(pauseCol)
    pauseRec.set('ticket', id)
    pauseRec.set('reason', reason)
    pauseRec.set('justification', justification)
    pauseRec.set('paused_by', userId)
    pauseRec.set('paused_at', nowIso)
    $app.save(pauseRec)

    // 2. Mapear status derivado do motivo
    var statusByReason = {
      'Aguardando Cliente': 'Aguardando Cliente',
      'Aguardando Aprovação': 'Aguardando Aprovação',
      'Aguardando Terceiro': 'Aguardando Terceiro',
      'Aguardando Fornecedor': 'Aguardando Terceiro',
      'Aguardando Peça': 'Aguardando Terceiro',
      'Aguardando Janela de Manutenção': 'Agendado',
      'Chamado Agendado': 'Agendado',
      'Cliente Indisponível': 'Aguardando Cliente',
    }
    var newStatus = statusByReason[reason] || 'Aguardando Cliente'

    // Fechar ciclo de trabalho do operador em andamento ao pausar SLA
    var cycleStartStr = ticket.getString('operator_cycle_start')
    if (cycleStartStr) {
      try {
        var cycleStartTime = new Date(cycleStartStr).getTime()
        var nowTime = new Date(nowIso).getTime()
        if (!isNaN(cycleStartTime) && nowTime >= cycleStartTime) {
          var elapsedSec = Math.max(1, Math.round((nowTime - cycleStartTime) / 1000))
          var currentWorkedSec = ticket.getInt('operator_worked_seconds') || 0
          var newWorkedSec = currentWorkedSec + elapsedSec
          ticket.set('operator_worked_seconds', newWorkedSec)
          ticket.set('work_hours', Number((newWorkedSec / 3600).toFixed(4)))

          // Formatar tempo decorrido do ciclo
          var ch = Math.floor(elapsedSec / 3600)
          var cm = Math.floor((elapsedSec % 3600) / 60)
          var cs = elapsedSec % 60
          var cycleTimeFormatted =
            String(ch).padStart(2, '0') +
            ':' +
            String(cm).padStart(2, '0') +
            ':' +
            String(cs).padStart(2, '0')

          // Criar registro de interação/log de ciclo
          var cycleUser = ticket.getString('operator_cycle_user') || userId
          try {
            var interCol = $app.findCollectionByNameOrId('ticket_interactions')
            var interRec = new Record(interCol)
            interRec.set('ticket', id)
            interRec.set('author', cycleUser)
            interRec.set('type', 'Interno')
            interRec.set(
              'content',
              'Ciclo de atendimento encerrado por pausa de SLA (' +
                cycleTimeFormatted +
                ' - ' +
                elapsedSec +
                's). Tempo salvo em Horas Trabalhadas.',
            )
            interRec.set('origin', 'Cronômetro')
            interRec.set('duration_minutes', Math.round((elapsedSec / 60) * 100) / 100)
            interRec.set('hour_type', 'Contratada')
            interRec.set('billing_status', 'Faturável')
            $app.save(interRec)
          } catch (iErr) {
            $app.logger().error('pause-sla: cycle interaction error', 'error', iErr.message)
          }
        }
      } catch (cErr) {
        $app.logger().error('pause-sla: cycle calculation error', 'error', cErr.message)
      }
      ticket.set('operator_cycle_start', '')
      ticket.set('operator_cycle_user', '')
    }

    ticket.set('sla_paused', true)
    ticket.set('sla_status', 'Pausado')
    ticket.set('status', newStatus)
    $app.save(ticket)

    // 3. Registrar auditoria em ticket_history
    try {
      var histCol = $app.findCollectionByNameOrId('ticket_history')
      var hist = new Record(histCol)
      hist.set('ticket', id)
      hist.set('user', userId)
      hist.set('action', 'Pausar SLA')
      hist.set('field', 'sla_paused')
      hist.set('old_value', 'Em contagem')
      hist.set('new_value', 'Pausado — Motivo: ' + reason + ' | Justificativa: ' + justification)
      $app.save(hist)
    } catch (hErr) {
      $app.logger().error('ticket_start_service: pause history failed', 'error', hErr.message)
    }

    return e.json(200, {
      success: true,
      sla_paused: true,
      sla_status: 'Pausado',
      status: ticket.getString('status'),
      pause_id: pauseRec.id,
    })
  },
  $apis.requireAuth(),
)

routerAdd(
  'POST',
  '/backend/v1/tickets/{id}/resume-sla',
  (e) => {
    var id = e.request.pathValue('id')
    var userId = e.auth ? e.auth.id : ''
    if (!userId) return e.unauthorizedError('auth required')

    var ticket = null
    try {
      ticket = $app.findRecordById('tickets', id)
    } catch (fErr) {
      return e.json(404, {
        error:
          'Chamado não encontrado (pode ter sido removido por outro usuário). Atualize a lista e tente novamente.',
      })
    }
    if (!ticket.getBool('sla_paused')) {
      return e.json(400, { error: 'SLA não está pausado' })
    }

    var now = new Date()
    var nowIso = now.toISOString()

    // 1. Encontrar a última pausa aberta — comparação de DATE com "" é
    //    rejeitada pelo parser de filtros, então a pausa aberta é filtrada em JS.
    var openPauses = $app.findRecordsByFilter(
      'sla_pauses',
      'ticket = "' + id + '"',
      '-created',
      5,
      0,
    )

    var durationMinutes = 0
    var pauseReason = ''
    var openPauseRec = null
    for (var p = 0; p < openPauses.length; p++) {
      var pra = openPauses[p].getString('resumed_at')
      if (!pra || pra.indexOf('0001-01-01') === 0) {
        openPauseRec = openPauses[p]
        break
      }
    }
    if (openPauseRec) {
      var pauseRec = openPauseRec
      pauseReason = pauseRec.getString('reason')
      var pausedAtStr = pauseRec.getString('paused_at')
      if (pausedAtStr) {
        var pausedAt = new Date(pausedAtStr)
        var diffMs = now.getTime() - pausedAt.getTime()
        durationMinutes = Math.max(1, Math.round(diffMs / 60000))
      }
      pauseRec.set('resumed_at', nowIso)
      pauseRec.set('resumed_by', userId)
      pauseRec.set('duration_minutes', durationMinutes)
      $app.save(pauseRec)
    }

    // 2. Atualizar totais no ticket e estender proporcionalmente o prazo de solução
    var currentPauseTotal = ticket.getInt('sla_pause_total_minutes') || 0
    var newPauseTotal = currentPauseTotal + durationMinutes
    ticket.set('sla_pause_total_minutes', newPauseTotal)
    ticket.set('sla_paused', false)

    // Extensão proporcional do prazo de solução (sla_solution_deadline)
    var currentSolDeadline = ticket.getString('sla_solution_deadline')
    if (currentSolDeadline && durationMinutes > 0) {
      var prevDeadlineMs = new Date(currentSolDeadline).getTime()
      if (!isNaN(prevDeadlineMs)) {
        var newDeadlineIso = new Date(prevDeadlineMs + durationMinutes * 60000).toISOString()
        ticket.set('sla_solution_deadline', newDeadlineIso)
      }
    }

    // Status do ticket volta para "Em Atendimento"
    ticket.set('status', 'Em Atendimento')

    // Determinar sla_status de acordo com o novo prazo
    var updatedDeadline = ticket.getString('sla_solution_deadline')
    if (updatedDeadline) {
      var dlMs = new Date(updatedDeadline).getTime()
      if (now.getTime() > dlMs) {
        ticket.set('sla_status', 'Violado')
      } else {
        ticket.set('sla_status', 'Dentro do Prazo')
      }
    } else {
      ticket.set('sla_status', 'Dentro do Prazo')
    }

    $app.save(ticket)

    // 3. Registrar auditoria em ticket_history
    try {
      var histCol2 = $app.findCollectionByNameOrId('ticket_history')
      var hist2 = new Record(histCol2)
      hist2.set('ticket', id)
      hist2.set('user', userId)
      hist2.set('action', 'Retomar SLA')
      hist2.set('field', 'sla_paused')
      hist2.set('old_value', 'Pausado' + (pauseReason ? ' (' + pauseReason + ')' : ''))
      hist2.set(
        'new_value',
        'Retomado — Pausa de ' +
          durationMinutes +
          ' min somada ao total (' +
          newPauseTotal +
          ' min acumulados). Prazo de solução prorrogado proporcionalmente.',
      )
      $app.save(hist2)
    } catch (hErr2) {
      $app.logger().error('ticket_start_service: resume history failed', 'error', hErr2.message)
    }

    return e.json(200, {
      success: true,
      sla_paused: false,
      sla_status: ticket.getString('sla_status'),
      status: ticket.getString('status'),
      duration_minutes: durationMinutes,
      sla_pause_total_minutes: newPauseTotal,
      sla_solution_deadline: ticket.getString('sla_solution_deadline'),
    })
  },
  $apis.requireAuth(),
)

// Endpoint para iniciar ciclo de trabalho do operador (Play)
routerAdd(
  'POST',
  '/backend/v1/tickets/{id}/start-work-cycle',
  (e) => {
    // Mesma fonte única de SLA do endpoint /start (helper inline — JSVM não
    // expõe funções de topo de arquivo dentro do callback).
    var applyActivitySla = function (t) {
      try {
        var createdStr = t.getString('created')
        var createdMs = createdStr ? new Date(createdStr).getTime() : Date.now()
        if (isNaN(createdMs)) createdMs = Date.now()

        var subId = t.getString('subcategory')
        var mainId = t.getString('category')
        var compId = t.getString('company')
        var cntrId = t.getString('contract')
        var src = t.getString('sla_source') || ''
        var fromActivity = src.indexOf('Atividade:') === 0
        var actName = ''
        var aResp = 0
        var aSol = 0

        if (subId) {
          try {
            var subRecord = $app.findRecordById('tkt_categories', subId)
            // Atividade excluída (soft-delete) NUNCA aplica SLA.
            if (subRecord && subRecord.getBool('deleted')) subRecord = null
            if (subRecord) {
              aResp = subRecord.getInt('sla_response_minutes') || 0
              aSol = subRecord.getInt('sla_solution_minutes') || 0
              actName = subRecord.getString('name') || ''
            }
          } catch (_) {}
        }
        if (mainId && (aResp <= 0 || aSol <= 0)) {
          try {
            var mainRecord = $app.findRecordById('tkt_categories', mainId)
            if (mainRecord && mainRecord.getBool('deleted')) mainRecord = null
            if (mainRecord) {
              if (aResp <= 0) aResp = mainRecord.getInt('sla_response_minutes') || 0
              if (aSol <= 0) aSol = mainRecord.getInt('sla_solution_minutes') || 0
              if (!actName) actName = mainRecord.getString('name') || ''
            }
          } catch (_) {}
        }
        var actHasSla = aResp > 0 || aSol > 0
        var pauseTotalMin = t.getInt('sla_pause_total_minutes') || 0

        if (
          !t.getString('sla_response_at') &&
          aResp > 0 &&
          (!fromActivity || !t.getString('sla_response_deadline'))
        ) {
          var rd = bhCompute(createdMs, aResp)
          if (!rd) rd = new Date(createdMs + aResp * 60000).toISOString()
          t.set('sla_response_deadline', rd)
        }

        // Pausas acumuladas somam ao prazo e o prazo já gravado NUNCA é
        // encurtado (protege chamados já abertos de perder prazo).
        if (aSol > 0 && (!fromActivity || !t.getString('sla_solution_deadline'))) {
          var sd = bhCompute(createdMs, aSol + pauseTotalMin)
          if (!sd) sd = new Date(createdMs + (aSol + pauseTotalMin) * 60000).toISOString()
          var curSdStr = t.getString('sla_solution_deadline')
          var curSdMs = curSdStr ? new Date(curSdStr).getTime() : 0
          if (isNaN(curSdMs)) curSdMs = 0
          if (!curSdMs || new Date(sd).getTime() > curSdMs) {
            t.set('sla_solution_deadline', sd)
          }
        }

        if (!t.getString('sla_response_deadline')) {
          var fbResp = 0
          if (compId) {
            try {
              var compRec = $app.findRecordById('companies', compId)
              if (compRec) fbResp = compRec.getInt('sla_response_minutes') || 0
            } catch (_) {}
          }
          if (fbResp <= 0 && cntrId) {
            try {
              var cntrRec = $app.findRecordById('contracts', cntrId)
              if (cntrRec) fbResp = cntrRec.getInt('sla_response_time') || 0
            } catch (_) {}
          }
          if (fbResp <= 0) fbResp = 30
          var rd2 = bhCompute(createdMs, fbResp)
          if (!rd2) rd2 = new Date(createdMs + fbResp * 60000).toISOString()
          t.set('sla_response_deadline', rd2)
        }
        if (!t.getString('sla_solution_deadline')) {
          var fbSol = 0
          if (compId) {
            try {
              var compRec2 = $app.findRecordById('companies', compId)
              if (compRec2) fbSol = compRec2.getInt('sla_solution_minutes') || 0
            } catch (_) {}
          }
          if (fbSol <= 0 && cntrId) {
            try {
              var cntrRec2 = $app.findRecordById('contracts', cntrId)
              // Unidade confirmada no schema/dados: contracts.sla_solution_time
              // é em MINUTOS (seed 240 = 4h; UI exibe via formatMinutes).
              if (cntrRec2) fbSol = cntrRec2.getInt('sla_solution_time') || 0
            } catch (_) {}
          }
          if (fbSol <= 0) fbSol = 240
          var sd2 = bhCompute(createdMs, fbSol + pauseTotalMin)
          if (!sd2) sd2 = new Date(createdMs + (fbSol + pauseTotalMin) * 60000).toISOString()
          // Fallback NUNCA encurta prazo já gravado.
          var curSd2Str = t.getString('sla_solution_deadline')
          var curSd2Ms = curSd2Str ? new Date(curSd2Str).getTime() : 0
          if (isNaN(curSd2Ms)) curSd2Ms = 0
          if (!curSd2Ms || new Date(sd2).getTime() > curSd2Ms) {
            t.set('sla_solution_deadline', sd2)
          }
        }

        if (actHasSla) {
          t.set('sla_source', 'Atividade: ' + (actName || 'Catálogo'))
        }
      } catch (slaErr) {
        try {
          $app.logger().error('applyActivitySla failed', 'error', slaErr.message)
        } catch (_) {}
      }
    }

    var id = e.request.pathValue('id')
    var userId = e.auth ? e.auth.id : ''
    if (!userId) return e.unauthorizedError('auth required')

    var ticket = null
    try {
      ticket = $app.findRecordById('tickets', id)
    } catch (fErr) {
      return e.json(404, {
        error:
          'Chamado não encontrado (pode ter sido removido por outro usuário). Atualize a lista e tente novamente.',
      })
    }
    var status = ticket.getString('status')
    if (status === 'Resolvido' || status === 'Encerrado' || status === 'Cancelado') {
      return e.json(400, { error: 'Não é possível iniciar ciclo em chamado finalizado' })
    }

    // Gate de captura (v0.0.694): chamado aberto não capturado não inicia ciclo
    // de trabalho. Isentos: superuser e role admin (mesma isenção dos demais
    // gates A0). A gravação abaixo usa $app.save() e não dispara o gate de
    // request de A0_capture_gate — por isso a checagem é INLINE aqui.
    var isSuperuserWC = false
    try {
      isSuperuserWC = e.hasSuperuserAuth()
    } catch (_) {}
    var isAdminWC = false
    try {
      isAdminWC = userId && String(e.auth.getString('role') || '') === 'admin'
    } catch (_) {}
    if (!isSuperuserWC && !isAdminWC) {
      var gateCapturedWC = ''
      try {
        gateCapturedWC = String(ticket.getString('captured_by') || '')
      } catch (_) {}
      if (!gateCapturedWC) {
        $app
          .logger()
          .warn(
            'ticket_start_service: ciclo de trabalho bloqueado sem captura',
            'ticket',
            id,
            'user',
            userId,
          )
        return e.json(400, {
          error:
            'Chamado não capturado — capture o chamado antes de iniciar o ciclo de trabalho (regra de gestão de atendimento).',
        })
      }
    }

    var existingCycleStart = ticket.getString('operator_cycle_start')
    if (existingCycleStart) {
      return e.json(200, {
        success: true,
        message: 'Ciclo já em andamento',
        operator_cycle_start: existingCycleStart,
        operator_cycle_user: ticket.getString('operator_cycle_user'),
        operator_worked_seconds: ticket.getInt('operator_worked_seconds') || 0,
      })
    }

    // BLOQUEIO DE CICLO DUPLO: helper 100% inline (JSVM — funções de topo de
    // arquivo NÃO são visíveis dentro dos callbacks). Se o operador já tem
    // ciclo aberto em OUTRO chamado (não finalizado), o Play é recusado 409.
    var findOpenCycleInOtherTicket = function (currentTicketId, uid) {
      if (!uid) return null
      try {
        // Comparação de campo DATE com "" (operator_cycle_start != '') é
        // rejeitada pelo parser de filtros — consulta só por usuário/id e o
        // ciclo aberto é verificado em JS (campo vazio ou época nula).
        var others = $app.findRecordsByFilter(
          'tickets',
          "operator_cycle_user = '" + uid + "' && id != '" + currentTicketId + "'",
          '-operator_cycle_start',
          5,
          0,
        )
        for (var i = 0; i < others.length; i++) {
          var t = others[i]
          var st = t.getString('status')
          if (st === 'Resolvido' || st === 'Encerrado' || st === 'Cancelado') continue
          var cycStart = t.getString('operator_cycle_start')
          if (!cycStart || cycStart.indexOf('0001-01-01') === 0) continue
          return { id: t.id, number: t.getString('number') || t.id }
        }
      } catch (cErr) {
        // Falha na consulta NUNCA bloqueia o Play (fail-open): loga e deixa passar.
        try {
          $app.logger().error('ticket_start_service: cycle-check failed', 'error', cErr.message)
        } catch (_) {}
      }
      return null
    }
    var cycleBlock = findOpenCycleInOtherTicket(id, userId)
    if (cycleBlock) {
      return e.json(409, {
        error:
          'Você já possui um ciclo de trabalho iniciado no chamado #' +
          cycleBlock.number +
          '. Finalize aquele ciclo antes de iniciar um novo.',
        active_ticket_number: cycleBlock.number,
        active_ticket_id: cycleBlock.id,
      })
    }

    // Helper de prazo 100% inline (JSVM). REGRA (comprovada): globalThis.bhComputeDeadline
    // NÃO é visível entre pools de VM da JSVM — calendário contínuo gravava prazo
    // FORA do expediente (caso 'Prazo 18/12, 23:52'). Helper completo inline abaixo.
    var bhCompute = (function () {
      function compute(fromMs, minutes) {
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
      return compute
    })()

    var now = new Date().toISOString()
    ticket.set('operator_cycle_start', now)
    ticket.set('operator_cycle_user', userId)

    // DESACOPLAMENTO (Captura): o Play/Pause NÃO toca mais no SLA Resposta.
    // sla_response_at / sla_response_time_seconds / sla_response_compliance
    // passam a ser definidos EXCLUSIVAMENTE pelo endpoint de captura
    // (A0_ticket_capture.js). O Play apenas:
    // 1. abre o ciclo de trabalho do operador (horas);
    // 2. garante os prazos de SLA (resposta e solução) quando ainda não
    //    existirem — apuração do catálogo, não marcação de cumprimento.
    // 3. move o chamado para "Em Atendimento".
    // Fonte ÚNICA de SLA Resposta/Solução: atividade do catálogo (subatividade
    // > atividade; fallback Cliente > Contrato > Padrão 30/240 só se a
    // atividade não define o campo). Detalhes no helper applyActivitySla.
    applyActivitySla(ticket)

    // Se o status for Novo ou Em Triagem ou Atribuído, passa para Em Atendimento
    if (status !== 'Em Atendimento' && !ticket.getBool('sla_paused')) {
      ticket.set('status', 'Em Atendimento')
    }

    // Save blindado: exceção em hooks de update não pode derrubar a rota com
    // "erro na operação". Fallback SQL direto garante a abertura do ciclo.
    try {
      $app.save(ticket)
    } catch (saveErr) {
      try {
        $app
          .logger()
          .error(
            'start-work-cycle: save failed, fallback SQL',
            'error',
            (saveErr && saveErr.message) || String(saveErr),
          )
      } catch (_) {}
      try {
        $app
          .db()
          .newQuery(
            'UPDATE tickets SET operator_cycle_start = {:oc}, operator_cycle_user = {:ou}, sla_response_deadline = {:rd}, sla_solution_deadline = {:sd}, status = {:st} WHERE id = {:id}',
          )
          .bind({
            oc: ticket.getString('operator_cycle_start'),
            ou: ticket.getString('operator_cycle_user'),
            rd: ticket.getString('sla_response_deadline'),
            sd: ticket.getString('sla_solution_deadline'),
            st: ticket.getString('status'),
            id: id,
          })
          .execute()
      } catch (sqlErr) {
        return e.json(500, {
          error:
            'Não foi possível iniciar o ciclo de trabalho agora. Tente novamente em instantes.',
        })
      }
    }

    // Log de auditoria em ticket_history (ação própria, sem tocar SLA Resposta)
    try {
      var histCol = $app.findCollectionByNameOrId('ticket_history')
      var hist = new Record(histCol)
      hist.set('ticket', id)
      hist.set('user', userId)
      hist.set('action', 'Play - Ciclo de Trabalho')
      hist.set('field', 'operator_cycle_start')
      hist.set('old_value', 'Ciclo parado')
      hist.set(
        'new_value',
        'Ciclo de trabalho iniciado. Contagem de horas do operador em andamento. SLA Resposta NÃO é afetado pelo Play/Pause — finalize-o com a Captura do chamado.',
      )
      $app.save(hist)
    } catch (_) {}

    return e.json(200, {
      success: true,
      operator_cycle_start: now,
      operator_cycle_user: userId,
      operator_worked_seconds: ticket.getInt('operator_worked_seconds') || 0,
      work_hours: ticket.getFloat('work_hours') || 0,
      status: ticket.getString('status'),
      sla_response_at: ticket.getString('sla_response_at'),
      sla_response_start: ticket.getString('sla_response_start'),
      sla_response_deadline: ticket.getString('sla_response_deadline'),
      sla_response_time_seconds: ticket.getInt('sla_response_time_seconds') || 0,
      sla_status: ticket.getString('sla_status'),
      sla_response_compliance: ticket.getString('sla_response_compliance') || '',
    })
  },
  $apis.requireAuth(),
)

// Endpoint para parar/encerrar ciclo de trabalho do operador manualmente
routerAdd(
  'POST',
  '/backend/v1/tickets/{id}/stop-work-cycle',
  (e) => {
    var id = e.request.pathValue('id')
    var userId = e.auth ? e.auth.id : ''
    if (!userId) return e.unauthorizedError('auth required')

    var ticket = null
    try {
      ticket = $app.findRecordById('tickets', id)
    } catch (fErr) {
      return e.json(404, {
        error:
          'Chamado não encontrado (pode ter sido removido por outro usuário). Atualize a lista e tente novamente.',
      })
    }
    var cycleStartStr = ticket.getString('operator_cycle_start')
    if (!cycleStartStr) {
      return e.json(200, {
        success: true,
        message: 'Nenhum ciclo ativo para encerrar',
        operator_worked_seconds: ticket.getInt('operator_worked_seconds') || 0,
      })
    }

    var now = new Date()
    var nowIso = now.toISOString()
    var cycleStartTime = new Date(cycleStartStr).getTime()
    var elapsedSec = Math.max(1, Math.round((now.getTime() - cycleStartTime) / 1000))

    var currentWorkedSec = ticket.getInt('operator_worked_seconds') || 0
    var newWorkedSec = currentWorkedSec + elapsedSec
    ticket.set('operator_worked_seconds', newWorkedSec)
    ticket.set('work_hours', Number((newWorkedSec / 3600).toFixed(4)))
    ticket.set('operator_cycle_start', '')
    ticket.set('operator_cycle_user', '')

    $app.save(ticket)

    var ch = Math.floor(elapsedSec / 3600)
    var cm = Math.floor((elapsedSec % 3600) / 60)
    var cs = elapsedSec % 60
    var cycleTimeFormatted =
      String(ch).padStart(2, '0') +
      ':' +
      String(cm).padStart(2, '0') +
      ':' +
      String(cs).padStart(2, '0')

    // Salva interação/log com o tempo gasto
    try {
      var interCol = $app.findCollectionByNameOrId('ticket_interactions')
      var interRec = new Record(interCol)
      interRec.set('ticket', id)
      interRec.set('author', userId)
      interRec.set('type', 'Interno')
      interRec.set(
        'content',
        'Ciclo de atendimento encerrado (' +
          cycleTimeFormatted +
          ' - ' +
          elapsedSec +
          's). Tempo salvo em Horas Trabalhadas.',
      )
      interRec.set('origin', 'Cronômetro')
      interRec.set('duration_minutes', Math.round((elapsedSec / 60) * 100) / 100)
      interRec.set('hour_type', 'Contratada')
      interRec.set('billing_status', 'Faturável')
      $app.save(interRec)
    } catch (_) {}

    return e.json(200, {
      success: true,
      elapsed_seconds: elapsedSec,
      operator_worked_seconds: newWorkedSec,
      work_hours: ticket.getFloat('work_hours') || 0,
    })
  },
  $apis.requireAuth(),
)

// Endpoint para PAUSAR o Ciclo de Trabalho do operador.
// IMPORTANTE: a pausa do ciclo de trabalho NÃO interfere no SLA em hipótese
// alguma — não toca em sla_paused, sla_pauses, sla_status, prazos ou totais de
// pausa de SLA. Serve APENAS para contabilização das horas de trabalho.
routerAdd(
  'POST',
  '/backend/v1/tickets/{id}/pause-work-cycle',
  (e) => {
    var id = e.request.pathValue('id')
    var userId = e.auth ? e.auth.id : ''
    if (!userId) return e.unauthorizedError('auth required')

    var data = e.requestInfo().body || {}
    var reason = data.reason ? String(data.reason).trim() : ''
    var description = data.description ? String(data.description).trim() : ''

    if (!reason) {
      return e.json(400, { error: 'Motivo da pausa do ciclo de trabalho é obrigatório' })
    }
    if (reason === 'Outro' && (!description || description.length < 3)) {
      return e.json(400, { error: 'Descrição obrigatória quando o motivo é "Outro"' })
    }

    var ticket = null
    try {
      ticket = $app.findRecordById('tickets', id)
    } catch (fErr) {
      return e.json(404, {
        error:
          'Chamado não encontrado (pode ter sido removido por outro usuário). Atualize a lista e tente novamente.',
      })
    }
    var cycleStartStr = ticket.getString('operator_cycle_start')
    if (!cycleStartStr) {
      return e.json(400, { error: 'Nenhum ciclo de trabalho ativo para pausar' })
    }

    var now = new Date()
    var nowIso = now.toISOString()
    var cycleStartTime = new Date(cycleStartStr).getTime()
    var elapsedSec = Math.max(1, Math.round((now.getTime() - cycleStartTime) / 1000))

    // Acumula o trecho decorrido nas horas trabalhadas do operador
    var currentWorkedSec = ticket.getInt('operator_worked_seconds') || 0
    var newWorkedSec = currentWorkedSec + elapsedSec
    ticket.set('operator_worked_seconds', newWorkedSec)
    ticket.set('work_hours', Number((newWorkedSec / 3600).toFixed(4)))
    // Fecha o ciclo aberto — relógio do ciclo para aqui; SLA intocado
    ticket.set('operator_cycle_start', '')
    ticket.set('operator_cycle_user', '')

    $app.save(ticket)

    var ch = Math.floor(elapsedSec / 3600)
    var cm = Math.floor((elapsedSec % 3600) / 60)
    var cs = elapsedSec % 60
    var cycleTimeFormatted =
      String(ch).padStart(2, '0') +
      ':' +
      String(cm).padStart(2, '0') +
      ':' +
      String(cs).padStart(2, '0')

    // Registro próprio de pausa do ciclo (independente de sla_pauses)
    try {
      var wcpCol = $app.findCollectionByNameOrId('operator_work_cycle_pauses')
      var wcpRec = new Record(wcpCol)
      wcpRec.set('ticket', id)
      wcpRec.set('operator', userId)
      wcpRec.set('reason', reason)
      wcpRec.set('description', description)
      wcpRec.set('paused_at', nowIso)
      wcpRec.set('worked_seconds_in_cycle', elapsedSec)
      $app.save(wcpRec)
    } catch (wcpErr) {
      $app.logger().error('pause-work-cycle: cycle pause record failed', 'error', wcpErr.message)
    }

    // Auditoria em ticket_history (ação própria, sem tocar SLA)
    try {
      var histColW = $app.findCollectionByNameOrId('ticket_history')
      var histW = new Record(histColW)
      histW.set('ticket', id)
      histW.set('user', userId)
      histW.set('action', 'Pausar Ciclo de Trabalho')
      histW.set('field', 'operator_cycle_start')
      histW.set('old_value', 'Em curso')
      histW.set(
        'new_value',
        'Pausado — Motivo: ' +
          reason +
          (description ? ' — ' + description : '') +
          '. Trecho contabilizado: ' +
          cycleTimeFormatted +
          '. Horas Trabalhadas acumuladas: ' +
          newWorkedSec +
          's. SLA não afetado.',
      )
      $app.save(histW)
    } catch (hErrW) {
      $app.logger().error('pause-work-cycle: history logging failed', 'error', hErrW.message)
    }

    return e.json(200, {
      success: true,
      paused: true,
      reason: reason,
      elapsed_seconds: elapsedSec,
      operator_worked_seconds: newWorkedSec,
      work_hours: ticket.getFloat('work_hours') || 0,
    })
  },
  $apis.requireAuth(),
)

// Endpoint para RETOMAR o Ciclo de Trabalho do operador.
// Também NÃO interfere no SLA: apenas reabre o ciclo de contagem de horas.
routerAdd(
  'POST',
  '/backend/v1/tickets/{id}/resume-work-cycle',
  (e) => {
    var id = e.request.pathValue('id')
    var userId = e.auth ? e.auth.id : ''
    if (!userId) return e.unauthorizedError('auth required')

    var ticket = null
    try {
      ticket = $app.findRecordById('tickets', id)
    } catch (fErr) {
      return e.json(404, {
        error:
          'Chamado não encontrado (pode ter sido removido por outro usuário). Atualize a lista e tente novamente.',
      })
    }
    if (ticket.getString('operator_cycle_start')) {
      return e.json(200, {
        success: true,
        message: 'Ciclo de trabalho já em andamento',
        operator_cycle_start: ticket.getString('operator_cycle_start'),
        operator_worked_seconds: ticket.getInt('operator_worked_seconds') || 0,
      })
    }

    var status = ticket.getString('status')
    if (status === 'Resolvido' || status === 'Encerrado' || status === 'Cancelado') {
      return e.json(400, { error: 'Não é possível retomar ciclo em chamado finalizado' })
    }

    // Gate de captura (v0.0.694): chamado aberto não capturado não retoma ciclo
    // de trabalho. Isentos: superuser e role admin (mesma isenção dos demais
    // gates A0). A gravação abaixo usa $app.save() e não dispara o gate de
    // request de A0_capture_gate — por isso a checagem é INLINE aqui.
    var isSuperuserRS = false
    try {
      isSuperuserRS = e.hasSuperuserAuth()
    } catch (_) {}
    var isAdminRS = false
    try {
      isAdminRS = userId && String(e.auth.getString('role') || '') === 'admin'
    } catch (_) {}
    if (!isSuperuserRS && !isAdminRS) {
      var gateCapturedRS = ''
      try {
        gateCapturedRS = String(ticket.getString('captured_by') || '')
      } catch (_) {}
      if (!gateCapturedRS) {
        $app
          .logger()
          .warn(
            'ticket_start_service: retomada de ciclo bloqueada sem captura',
            'ticket',
            id,
            'user',
            userId,
          )
        return e.json(400, {
          error:
            'Chamado não capturado — capture o chamado antes de iniciar o ciclo de trabalho (regra de gestão de atendimento).',
        })
      }
    }

    // BLOQUEIO DE CICLO DUPLO: helper 100% inline (JSVM — funções de topo de
    // arquivo NÃO são visíveis dentro dos callbacks). Se o operador já tem
    // ciclo aberto em OUTRO chamado (não finalizado), a Retomada é recusada 409.
    var findOpenCycleInOtherTicket = function (currentTicketId, uid) {
      if (!uid) return null
      try {
        // Comparação de campo DATE com "" (operator_cycle_start != '') é
        // rejeitada pelo parser de filtros — consulta só por usuário/id e o
        // ciclo aberto é verificado em JS (campo vazio ou época nula).
        var others = $app.findRecordsByFilter(
          'tickets',
          "operator_cycle_user = '" + uid + "' && id != '" + currentTicketId + "'",
          '-operator_cycle_start',
          5,
          0,
        )
        for (var i = 0; i < others.length; i++) {
          var t = others[i]
          var st = t.getString('status')
          if (st === 'Resolvido' || st === 'Encerrado' || st === 'Cancelado') continue
          var cycStart = t.getString('operator_cycle_start')
          if (!cycStart || cycStart.indexOf('0001-01-01') === 0) continue
          return { id: t.id, number: t.getString('number') || t.id }
        }
      } catch (cErr) {
        // Falha na consulta NUNCA bloqueia o Play (fail-open): loga e deixa passar.
        try {
          $app.logger().error('ticket_start_service: cycle-check failed', 'error', cErr.message)
        } catch (_) {}
      }
      return null
    }
    var cycleBlock = findOpenCycleInOtherTicket(id, userId)
    if (cycleBlock) {
      return e.json(409, {
        error:
          'Você já possui um ciclo de trabalho iniciado no chamado #' +
          cycleBlock.number +
          '. Finalize aquele ciclo antes de iniciar um novo.',
        active_ticket_number: cycleBlock.number,
        active_ticket_id: cycleBlock.id,
      })
    }

    var now = new Date().toISOString()
    ticket.set('operator_cycle_start', now)
    ticket.set('operator_cycle_user', userId)

    // Fecha a última pausa de ciclo aberta (registra duração da pausa)
    try {
      // Comparação de DATE com "" é rejeitada pelo parser — filtra em JS.
      var openWcp = $app.findRecordsByFilter(
        'operator_work_cycle_pauses',
        'ticket = "' + id + '"',
        '-created',
        5,
        0,
      )
      var openWcpRec = null
      for (var w = 0; w < openWcp.length; w++) {
        var wra = openWcp[w].getString('resumed_at')
        if (!wra || wra.indexOf('0001-01-01') === 0) {
          openWcpRec = openWcp[w]
          break
        }
      }
      if (openWcpRec) {
        var wcpRec2 = openWcpRec
        var pausedAtStr = wcpRec2.getString('paused_at')
        var pauseMinutes = 0
        if (pausedAtStr) {
          var diffMs = new Date(now).getTime() - new Date(pausedAtStr).getTime()
          pauseMinutes = Math.max(0, Math.round(diffMs / 60000))
        }
        wcpRec2.set('resumed_at', now)
        wcpRec2.set('paused_minutes', pauseMinutes)
        $app.save(wcpRec2)
      }
    } catch (wcpErr2) {
      $app.logger().error('resume-work-cycle: close pause record failed', 'error', wcpErr2.message)
    }

    // Save blindado: exceção em hooks de update não pode derrubar a rota com
    // "erro na operação". Fallback SQL direto garante a retomada do ciclo.
    try {
      $app.save(ticket)
    } catch (saveErr) {
      try {
        $app
          .logger()
          .error(
            'resume-work-cycle: save failed, fallback SQL',
            'error',
            (saveErr && saveErr.message) || String(saveErr),
          )
      } catch (_) {}
      try {
        $app
          .db()
          .newQuery(
            'UPDATE tickets SET operator_cycle_start = {:oc}, operator_cycle_user = {:ou} WHERE id = {:id}',
          )
          .bind({
            oc: ticket.getString('operator_cycle_start'),
            ou: ticket.getString('operator_cycle_user'),
            id: id,
          })
          .execute()
      } catch (sqlErr) {
        return e.json(500, {
          error:
            'Não foi possível retomar o ciclo de trabalho agora. Tente novamente em instantes.',
        })
      }
    }

    // Auditoria em ticket_history
    try {
      var histColR = $app.findCollectionByNameOrId('ticket_history')
      var histR = new Record(histColR)
      histR.set('ticket', id)
      histR.set('user', userId)
      histR.set('action', 'Retomar Ciclo de Trabalho')
      histR.set('field', 'operator_cycle_start')
      histR.set('old_value', 'Pausado')
      histR.set(
        'new_value',
        'Retomado em ' + now + '. Contagem de horas do operador reativada. SLA não afetado.',
      )
      $app.save(histR)
    } catch (hErrR) {
      $app.logger().error('resume-work-cycle: history logging failed', 'error', hErrR.message)
    }

    return e.json(200, {
      success: true,
      paused: false,
      operator_cycle_start: now,
      operator_cycle_user: userId,
      operator_worked_seconds: ticket.getInt('operator_worked_seconds') || 0,
      work_hours: ticket.getFloat('work_hours') || 0,
    })
  },
  $apis.requireAuth(),
)

// Endpoint para registrar Horas de Acompanhamento
routerAdd(
  'POST',
  '/backend/v1/tickets/{id}/accompaniment',
  (e) => {
    var id = e.request.pathValue('id')
    var userId = e.auth ? e.auth.id : ''
    if (!userId) return e.unauthorizedError('auth required')

    var data = e.requestInfo().body || {}
    var logContent = data.content ? String(data.content).trim() : ''
    var durationMinutes = Number(data.duration_minutes) || 0
    var durationSeconds = Number(data.duration_seconds) || Math.round(durationMinutes * 60)
    var hourType = data.hour_type ? String(data.hour_type) : 'Contratada'
    var billingStatus = data.billing_status ? String(data.billing_status) : 'Faturável'
    var isInternal = data.is_internal !== false // padrão interno se omitido, respeita boolean

    // Retrocompetência (opcional, perfis com admin_accompaniment_hours_edit):
    // grava o log com a data informada como created — assim o relatório mensal
    // (que filtra por created) captura a correção no mês de competência.
    var competencyDate = data.competency_date ? String(data.competency_date).trim() : ''
    if (competencyDate && !/^\d{4}-\d{2}-\d{2}/.test(competencyDate)) {
      return e.json(400, { error: 'Data de competência inválida (use AAAA-MM-DD)' })
    }
    if (competencyDate) competencyDate = competencyDate.substring(0, 10)

    if (!logContent) {
      return e.json(400, { error: 'O relato / log de acompanhamento é obrigatório' })
    }
    if (durationSeconds <= 0) {
      return e.json(400, { error: 'Tempo gasto de acompanhamento inválido' })
    }

    var ticket = null
    try {
      ticket = $app.findRecordById('tickets', id)
    } catch (fErr) {
      return e.json(404, {
        error:
          'Chamado não encontrado (pode ter sido removido por outro usuário). Atualize a lista e tente novamente.',
      })
    }

    // Gate de captura (v0.0.694): chamado aberto não capturado não recebe horas
    // de log. Isentos: superuser, role admin e chamados finalizados (mesma
    // isenção dos demais gates A0). A gravação abaixo usa $app.save() e não
    // dispara o gate de request de A0_capture_gate — por isso a checagem é
    // INLINE aqui.
    var isSuperuserAC = false
    try {
      isSuperuserAC = e.hasSuperuserAuth()
    } catch (_) {}
    var isAdminAC = false
    try {
      isAdminAC = userId && String(e.auth.getString('role') || '') === 'admin'
    } catch (_) {}
    if (!isSuperuserAC && !isAdminAC) {
      var gateCapturedAC = ''
      try {
        gateCapturedAC = String(ticket.getString('captured_by') || '')
      } catch (_) {}
      var gateStatusAC = ''
      try {
        gateStatusAC = String(ticket.getString('status') || '')
      } catch (_) {}
      var isGateExemptAC =
        gateStatusAC === 'Resolvido' || gateStatusAC === 'Encerrado' || gateStatusAC === 'Cancelado'
      if (!gateCapturedAC && !isGateExemptAC) {
        $app
          .logger()
          .warn(
            'ticket_start_service: horas de acompanhamento bloqueadas sem captura',
            'ticket',
            id,
            'user',
            userId,
          )
        return e.json(400, {
          error:
            'Chamado não capturado — capture o chamado antes de lançar horas (regra de gestão de atendimento).',
        })
      }
    }

    // Formata tempo gasto em HH:MM:SS
    var ah = Math.floor(durationSeconds / 3600)
    var am = Math.floor((durationSeconds % 3600) / 60)
    var as = durationSeconds % 60
    var formattedAccTime =
      String(ah).padStart(2, '0') +
      ':' +
      String(am).padStart(2, '0') +
      ':' +
      String(as).padStart(2, '0')

    // Atualiza contadores no ticket:
    // Horas via log alimentam Horas de Acompanhamento (accompaniment_seconds).
    // Horas de play/pause alimentam Total de Horas Trabalhadas (operator_worked_seconds).
    var currentAccSec = ticket.getInt('accompaniment_seconds') || 0
    var newAccSec = currentAccSec + durationSeconds
    ticket.set('accompaniment_seconds', newAccSec)

    var currentWorkedSec = ticket.getInt('operator_worked_seconds') || 0
    var newWorkedSec = currentWorkedSec // NÃO soma em operator_worked_seconds: horas de acompanhamento debitam apenas da franquia
    ticket.set('operator_worked_seconds', newWorkedSec)
    ticket.set('work_hours', Number((newWorkedSec / 3600).toFixed(4)))
    $app.save(ticket)

    // Texto com a log exatamente como está, contendo o tempo gasto explícito
    var fullContent =
      logContent +
      '\n\n[Acompanhamento registrado: ' +
      formattedAccTime +
      ' (' +
      Math.round(durationSeconds / 60) +
      ' min)]'

    var interCol = $app.findCollectionByNameOrId('ticket_interactions')
    var interRec = new Record(interCol)
    interRec.set('ticket', id)
    interRec.set('author', userId)
    interRec.set('type', isInternal ? 'Interno' : 'Público')
    interRec.set('content', fullContent)
    interRec.set('origin', 'Manual')
    interRec.set('duration_minutes', Math.round((durationSeconds / 60) * 100) / 100)
    interRec.set('hour_type', hourType)
    interRec.set('billing_status', billingStatus)
    $app.save(interRec)

    // Retrocompetência: created é autodate e não aceita set() no record API —
    // SQL direto (mesmo padrão da migration 0139). 12:00 UTC evita deslocar
    // o dia por fuso.
    if (competencyDate) {
      try {
        $app
          .db()
          .newQuery('UPDATE ticket_interactions SET created = {:created} WHERE id = {:id}')
          .bind({ id: interRec.id, created: competencyDate + ' 12:00:00.000Z' })
          .execute()
      } catch (err) {
        $app.logger().error('Error setting competency date on accompaniment', 'error', err.message)
      }
    }

    // Histórico de auditoria
    try {
      var histCol = $app.findCollectionByNameOrId('ticket_history')
      var hist = new Record(histCol)
      hist.set('ticket', id)
      hist.set('user', userId)
      hist.set('action', 'Horas de Acompanhamento')
      hist.set('field', 'accompaniment_seconds')
      hist.set('old_value', String(currentAccSec) + 's')
      hist.set(
        'new_value',
        '+' + formattedAccTime + ' somado em Horas de Acompanhamento. Total: ' + newAccSec + 's',
      )
      $app.save(hist)
    } catch (_) {}

    return e.json(200, {
      success: true,
      accompaniment_seconds: newAccSec,
      operator_worked_seconds: newWorkedSec,
      work_hours: ticket.getFloat('work_hours') || 0,
      interaction_id: interRec.id,
    })
  },
  $apis.requireAuth(),
)
