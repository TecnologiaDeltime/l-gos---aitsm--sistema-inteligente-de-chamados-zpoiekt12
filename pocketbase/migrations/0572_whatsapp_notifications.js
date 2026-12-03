/// <reference path="../pb_data/types.d.ts" />

// ============================================================================
// 0572 — NOTIFICAÇÕES POR WHATSAPP (config de eventos + fila de saída)
// ----------------------------------------------------------------------------
// whatsapp_channel_config: 1 registro global (scope="global") com o toggle do
//   canal. O canal nasce "disconnected" — a conexão real do WhatsApp é feita
//   pelo administrador da organização via Conectores; enquanto isso NADA é
//   enviado de verdade.
// whatsapp_event_configs: 1 registro por evento notificável (enabled + template
//   editável com variáveis {{ticket}}, {{cliente}}, {{status}}, {{prioridade}},
//   {{prazo}}, {{operador}}, {{titulo}}).
// whatsapp_queue: fila de saída. Cada evento dispara um registro aqui com
//   status "pendente" (sem conexão). Escrita somente pela API interna
//   (createRule null, via hook A0_whatsapp_notify); leitura/gestão admin.
// Regra permanente: permissão nova no catálogo (settings_whatsapp_notifications)
//   é semeada pela migração 0571+ (permissions-registry.ts no frontend).
// Idempotente: só cria coleções/registros que ainda não existem.
// ============================================================================

