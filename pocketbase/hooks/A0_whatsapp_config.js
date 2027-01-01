// ============================================================================
// A0_whatsapp_config — rota admin para a configuração do canal WhatsApp
// ----------------------------------------------------------------------------
// Rota:  POST /backend/v1/admin/whatsapp-config
// Papel: somente admin (403 para os demais). Chamada pelo frontend em
//        src/services/whatsapp-notifications.ts (aba WhatsApp em Configurações).
// Corpo aceito (JSON):
//   { "channel_enabled": true }
//   { "event_key": "ticket_created", "enabled": true }
//   { "event_key": "ticket_created", "enabled": true, "template": "..." }
//   { "action": "enqueue_test", "event_key": "...", "message": "...", ... }
//
// As coleções whatsapp_channel_config e whatsapp_event_configs são API-only
// (create/update/deleteRule = null na migração 0572): TODA escrita passa por
// aqui. Nenhuma API externa de WhatsApp é chamada — o canal nasce e permanece
// "disconnected" até o administrador da organização conectá-lo via Conectores.
//
// Regras do JSVM deste projeto: lógica 100% inline no callback; Record usa
// `.id`; slugs sem dígitos, prefixo A0_.
// ============================================================================

routerAdd(
  'POST',
  '/backend/v1/admin/whatsapp-config',
  function (e) {
    // ---------- 1. somente admin ----------
    var auth = e.auth
    if (!auth) return e.json(401, { error: 'Autenticação obrigatória' })
    var role = ''
    try {
      role = auth.getString('role') || ''
    } catch (_) {
      role = ''
    }
    if (role !== 'admin') {
      return e.json(403, { error: 'Acesso restrito a administradores' })
    }

    // ---------- 2. leitura do corpo (requestInfo + fallback bindBody) ----------
    var body = {}
    try {
      body = e.requestInfo().body
    } catch (_) {
      body = {}
    }
    if (!body || (body.channel_enabled === undefined && !body.event_key)) {
      try {
        var bound = {}
        e.bindBody(bound)
        body = bound
      } catch (_) {}
    }

    var hasChannel = body && body.channel_enabled !== undefined
    var hasEvent = body && body.event_key
    var isTest = body && body.action === 'enqueue_test'

    // Chaves de evento conhecidas (catálogo da migração 0572 + hook A0_whatsapp_notify)
    var KNOWN = [
      'ticket_created',
      'ticket_captured',
      'sla_response_near',
      'sla_response_overdue',
      'sla_solution_overdue',
      'ticket_paused',
      'ticket_resumed',
      'approval_requested',
      'period_closing_not_executed',
    ]

    if (!hasChannel && !hasEvent && !isTest) {
      return e.json(400, {
        error:
          'Corpo inválido. Envie { "channel_enabled": true } ou { "event_key": "...", "enabled": true, "template": "..." }.',
      })
    }

    // ---------- 3. canal global ----------
    if (hasChannel) {
      var chanEnabled = body.channel_enabled === true
      var chan = null
      try {
        chan = $app.findFirstRecordByFilter('whatsapp_channel_config', 'scope = "global"')
      } catch (_) {
        chan = null
      }
      if (!chan) {
        // Seed ausente: cria o registro global (estado desconectado).
        var chanCol = $app.findCollectionByNameOrId('whatsapp_channel_config')
        chan = new Record(chanCol)
        chan.set('scope', 'global')
        chan.set('connection_status', 'disconnected')
        chan.set(
          'connection_detail',
          'Desconectado — aguardando conexão pelo administrador da organização (Conectores)',
        )
      }
      chan.set('enabled', chanEnabled)
      // A conexão real não existe aqui: sempre disconnected enquanto o canal
      // é gerenciado por esta tela.
      if (!chan.getString('connection_status')) {
        chan.set('connection_status', 'disconnected')
      }
      $app.save(chan)
      return e.json(200, {
        success: true,
        channel: {
          id: chan.id,
          enabled: chan.getBoolean('enabled'),
          connection_status: chan.getString('connection_status'),
        },
      })
    }

    // ---------- 4. teste manual: grava direto na fila (status pendente) ----------
    if (isTest) {
      var testKey = String(body.event_key || '')
      var testKnown = false
      for (var t = 0; t < KNOWN.length; t++) {
        if (KNOWN[t] === testKey) {
          testKnown = true
          break
        }
      }
      if (!testKnown) {
        return e.json(400, { error: 'Evento desconhecido: ' + testKey })
      }
      var testMsg = String(body.message || '')
      if (!testMsg) {
        return e.json(400, { error: 'Mensagem vazia para a notificação de teste' })
      }
      var qCol = $app.findCollectionByNameOrId('whatsapp_queue')
      var qRec = new Record(qCol)
      qRec.set('event_key', testKey)
      qRec.set('ticket_number', String(body.ticket_number || ''))
      qRec.set('recipient', String(body.recipient || '—'))
      qRec.set('recipient_name', String(body.recipient_name || 'Teste manual'))
      qRec.set('message', testMsg)
      qRec.set('status', 'pendente')
      qRec.set(
        'status_detail',
        body.simulate === false
          ? 'Teste manual'
          : 'Teste manual — simulação (nada é enviado de verdade)',
      )
      $app.save(qRec)
      return e.json(200, {
        success: true,
        item: {
          id: qRec.id,
          event_key: qRec.getString('event_key'),
          ticket_number: qRec.getString('ticket_number'),
          recipient: qRec.getString('recipient'),
          recipient_name: qRec.getString('recipient_name'),
          message: qRec.getString('message'),
          status: qRec.getString('status'),
          status_detail: qRec.getString('status_detail'),
          created: qRec.getString('created'),
        },
      })
    }

    // ---------- 5. evento (enabled + template) ----------
    var eventKey = String(body.event_key || '')
    var known = false
    for (var i = 0; i < KNOWN.length; i++) {
      if (KNOWN[i] === eventKey) {
        known = true
        break
      }
    }
    if (!known) {
      return e.json(400, { error: 'Evento desconhecido: ' + eventKey })
    }

    var ev = null
    try {
      ev = $app.findFirstRecordByFilter('whatsapp_event_configs', 'event_key = "' + eventKey + '"')
    } catch (_) {
      ev = null
    }
    if (!ev) {
      // Registro do evento ausente (seed falhou): cria com valores padrão.
      var evCol = $app.findCollectionByNameOrId('whatsapp_event_configs')
      ev = new Record(evCol)
      ev.set('event_key', eventKey)
      ev.set('label', eventKey)
      ev.set('description', 'Configuração do evento ' + eventKey)
      ev.set('enabled', false)
      ev.set('template', '')
    }
    if (body.enabled !== undefined) {
      ev.set('enabled', body.enabled === true)
    }
    if (body.template !== undefined) {
      var tpl = String(body.template || '')
      if (tpl.length > 4000) {
        return e.json(400, { error: 'Template excede o limite de 4000 caracteres' })
      }
      ev.set('template', tpl)
    }
    $app.save(ev)
    return e.json(200, {
      success: true,
      event: {
        id: ev.id,
        event_key: ev.getString('event_key'),
        enabled: ev.getBoolean('enabled'),
        template: ev.getString('template'),
      },
    })
  },
  $apis.requireAuth(),
)
