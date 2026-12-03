// ============================================================================
// Notificações por WhatsApp — enfileiramento server-side (canal NÃO conectado)
// ----------------------------------------------------------------------------
// A conexão real do WhatsApp é feita pelo administrador da organização via
// Conectores. Enquanto isso, este hook apenas ENFILEIRA notificações na
// coleção whatsapp_queue com status "pendente" — nada é enviado de verdade.
//
// Eventos observados (coleção tickets):
//   - ticket_created:        onCreate de tickets (status inicial)
//   - ticket_captured:       onCreate de ticket_history com action "Capturar Chamado"
//     (mesma string usada pelo frontend em TicketSheetHeader / captureTicket)
//   - ticket_paused:         onUpdate de tickets (status -> Pausado)
//   - ticket_resumed:        onUpdate de tickets (status sai de Pausado)
//   - sla_response_near:          cron a cada 5 min (prazo <= 30 min no futuro)
//   - sla_response_overdue / sla_solution_overdue: verificado por cron a cada 5 min
//   - approval_requested:    onCreate de approvals
//
// Cada disparo respeita: canal global habilitado + evento habilitado +
// template salvo (com fallback para o padrão do catálogo).
// JSVM: toda a lógica é 100% inline nos callbacks (sem helpers globais não
// publicados); slugs sem dígitos, prefixo A0_.
// ============================================================================

// ---------- Catálogo inline (espelha WHATSAPP_EVENT_CATALOG do frontend) ----------
var WA_CATALOG = {
  ticket_created: {
    label: 'Chamado criado',
    template:
      '🎫 Novo chamado {{ticket}} aberto.\nCliente: {{cliente}}\nTítulo: {{titulo}}\nPrioridade: {{prioridade}}\nStatus: {{status}}',
  },
  ticket_captured: {
    label: 'Chamado capturado',
    template:
      '👤 Chamado {{ticket}} capturado por {{operador}}.\nCliente: {{cliente}}\nStatus: {{status}}',
  },
  sla_response_near: {
    label: 'SLA Resposta próximo do vencimento',
    template:
      '⏰ Atenção: SLA Resposta do chamado {{ticket}} vence em breve ({{prazo}}).\nCliente: {{cliente}}\nPrioridade: {{prioridade}}\nOperador: {{operador}}',
  },
  sla_response_overdue: {
    label: 'SLA Resposta vencido',
    template:
      '🚨 Chamado {{ticket}}: SLA de Resposta VENCIDO (prazo {{prazo}}).\nCliente: {{cliente}}\nPrioridade: {{prioridade}}',
  },
  sla_solution_overdue: {
    label: 'SLA Solução vencido',
    template:
      '🚨 Chamado {{ticket}}: SLA de Solução VENCIDO (prazo {{prazo}}).\nCliente: {{cliente}}\nPrioridade: {{prioridade}}',
  },
  ticket_paused: {
    label: 'Chamado pausado',
    template:
      '⏸️ Chamado {{ticket}} pausado.\nCliente: {{cliente}}\nStatus: {{status}}\nOperador: {{operador}}',
  },
  ticket_resumed: {
    label: 'Chamado retomado',
    template:
      '▶️ Chamado {{ticket}} retomado.\nCliente: {{cliente}}\nStatus: {{status}}\nOperador: {{operador}}',
  },
  approval_requested: {
    label: 'Aprovação solicitada',
    template:
      '📝 Chamado {{ticket}} aguardando aprovação.\nCliente: {{cliente}}\nStatus: {{status}}\nPrazo: {{prazo}}',
  },
}

