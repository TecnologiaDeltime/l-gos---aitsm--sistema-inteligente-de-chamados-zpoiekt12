/// <reference path="../pb_data/types.d.ts" />

// ============================================================================
// 0666 — Histórico Visual do SLA: coleção `ticket_sla_events` (linha do tempo
// na ficha do chamado) + item de permissão 'tickets_sla_historico' (catálogo
// módulo tickets) concedido a Administrador e Qualidade.
//
// Regras: leitura apenas para autenticados (a UI filtra pela permissão do
// catálogo); escrita NULA pela API — os eventos são gravados SOMENTE pelo hook
// observador (A2_sla_events_watcher.js) via $app.save, que ignora API rules.
// ============================================================================

migrate(
  (app) => {
    var col = null
    try {
      col = app.findCollectionByNameOrId('ticket_sla_events')
    } catch (_) {
      col = null
    }
    if (!col) {
      var collection = new Collection({
        system: false,
        type: 'base',
        name: 'ticket_sla_events',
        fields: [
          {
            name: 'ticket',
            type: 'relation',
            required: true,
            maxSelect: 1,
            collectionId: app.findCollectionByNameOrId('tickets').id,
          },
          {
            name: 'event_type',
            type: 'select',
            required: true,
            maxSelect: 1,
            values: [
              'created',
              'response_deadline_changed',
              'solution_deadline_changed',
              'captured',
              'sla_paused',
              'sla_resumed',
              'paused_out_of_hours',
              'resumed_from_out_of_hours',
              'sla_violated',
              'resolved',
            ],
          },
          {
            name: 'sla_type',
            type: 'select',
            required: false,
            maxSelect: 1,
            values: ['response', 'solution'],
          },
          { name: 'old_deadline', type: 'text', required: false },
          { name: 'new_deadline', type: 'text', required: false },
          { name: 'note', type: 'text', required: false },
          { name: 'created', type: 'autodate', onCreate: true },
          { name: 'updated', type: 'autodate', onUpdate: true },
        ],
        indexes: ['CREATE INDEX idx_sla_events_ticket ON ticket_sla_events (ticket, created)'],
        listRule: '@request.auth.id != ""',
        viewRule: '@request.auth.id != ""',
        createRule: null,
        updateRule: null,
        deleteRule: null,
      })
      app.save(collection)
    }

    // ---- Permissão: item 'tickets_sla_historico' p/ Administrador e Qualidade.
    var permCol = app.findCollectionByNameOrId('profile_permissions')
    var profiles = app.findRecordsByFilter(
      'profiles',
      'name = "Administrador" || name = "Qualidade"',
      '',
      0,
      0,
    )
    for (var i = 0; i < profiles.length; i++) {
      var pid = profiles[i].id
      var exists = null
      try {
        exists = app.findFirstRecordByFilter(
          'profile_permissions',
          'profile = "' + pid + '" && module_key = "tickets" && item_key = "tickets_sla_historico"',
        )
      } catch (_) {
        exists = null
      }
      if (exists) {
        if (!exists.getBool('granted')) {
          exists.set('granted', true)
          exists.set('level', 'view')
          app.save(exists)
        }
        continue
      }
      var perm = new Record(permCol)
      perm.set('profile', pid)
      perm.set('module_key', 'tickets')
      perm.set('item_key', 'tickets_sla_historico')
      perm.set('granted', true)
      perm.set('level', 'view')
      app.save(perm)
    }
  },
  (app) => {
    try {
      var col = app.findCollectionByNameOrId('ticket_sla_events')
      app.delete(col)
    } catch (_) {}
    // O item de permissão é removido do catálogo junto com o código; os registros
    // de profile_permissions ficam (inofensivos) — remoção em massa aqui poderia
    // apagar concessões recriadas pelo admin.
  },
)
