// Endpoint de CAPTURA do chamado (botão "Capturar" na ficha).
// Semântica nova (desacoplada do ciclo de trabalho):
// - Finaliza o SLA Resposta na hora (marca a resposta como cumprida,
//   independente de Play/Pause);
// - Registra QUEM capturou (captured_by) e QUANDO (captured_at);
// - Move o chamado para "Em Atendimento" com o capturador como operador
//   responsável — o operador afirma que VIU o chamado e o colocou em sua
//   organização de trabalho;
// - Para chamados direcionados pelo Agente IA, a captura continua
//   obrigatória pelo operador para afirmar que viu e assumiu o chamado.
// Dupla barreira de permissão: frontend esconde o botão (usePermissions) e
// este hook valida server-side (admin OU item 'tickets_capture' do módulo
// 'tickets' concedido no perfil do operador).
//
// Regras do SLA Solução: NÃO são afetadas pela captura — o prazo de solução
// continua contando normalmente (expediente da empresa, pausas de SLA).
routerAdd(
  'POST',
  '/backend/v1/tickets/{id}/capture',
  (e) => {
    var id = e.request.pathValue('id')
    var userId = e.auth ? e.auth.id : ''
    if (!userId) return e.unauthorizedError('Autenticação obrigatória')

    // ---------- Helper de expediente (100% inline, mesma lógica do
    // ticket_on_create.js e do recálculo A0_sla_recompute_oneshot.js) ----------
    // Não usa globalThis: publicações entre callbacks do JSVM não são confiáveis.
    // Retorna null somente quando NÃO há expediente cadastrado (24x7).
    var captureComputeDeadline = function (fromMs, minutes) {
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
      var dateKeyOf = function (utcMs) {
        var dd = new Date(utcMs + offsetMin * 60000)
        return (
          dd.getUTCFullYear() +
          '-' +
          ('0' + (dd.getUTCMonth() + 1)).slice(-2) +
          '-' +
          ('0' + dd.getUTCDate()).slice(-2)
        )
      }
      var nextDayKey = function (dateKey) {
        var dd = new Date(new Date(dateKey + 'T00:00:00Z').getTime() + 24 * 3600 * 1000)
        return (
          dd.getUTCFullYear() +
          '-' +
          ('0' + (dd.getUTCMonth() + 1)).slice(-2) +
          '-' +
          ('0' + dd.getUTCDate()).slice(-2)
        )
      }
      var winFor = function (dateKey) {
        var d0 = new Date(dateKey + 'T00:00:00Z')
        var dw = week[d0.getUTCDay()]
        if (!dw || !dw.enabled) return null
        if (hol && (hol[dateKey] || hol['*-' + dateKey.slice(5)])) return null
        var base = d0.getTime() - offsetMin * 60000
        return { start: base + dw.start * 60000, end: base + dw.end * 60000 }
      }
      var remaining = minutes
      var guard = 0
      var cursorMs = fromMs
      var dKey = dateKeyOf(cursorMs)
      while (remaining > 0 && guard < 400) {
        guard++
        var win = winFor(dKey)
        if (!win) {
          dKey = nextDayKey(dKey)
          continue
        }
        if (cursorMs < win.start) cursorMs = win.start
        if (cursorMs >= win.end) {
          cursorMs = win.end
          dKey = nextDayKey(dKey)
          continue
        }
        var avail = Math.floor((win.end - cursorMs) / 60000)
        if (avail >= remaining) {
          cursorMs += remaining * 60000
          remaining = 0
          break
        }
        remaining -= avail
        cursorMs = win.end
        dKey = nextDayKey(dKey)
      }
      if (remaining > 0) return null
      return new Date(cursorMs).toISOString()
    }

    // ---------- Dupla barreira (server-side) ----------
    var canCapture = e.auth.getString('role') === 'admin'
    if (!canCapture) {
      try {
        var profId = e.auth.getString('profile_id')
        if (profId) {
          var permRows = $app.findRecordsByFilter(
            'profile_permissions',
            'profile = "' +
              profId +
              '" && item_key = "tickets_capture" && granted = true && (module_key = "tickets" || module_key = "clients")',
            '',
            1,
            0,
          )
          canCapture = permRows.length > 0
        }
      } catch (_) {}
    }
    if (!canCapture) {
      return e.forbiddenError('Sem permissão para capturar chamados')
    }

    // ---------- Ticket ----------
    var ticket
    try {
      ticket = $app.findRecordById('tickets', id)
    } catch (_) {
      return e.notFoundError('Chamado não encontrado')
    }

    var status = ticket.getString('status')
    if (status === 'Resolvido' || status === 'Encerrado' || status === 'Cancelado') {
      return e.json(400, { error: 'Não é possível capturar um chamado finalizado' })
    }

    var alreadyCaptured = ticket.getString('captured_by')
    if (alreadyCaptured) {
      return e.json(200, {
        success: true,
        already_captured: true,
        captured_by: alreadyCaptured,
        captured_at: ticket.getString('captured_at'),
        captured_by_name: ticket.getString('captured_by_name'),
        message:
          'Chamado já capturado por ' + (ticket.getString('captured_by_name') || 'outro operador'),
      })
    }

    // ---------- GATE DE CATEGORIA (v0.0.697) ----------
    // Chamado sem Categoria principal e/ou Atividade (subcategoria) NÃO pode
    // ser capturado: o operador precisa classificar o chamado (manualmente ou
    // pela IA) antes. Categoria apontando para registro com deleted=true ou
    // active=false na coleção tkt_categories conta como ausente (soft-delete).
    // Isentos: os mesmos admins/perfis de captura já validados acima — o gate
    // vale para todo mundo que consegue CHEGAR até aqui.
    var gateCatId = ticket.getString('category')
    var gateSubId = ticket.getString('subcategory')
    if (!gateCatId || !gateSubId) {
      return e.json(400, {
        error:
          'Chamado não pode ser capturado sem Categoria e atividade — classifique o chamado (manualmente ou pela IA) antes de capturar.',
      })
    }
    try {
      var gateCatRec = $app.findRecordById('tkt_categories', gateCatId)
      if (!gateCatRec || gateCatRec.getBool('deleted') || !gateCatRec.getBool('active')) {
        return e.json(400, {
          error:
            'Chamado não pode ser capturado sem Categoria e atividade — classifique o chamado (manualmente ou pela IA) antes de capturar.',
        })
      }
    } catch (_) {
      return e.json(400, {
        error:
          'Chamado não pode ser capturado sem Categoria e atividade — classifique o chamado (manualmente ou pela IA) antes de capturar.',
      })
    }
    try {
      var gateSubRec = $app.findRecordById('tkt_categories', gateSubId)
      if (!gateSubRec || gateSubRec.getBool('deleted') || !gateSubRec.getBool('active')) {
        return e.json(400, {
          error:
            'Chamado não pode ser capturado sem Categoria e atividade — classifique o chamado (manualmente ou pela IA) antes de capturar.',
        })
      }
    } catch (_) {
      return e.json(400, {
        error:
          'Chamado não pode ser capturado sem Categoria e atividade — classifique o chamado (manualmente ou pela IA) antes de capturar.',
      })
    }

    var nowIso = new Date().toISOString()
    var nowTime = new Date(nowIso).getTime()

    // PocketBase entrega datetimes com ESPAÇO em vez de "T" (e sem fuso = UTC).
    var createdStr = ticket.getString('created').trim().replace(' ', 'T')
    if (createdStr && !/[Zz]|[+-]\d{2}:?\d{2}$/.test(createdStr)) createdStr += 'Z'
    var createdTime = createdStr ? new Date(createdStr).getTime() : nowTime
    var responseElapsedSec = 0
    if (!isNaN(createdTime) && nowTime >= createdTime) {
      responseElapsedSec = Math.max(0, Math.round((nowTime - createdTime) / 1000))
    }

    // ---------- Finaliza o SLA Resposta na hora ----------
    var slaResponseDeadlineStr = ticket.getString('sla_response_deadline')
    var responseMet = true
    if (slaResponseDeadlineStr) {
      var dlMs = new Date(slaResponseDeadlineStr).getTime()
      if (!isNaN(dlMs)) responseMet = nowTime <= dlMs
    }

    var pauseTotalMin = ticket.getInt('sla_pause_total_minutes') || 0
    var slaSourceLabel = ''
    if (!slaResponseDeadlineStr) {
      // Prazo nunca calculado: apura do catálogo (precedência sub > categoria >
      // empresa > contrato; fallback 30 min) considerando o expediente.
      var targetRespMin = 0
      var subCatId = ticket.getString('subcategory')
      var catId = ticket.getString('category')
      var companyId = ticket.getString('company')
      var contractId = ticket.getString('contract')
      if (subCatId) {
        try {
          var subCatRec = $app.findRecordById('tkt_categories', subCatId)
          // Atividade excluída (soft-delete) NUNCA aplica SLA.
          if (subCatRec && subCatRec.getBool('deleted')) subCatRec = null
          var sResp = (subCatRec && subCatRec.getInt('sla_response_minutes')) || 0
          if (sResp > 0) {
            targetRespMin = sResp
            if (!slaSourceLabel)
              slaSourceLabel = 'Atividade: ' + (subCatRec.getString('name') || 'Catálogo')
          }
        } catch (_) {}
      }
      if (!targetRespMin && catId) {
        try {
          var catRec = $app.findRecordById('tkt_categories', catId)
          if (catRec && catRec.getBool('deleted')) catRec = null
          var cResp = (catRec && catRec.getInt('sla_response_minutes')) || 0
          if (cResp > 0) {
            targetRespMin = cResp
            if (!slaSourceLabel)
              slaSourceLabel = 'Atividade: ' + (catRec.getString('name') || 'Catálogo')
          }
        } catch (_) {}
      }
      if (!targetRespMin && companyId) {
        try {
          var compRec = $app.findRecordById('companies', companyId)
          var compResp = compRec.getInt('sla_response_minutes') || 0
          if (compResp > 0) {
            targetRespMin = compResp
            if (!slaSourceLabel)
              slaSourceLabel =
                'Cliente: ' + (compRec.getString('trade_name') || 'Configuração do Cliente')
          }
        } catch (_) {}
      }
      if (!targetRespMin && contractId) {
        try {
          var cntrRec = $app.findRecordById('contracts', contractId)
          var cntrResp = cntrRec.getInt('sla_response_time') || 0
          if (cntrResp > 0) {
            targetRespMin = cntrResp
            if (!slaSourceLabel) slaSourceLabel = 'Contrato'
          }
        } catch (_) {}
      }
      if (!targetRespMin) {
        targetRespMin = 30
        if (!slaSourceLabel) slaSourceLabel = 'Padrão do Sistema'
      }
      // Prazo de captura pelo MESMO expediente do SLA solução. Só cai no
      // calendário contínuo quando não há expediente cadastrado (null).
      var calculatedDeadline = isNaN(createdTime)
        ? null
        : captureComputeDeadline(createdTime, targetRespMin)
      if (!calculatedDeadline) {
        calculatedDeadline = new Date(createdTime + targetRespMin * 60000).toISOString()
      }
      ticket.set('sla_response_deadline', calculatedDeadline)
      slaResponseDeadlineStr = calculatedDeadline
      responseMet = nowTime <= new Date(calculatedDeadline).getTime()
      // sla_source reflete a origem REAL do prazo calculado. Se veio da
      // atividade do catálogo, sobrepõe qualquer outra marcação; se veio de
      // fallback (Cliente/Contrato/Padrão), só preenche quando vazio.
      if (slaSourceLabel) {
        if (slaSourceLabel.indexOf('Atividade:') === 0 || !ticket.getString('sla_source')) {
          ticket.set('sla_source', slaSourceLabel)
        }
      }
    }

    if (!ticket.getString('sla_response_start')) {
      ticket.set('sla_response_start', nowIso)
    }
    ticket.set('sla_response_at', nowIso)
    ticket.set('sla_response_time_seconds', responseElapsedSec)
    ticket.set('sla_response_compliance', responseMet ? 'Em conformidade' : 'Fora de conformidade')
    if (!ticket.getString('sla_status') || ticket.getString('sla_status') === 'Pausado') {
      ticket.set('sla_status', responseMet ? 'Dentro do Prazo' : 'Violado')
    }

    // Prazo de solução: garantido na captura também (mesma precedência do
    // Play, fallback 240 min) — nenhum chamado fica sem prazo de solução.
    if (!ticket.getString('sla_solution_deadline')) {
      var targetSolMin = 0
      var solSourceLabel = ''
      var subCatIdSol = ticket.getString('subcategory')
      var catIdSol = ticket.getString('category')
      var companyIdSol = ticket.getString('company')
      var contractIdSol = ticket.getString('contract')
      if (subCatIdSol) {
        try {
          var subRecSol = $app.findRecordById('tkt_categories', subCatIdSol)
          // Atividade excluída (soft-delete) NUNCA aplica SLA.
          if (subRecSol && subRecSol.getBool('deleted')) subRecSol = null
          var sSol = (subRecSol && subRecSol.getInt('sla_solution_minutes')) || 0
          if (sSol > 0) {
            targetSolMin = sSol
            solSourceLabel = 'Atividade: ' + (subRecSol.getString('name') || 'Catálogo')
          }
        } catch (_) {}
      }
      if (!targetSolMin && catIdSol) {
        try {
          var catRecSol = $app.findRecordById('tkt_categories', catIdSol)
          if (catRecSol && catRecSol.getBool('deleted')) catRecSol = null
          var cSol = (catRecSol && catRecSol.getInt('sla_solution_minutes')) || 0
          if (cSol > 0) {
            targetSolMin = cSol
            solSourceLabel = 'Atividade: ' + (catRecSol.getString('name') || 'Catálogo')
          }
        } catch (_) {}
      }
      if (!targetSolMin && companyIdSol) {
        try {
          var compRecSol = $app.findRecordById('companies', companyIdSol)
          var compSol = compRecSol.getInt('sla_solution_minutes') || 0
          if (compSol > 0) {
            targetSolMin = compSol
            solSourceLabel =
              'Cliente: ' + (compRecSol.getString('trade_name') || 'Configuração do Cliente')
          }
        } catch (_) {}
      }
      if (!targetSolMin && contractIdSol) {
        try {
          var cntrRecSol = $app.findRecordById('contracts', contractIdSol)
          // Unidade confirmada no schema/dados: contracts.sla_solution_time
          // é em MINUTOS (seed 240 = 4h; UI exibe via formatMinutes).
          var cntrSol = cntrRecSol.getInt('sla_solution_time') || 0
          if (cntrSol > 0) {
            targetSolMin = cntrSol
            solSourceLabel = 'Contrato'
          }
        } catch (_) {}
      }
      if (!targetSolMin) {
        targetSolMin = 240
        solSourceLabel = 'Padrão do Sistema'
      }
      // Pausas de SLA já acumuladas somam ao prazo (não reiniciam o relógio).
      var solDeadline = captureComputeDeadline(createdTime, targetSolMin + pauseTotalMin)
      if (!solDeadline) {
        solDeadline = new Date(createdTime + (targetSolMin + pauseTotalMin) * 60000).toISOString()
      }
      ticket.set('sla_solution_deadline', solDeadline)
      // sla_source reflete a origem REAL: atividade sobrepõe; fallback só
      // preenche quando o campo ainda está vazio.
      if (solSourceLabel) {
        if (solSourceLabel.indexOf('Atividade:') === 0 || !ticket.getString('sla_source')) {
          ticket.set('sla_source', solSourceLabel)
        }
      }
    }

    // ---------- Registra a captura ----------
    var operatorName = ''
    try {
      var userRec = $app.findRecordById('users', userId)
      operatorName = userRec.getString('name') || userRec.getString('email') || ''
    } catch (_) {}
    if (!operatorName) operatorName = 'Operador'

    ticket.set('captured_by', userId)
    ticket.set('captured_at', nowIso)
    ticket.set('captured_by_name', operatorName)

    // O chamado passa a estar em atendimento pelo operador que capturou.
    // tickets NÃO tem campo "operator" — o responsável é assigned_to.
    if (status !== 'Em Atendimento') {
      ticket.set('status', 'Em Atendimento')
    }
    if (!ticket.getString('assigned_to')) {
      ticket.set('assigned_to', userId)
    }

    $app.save(ticket)

    // ---------- Auditoria em ticket_history ----------
    var respH = Math.floor(responseElapsedSec / 3600)
    var respM = Math.floor((responseElapsedSec % 3600) / 60)
    var respS = responseElapsedSec % 60
    var formattedRespTime =
      (respH > 0 ? respH + 'h ' : '') + (respM > 0 || respH > 0 ? respM + 'min ' : '') + respS + 's'

    try {
      var histCol = $app.findCollectionByNameOrId('ticket_history')
      var hist = new Record(histCol)
      hist.set('ticket', id)
      hist.set('user', userId)
      hist.set('action', 'Capturar Chamado')
      hist.set('field', 'captured_by')
      hist.set('old_value', '')
      hist.set(
        'new_value',
        'Chamado capturado por ' +
          operatorName +
          ' em ' +
          nowIso +
          '. SLA Resposta finalizado na captura — Tempo apurado: ' +
          formattedRespTime +
          ' (' +
          (responseMet ? 'Em conformidade' : 'Fora de conformidade') +
          ').',
      )
      $app.save(hist)
    } catch (hErr) {
      $app.logger().error('capture: history logging failed', 'error', hErr.message)
    }

    // ---------- Interação interna de rastreabilidade ----------
    try {
      var interCol = $app.findCollectionByNameOrId('ticket_interactions')
      var interRec = new Record(interCol)
      interRec.set('ticket', id)
      interRec.set('author', userId)
      interRec.set('type', 'Interno')
      interRec.set(
        'content',
        '🎯 Captura realizada por ' +
          operatorName +
          ': chamado visto e assumido para a fila de atendimento. SLA Resposta finalizado na captura — Tempo apurado: ' +
          formattedRespTime +
          ' (' +
          (responseMet ? 'Em conformidade' : 'Fora de conformidade') +
          ').',
      )
      interRec.set('origin', 'Cronômetro')
      interRec.set('duration_minutes', 0)
      interRec.set('hour_type', 'Contratada')
      interRec.set('billing_status', 'Não Faturável')
      $app.save(interRec)
    } catch (iErr) {
      $app.logger().error('capture: interaction logging failed', 'error', iErr.message)
    }

    return e.json(200, {
      success: true,
      captured_by: userId,
      captured_by_name: operatorName,
      captured_at: nowIso,
      sla_response_at: ticket.getString('sla_response_at'),
      sla_response_time_seconds: responseElapsedSec,
      sla_response_compliance: ticket.getString('sla_response_compliance'),
      sla_status: ticket.getString('sla_status'),
      status: ticket.getString('status'),
      response_met: responseMet,
    })
  },
  $apis.requireAuth(),
)
