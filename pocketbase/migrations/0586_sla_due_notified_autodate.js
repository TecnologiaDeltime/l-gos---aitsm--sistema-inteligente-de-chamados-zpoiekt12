/// <reference path="../pb_data/types.d.ts" />

// ============================================================================
// 0586 — Correção da coleção `sla_due_notified` (criada pela 0585 sem os
// campos autodate `created`/`updated`, obrigatórios em coleções base).
// Idempotente: adiciona os campos apenas se ainda não existirem.
// ============================================================================

migrate(
  (app) => {
    var col = null
    try {
      col = app.findCollectionByNameOrId('sla_due_notified')
    } catch (_) {
      col = null
    }
    if (!col) return

    var changed = false
    var hasCreated = false
    var hasUpdated = false
    for (var i = 0; i < col.fields.length; i++) {
      var f = col.fields[i]
      if (f.name === 'created') hasCreated = true
      if (f.name === 'updated') hasUpdated = true
    }
    if (!hasCreated) {
      col.fields.add(
        new Field({
          name: 'created',
          type: 'autodate',
          onCreate: true,
          onUpdate: false,
        }),
      )
      changed = true
    }
    if (!hasUpdated) {
      col.fields.add(
        new Field({
          name: 'updated',
          type: 'autodate',
          onCreate: true,
          onUpdate: true,
        }),
      )
      changed = true
    }
    if (changed) {
      app.save(col)
    }
  },
  (app) => {
    // Down: remove os campos autodate adicionados (best-effort)
    try {
      var col = app.findCollectionByNameOrId('sla_due_notified')
      var toRemove = []
      for (var i = 0; i < col.fields.length; i++) {
        var f = col.fields[i]
        if (f.name === 'created' || f.name === 'updated') toRemove.push(f)
      }
      for (var j = 0; j < toRemove.length; j++) {
        col.fields.removeByName(toRemove[j].name)
      }
      app.save(col)
    } catch (_) {}
  },
)