// ---------- Helpers 100% inline (publicados em globalThis p/ reuso interno) ----------
globalThis.waEnqueue = function (eventKey, vars, ticketRec, recipientName) {
  try {
    // 1) Canal global habilitado?
    var chanRows = $app.findRecordsByFilter(
      'whatsapp_channel_config',
      'scope = "global" && enabled = true',
      '',
      1,
      0,
    )
    if (chanRows.length === 0) return false

    // 2) Evento habilitado?
    var evRows = $app.findRecordsByFilter(
      'whatsapp_event_configs',
      'event_key = "' + eventKey + '" && enabled = true',
      '',
      1,
      0,
    )
    if (evRows.length === 0) return false

    // 3) Anti-duplicidade: mesmo chamado + evento nos últimos 30 min
    var ticketId = ticketRec ? ticketRec.id : ''
    var since = new Date(Date.now() - 30 * 60000).toISOString().replace('T', ' ')
    var dup = $app.findRecordsByFilter(
      'whatsapp_queue',
      'event_key = "' +
        eventKey +
        '" && ticket_id = "' +
        ticketId +
        '" && created > "' +
        since +
        '"',
      '',
      1,
      0,
    )
    if (dup.length > 0) return false

    // 4) Template (salvo > padrão do catálogo) + variáveis
    var tpl = evRows[0].getString('template') || (WA_CATALOG[eventKey] || {}).template || ''
    var message = tpl
      .replace(/\{\{\s*ticket\s*\}\}/g, vars.ticket || '')
      .replace(/\{\{\s*cliente\s*\}\}/g, vars.cliente || '')
      .replace(/\{\{\s*status\s*\}\}/g, vars.status || '')
      .replace(/\{\{\s*prioridade\s*\}\}/g, vars.prioridade || '')
      .replace(/\{\{\s*prazo\s*\}\}/g, vars.prazo || '')
      .replace(/\{\{\s*operador\s*\}\}/g, vars.operador || '')
      .replace(/\{\{\s*titulo\s*\}\}/g, vars.titulo || '')

    // 5) Enfileira (status "pendente" — sem envio real, canal desconectado)
    var col = $app.findCollectionByNameOrId('whatsapp_queue')
    var rec = new Record(col)
    rec.set('event_key', eventKey)
    rec.set('ticket_id', ticketId)
    rec.set('ticket_number', vars.ticket || '')
    rec.set('recipient', vars.recipient || '')
    rec.set('recipient_name', recipientName || 'Fila automática')
    rec.set('message', message)
    rec.set('status', 'pendente')
    $app.save(rec)
    return true
  } catch (err) {
    $app.logger().error('waEnqueue failed', 'event', eventKey, 'error', err.message)
    return false
  }
}

// Resolvedor inline de dados do chamado (cliente, prioridade, prazo, operador).
globalThis.waTicketVars = function (ticketRec) {
  var vars = {
    ticket: '',
    cliente: '',
    status: ticketRec.getString('status'),
    prioridade: ticketRec.getString('priority') || 'Média',
    prazo: '',
    operador: '',
    titulo: ticketRec.getString('title') || '',
    recipient: '',
  }
  vars.ticket = ticketRec.getString('number') || ticketRec.id
  try {
    var companyId = ticketRec.getString('company')
    if (companyId) {
      var comp = $app.findRecordById('companies', companyId)
      vars.cliente = comp.getString('name')
    }
  } catch (_) {}
  try {
    var assignedTo = ticketRec.getString('assigned_to')
    if (assignedTo) {
      var op = $app.findRecordById('users', assignedTo)
      vars.operador = op.getString('name') || op.getString('email') || ''
      vars.recipient = op.getString('phone') || ''
      vars.recipientName = vars.operador
    }
  } catch (_) {}
  var deadline =
    ticketRec.getString('sla_solution_deadline') || ticketRec.getString('sla_response_deadline')
  if (deadline) {
    var d = new Date(deadline)
    if (!isNaN(d.getTime())) vars.prazo = d.toLocaleString('pt-BR')
  }
  return vars
}

// ----------
// 1) Chamado criado
// ----------
onRecordCreate(function (e) {
  // só enfileira no estado inicial (evita criações via migrações/seed)
  try {
    var st = e.record.getString('status')
    if (st === 'Novo' || st === 'Aberto' || st === 'Novo Chamado') {
      var vars = globalThis.waTicketVars(e.record)
      globalThis.waEnqueue(
        'ticket_created',
        vars,
        e.record,
        vars.recipientName || 'Fila automática',
      )
    }
  } catch (err) {
    $app.logger().error('wa ticket_created failed', 'error', err.message)
  }
  return e.next()
}, 'tickets')

// ----------
// 2) Chamado capturado (auditado via ticket_history, action "Capturar Chamado")
// ----------
onRecordCreate(function (e) {
  try {
    if (e.record.getString('action') === 'Capturar Chamado') {
      var ticketId = e.record.getString('ticket')
      if (ticketId) {
        var t = $app.findRecordById('tickets', ticketId)
        var vars = globalThis.waTicketVars(t)
        if (!vars.operador) {
          try {
            var u = $app.findRecordById('users', e.record.getString('user'))
            vars.operador = u.getString('name') || u.getString('email') || ''
          } catch (_) {}
        }
        globalThis.waEnqueue('ticket_captured', vars, t, vars.recipientName || 'Fila automática')
      }
    }
  } catch (err) {
    $app.logger().error('wa ticket_captured failed', 'error', err.message)
  }
  return e.next()
}, 'ticket_history')

