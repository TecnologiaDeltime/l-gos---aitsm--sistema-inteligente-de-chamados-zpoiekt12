/// <reference path="../pb_data/types.d.ts" />
// 0570 — Log de Auditoria: trava a regra `create` de audit_logs
// (hooks escrevem via API interna, que não passa por API rules — a regra aberta
// permitia qualquer usuário autenticado forjar entradas de auditoria pelo SDK)
// e adiciona índices de filtro usados pela aba do Log de Auditoria.
migrate(
  (app) => {
    const collection = app.findCollectionByNameOrId('audit_logs')
    collection.createRule = null
    collection.updateRule = null
    collection.deleteRule = null
    collection.indexes = collection.indexes.concat([
      'CREATE INDEX IF NOT EXISTS idx_audit_logs_origin ON audit_logs (origin)',
      'CREATE INDEX IF NOT EXISTS idx_audit_logs_action_type ON audit_logs (action_type)',
      'CREATE INDEX IF NOT EXISTS idx_audit_logs_entity_collection ON audit_logs (entity_collection)',
      'CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs (created)',
      'CREATE INDEX IF NOT EXISTS idx_audit_logs_actor_name ON audit_logs (actor_name)',
    ])
    app.save(collection)
  },
  (app) => {
    const collection = app.findCollectionByNameOrId('audit_logs')
    collection.createRule = '@request.auth.id != ""'
    app.save(collection)
  },
)
