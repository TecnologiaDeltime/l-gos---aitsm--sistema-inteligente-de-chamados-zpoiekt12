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

    // ---------- Helper de prazo (100% inline neste callback) ----------
    // bhComputeDeadline e TZ_OFFSET_SAO_PAULO_MIN são publicados por
    // A1_sla_business_hours.js via globalThis. Dentro do callback do JSVM eles
    // NÃO existem como identificadores "nus" (ReferenceError já visto nos logs
    // de produção) — o acesso tem de ser via globalThis COM typeof guard e
    // fallback para calendário contínuo, mesmo padrão de email_ingestion.
    var captureOffsetMin =
      typeof globalThis.TZ_OFFSET_SAO_PAULO_MIN !== 'undefined'
        ? globalThis.TZ_OFFSET_SAO_PAULO_MIN
        : -180
    var captureComputeDeadline = function (fromMs, minutes) {
      try {
        if (typeof globalThis.bhComputeDeadline === 'function') {
          return globalThis.bhComputeDeadline(fromMs, minutes, captureOffsetMin)
        }
      } catch (_) {}
      return null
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

    var nowIso = new Date().toISOString()
    var nowTime = new Date(nowIso).getTime()

    var createdStr = ticket.getString('created')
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
      var calculatedDeadline = captureComputeDeadline(createdTime, targetRespMin)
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