// ----------
// 3) Pausado / retomado
// ----------
onRecordUpdate(function (e) {
  try {
    var before = e.record.original().getString('status')
    var after = e.record.getString('status')
    var vars = null
    if (before !== 'Pausado' && after === 'Pausado') {
      vars = globalThis.waTicketVars(e.record)
      globalThis.waEnqueue('ticket_paused', vars, e.record, vars.recipientName || 'Fila automática')
    } else if (before === 'Pausado' && after !== 'Pausado') {
      vars = globalThis.waTicketVars(e.record)
      globalThis.waEnqueue(
        'ticket_resumed',
        vars,
        e.record,
        vars.recipientName || 'Fila automática',
      )
    }
  } catch (err) {
    $app.logger().error('wa paused/resumed failed', 'error', err.message)
  }
  return e.next()
}, 'tickets')

// ----------
// 4) Aprovação solicitada
// ----------
onRecordCreate(function (e) {
  try {
    var ticketId = e.record.getString('ticket')
    if (ticketId) {
      var t = $app.findRecordById('tickets', ticketId)
      var vars = globalThis.waTicketVars(t)
      globalThis.waEnqueue('approval_requested', vars, t, vars.recipientName || 'Fila automática')
    }
  } catch (err) {
    $app.logger().error('wa approval_requested failed', 'error', err.err || err.message)
  }
  return e.next()
}, 'approvals')

// ----------
// 5) SLA próximo do vencimento + vencidos — cron a cada 5 minutos.
//    Percorre chamados com SLA violado (ou prestes a violar) e ainda sem fila
//    para aquele evento (a anti-duplicidade do waEnqueue impede
//    re-enfileiramento por 30 min).
// ----------
cronAdd('whatsapp_sla_queue_cron', '*/5 * * * *', function () {
  var nowIso = new Date().toISOString()
  var nowMs = new Date(nowIso).getTime()
  var nearMs = nowMs + 30 * 60000 // janela de "próximo do vencimento": 30 min

  // SLA Resposta próximo do vencimento: prazo nos próximos 30 min,
  // resposta ainda não dada e chamado em aberto.
  try {
    var respNear = $app.findRecordsByFilter(
      'tickets',
      'sla_response_deadline != "" && sla_response_at = "" && sla_response_deadline >= "' +
        nowIso +
        '" && sla_response_deadline <= "' +
        new Date(nearMs).toISOString() +
        '" && (status != "Resolvido" && status != "Encerrado" && status != "Cancelado")',
      '',
      50,
      0,
    )
    for (var k = 0; k < respNear.length; k++) {
      var t0 = respNear[k]
      var vars0 = globalThis.waTicketVars(t0)
      globalThis.waEnqueue('sla_response_near', vars0, t0, vars0.recipientName || 'Fila automática')
    }
  } catch (err0) {
    $app.logger().error('wa sla_response_near cron failed', 'error', err0.message)
  }

  // SLA Resposta vencido: prazo passado e resposta ainda não dada.
  try {
    var respOverdue = $app.findRecordsByFilter(
      'tickets',
      'sla_response_deadline != "" && sla_response_at = "" && sla_response_deadline < "' +
        nowIso +
        '" && (status != "Resolvido" && status != "Encerrado" && status != "Cancelado")',
      '',
      50,
      0,
    )
    for (var i = 0; i < respOverdue.length; i++) {
      var t1 = respOverdue[i]
      var vars1 = globalThis.waTicketVars(t1)
      globalThis.waEnqueue(
        'sla_response_overdue',
        vars1,
        t1,
        vars1.recipientName || 'Fila automática',
      )
    }
  } catch (err1) {
    $app.logger().error('wa sla_response_overdue cron failed', 'error', err1.message)
  }

  // SLA Solução vencido: prazo passado e chamado ainda não finalizado.
  try {
    var solOverdue = $app.findRecordsByFilter(
      'tickets',
      'sla_solution_deadline != "" && sla_solution_deadline < "' +
        nowIso +
        '" && (status != "Resolvido" && status != "Encerrado" && status != "Cancelado")',
      '',
      50,
      0,
    )
    for (var j = 0; j < solOverdue.length; j++) {
      var t2 = solOverdue[j]
      var vars2 = globalThis.waTicketVars(t2)
      globalThis.waEnqueue(
        'sla_solution_overdue',
        vars2,
        t2,
        vars2.recipientName || 'Fila automática',
      )
    }
  } catch (err2) {
    $app.logger().error('wa sla_solution_overdue cron failed', 'error', err2.message)
  }
})
