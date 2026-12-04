/// <reference path="../pb_data/types.d.ts" />

// ============================================================================
// 0585 — Coleção auxiliar `sla_due_notified` (idempotência do alerta
// "SLA prestes a vencer") + índice de unicidade ticket+sla_type+deadline_key.
// ============================================================================

migrate(
  (app) => {
    var col = null
    try {
      col = app.findCollectionByNameOrId('sla_due_notified')
    } catch (_) {
      col = null
    }
    if (col) return

    var collection = new Collection({
      system: false,
      type: 'base',
      name: 'sla_due_notified',
      fields: [
        {
          name: 'ticket',
          type: 'relation',
          required: true,
          maxSelect: 1,
          collectionId: app.findCollectionByNameOrId('tickets').id,
        },
        {
          name: 'sla_type',
          type: 'select',
          required: true,
          maxSelect: 1,
          values: ['response', 'solution'],
        },
        { name: 'deadline_key', type: 'text', required: true },
      ],
      indexes: [
        'CREATE UNIQUE INDEX idx_sla_due_unique ON sla_due_notified (ticket, sla_type, deadline_key)',
      ],
      listRule: '@request.auth.id != ""',
      viewRule: '@request.auth.id != ""',
      createRule: null,
      updateRule: null,
      deleteRule: null,
    })
    app.save(collection)
  },
  (app) => {
    try {
      var col = app.findCollectionByNameOrId('sla_due_notified')
      app.delete(col)
    } catch (_) {}
  },
)