migrate(
  (app) => {
    // ---------- whatsapp_channel_config ----------
    var cc = null
    try {
      cc = app.findCollectionByNameOrId('whatsapp_channel_config')
    } catch (_) {
      cc = null
    }
    if (!cc) {
      cc = new Collection({
        name: 'whatsapp_channel_config',
        type: 'base',
        listRule:
          '@request.auth.id != "" && (@request.auth.role = "admin" || @request.auth.profile_id.is_system = true)',
        viewRule:
          '@request.auth.id != "" && (@request.auth.role = "admin" || @request.auth.profile_id.is_system = true)',
        createRule: null,
        updateRule: null,
        deleteRule: null,
        fields: [
          { name: 'scope', type: 'text', required: true, max: 20 },
          { name: 'enabled', type: 'bool' },
          { name: 'connection_status', type: 'text', max: 50 },
          { name: 'connection_detail', type: 'text', max: 300 },
          { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
          { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
        ],
        indexes: ['CREATE UNIQUE INDEX idx_wa_chan_cfg_scope ON whatsapp_channel_config (scope)'],
      })
      app.save(cc)
    }

    // ---------- whatsapp_event_configs ----------
    var ec = null
    try {
      ec = app.findCollectionByNameOrId('whatsapp_event_configs')
    } catch (_) {
      ec = null
    }
    if (!ec) {
      ec = new Collection({
        name: 'whatsapp_event_configs',
        type: 'base',
        listRule:
          '@request.auth.id != "" && (@request.auth.role = "admin" || @request.auth.profile_id.is_system = true)',
        viewRule:
          '@request.auth.id != "" && (@request.auth.role = "admin" || @request.auth.profile_id.is_system = true)',
        createRule: null,
        updateRule: null,
        deleteRule: null,
        fields: [
          { name: 'event_key', type: 'text', required: true, max: 60 },
          { name: 'label', type: 'text', required: true, max: 120 },
          { name: 'description', type: 'text', max: 300 },
          { name: 'enabled', type: 'bool' },
          { name: 'template', type: 'text', max: 4000 },
          { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
          { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
        ],
        indexes: ['CREATE UNIQUE INDEX idx_wa_ev_cfg_key ON whatsapp_event_configs (event_key)'],
      })
      app.save(ec)
    }

    // ---------- whatsapp_queue ----------
    var q = null
    try {
      q = app.findCollectionByNameOrId('whatsapp_queue')
    } catch (_) {
      q = null
    }
    if (!q) {
      q = new Collection({
        name: 'whatsapp_queue',
        type: 'base',
        listRule:
          '@request.auth.id != "" && (@request.auth.role = "admin" || @request.auth.profile_id.is_system = true)',
        viewRule:
          '@request.auth.id != "" && (@request.auth.role = "admin" || @request.auth.profile_id.is_system = true)',
        createRule: null,
        updateRule: null,
        deleteRule: null,
        fields: [
          { name: 'event_key', type: 'text', required: true, max: 60 },
          { name: 'ticket_id', type: 'text', max: 40 },
          { name: 'ticket_number', type: 'text', max: 60 },
          { name: 'recipient', type: 'text', max: 60 },
          { name: 'recipient_name', type: 'text', max: 200 },
          { name: 'message', type: 'text', max: 4000 },
          {
            name: 'status',
            type: 'select',
            required: true,
            maxSelect: 1,
            values: ['pendente', 'enviada', 'simulada', 'falha'],
          },
          { name: 'status_detail', type: 'text', max: 300 },
          { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
          { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
        ],
        indexes: [
          'CREATE INDEX idx_wa_queue_event ON whatsapp_queue (event_key)',
          'CREATE INDEX idx_wa_queue_ticket ON whatsapp_queue (ticket_id)',
          'CREATE INDEX idx_wa_queue_status ON whatsapp_queue (status)',
          'CREATE INDEX idx_wa_queue_created ON whatsapp_queue (created)',
        ],
      })
      app.save(q)
    }

    // ---------- Seed: canal global (desconectado) ----------
    var chanExists = null
    try {
      chanExists = app.findFirstRecordByFilter('whatsapp_channel_config', 'scope = "global"')
    } catch (_) {
      chanExists = null
    }
    if (!chanExists) {
      var ccCol = app.findCollectionByNameOrId('whatsapp_channel_config')
      var chanSeed = new Record(ccCol)
      chanSeed.set('scope', 'global')
      chanSeed.set('enabled', false)
      chanSeed.set('connection_status', 'disconnected')
      chanSeed.set(
        'connection_detail',
        'Desconectado — aguardando conexão pelo administrador da organização (Conectores)',
      )
      app.save(chanSeed)
    }

    // ---------- Seed: eventos padrão (habilitados por padrão) ----------
    var defaults = [
      {
        key: 'ticket_created',
        label: 'Chamado criado',
        description: 'Notifica quando um novo chamado é aberto no sistema',
        template:
          '🔔 Novo chamado {{ticket}} registrado.\nCliente: {{cliente}}\nTítulo: {{titulo}}\nPrioridade: {{prioridade}}\nStatus: {{status}}',
      },
      {
        key: 'ticket_captured',
        label: 'Chamado capturado',
        description: 'Notifica quando um operador captura o chamado para atendimento',
        template:
          '👤 Chamado {{ticket}} capturado por {{operador}}.\nCliente: {{cliente}}\nStatus: {{status}}',
      },
      {
        key: 'sla_response_near',
        label: 'SLA Resposta próximo do vencimento',
        description: 'Avisa quando o prazo de resposta está próximo de vencer',
        template:
          '⏰ Atenção: SLA Resposta do chamado {{ticket}} vence em breve ({{prazo}}).\nCliente: {{cliente}}\nPrioridade: {{prioridade}}\nOperador: {{operador}}',
      },
      {
        key: 'sla_response_overdue',
        label: 'SLA Resposta vencido',
        description: 'Avisa quando o prazo de resposta foi violado',
        template:
          '🚨 SLA Resposta do chamado {{ticket}} VENCIDO (prazo: {{prazo}}).\nCliente: {{cliente}}\nPrioridade: {{prioridade}}',
      },
      {
        key: 'sla_solution_overdue',
        label: 'SLA Solução vencido',
        description: 'Avisa quando o prazo de solução foi violado',
        template:
          '🚨 SLA Solução do chamado {{ticket}} VENCIDO (prazo: {{prazo}}).\nCliente: {{cliente}}\nStatus: {{status}}\nPrioridade: {{prioridade}}',
      },
      {
        key: 'ticket_paused',
        label: 'Chamado pausado',
        description: 'Notifica quando o SLA do chamado é pausado',
        template:
          '⏸️ Chamado {{ticket}} com SLA pausado.\nCliente: {{cliente}}\nStatus: {{status}}\nOperador: {{operador}}',
      },
      {
        key: 'ticket_resumed',
        label: 'Chamado retomado',
        description: 'Notifica quando o SLA do chamado é retomado',
        template:
          '▶️ Chamado {{ticket}} retomado (SLA em contagem).\nCliente: {{cliente}}\nStatus: {{status}}\nOperador: {{operador}}',
      },
      {
        key: 'approval_requested',
        label: 'Aprovação solicitada',
        description: 'Notifica quando o chamado entra em fluxo de aprovação',
        template:
          '✅ Aprovação solicitada para o chamado {{ticket}}.\nCliente: {{cliente}}\nTítulo: {{titulo}}\nStatus: {{status}}\nOperador: {{operador}}',
      },
    ]
    for (var i = 0; i < defaults.length; i++) {
      var evKey = defaults[i].key
      var evExists = null
      try {
        evExists = app.findFirstRecordByFilter(
          'whatsapp_event_configs',
          'event_key = "' + evKey + '"',
        )
      } catch (_) {
        evExists = null
      }
      if (!evExists) {
        var ecCol = app.findCollectionByNameOrId('whatsapp_event_configs')
        var ev = new Record(ecCol)
        ev.set('event_key', evKey)
        ev.set('label', defaults[i].label)
        ev.set('description', defaults[i].description)
        ev.set('enabled', true)
        ev.set('template', defaults[i].template)
        app.save(ev)
      }
    }
  },
  (app) => {
    try {
      var q = app.findCollectionByNameOrId('whatsapp_queue')
      if (q) app.delete(q)
    } catch (_) {}
    try {
      var ec = app.findCollectionByNameOrId('whatsapp_event_configs')
      if (ec) app.delete(ec)
    } catch (_) {}
    try {
      var cc = app.findCollectionByNameOrId('whatsapp_channel_config')
      if (cc) app.delete(cc)
    } catch (_) {}
  },
)
