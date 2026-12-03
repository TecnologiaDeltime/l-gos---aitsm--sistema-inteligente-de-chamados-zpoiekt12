/// <reference path="../pb_data/types.d.ts" />

// ============================================================================
// 0571 — COLEÇÃO DE BACKUP PRÉ-LIMPEZA DE CHAMADOS (production_reset_backups)
// ----------------------------------------------------------------------------
// Cria a coleção que armazena o snapshot JSON de todas as coleções vinculadas
// a chamados, ANTES da exclusão feita pela rota /backend/v1/admin/tickets-reset
// (hook A0_production_reset.js). Um registro por bloco (máx. 100 registros de
// origem por bloco) para não estourar o tamanho do campo json.
//
// Escrita só pela API interna (createRule = null) — a rota do hook grava via
// $app.save. Leitura/listagem/exclusão exclusivas de admin, para consultar ou
// baixar o backup depois.
// Idempotente: só cria se a coleção ainda não existir.
// ============================================================================

migrate(
  (app) => {
    let col = null
    try {
      col = app.findCollectionByNameOrId('production_reset_backups')
    } catch (_) {
      col = null
    }
    if (col) return // já aplicada

    col = new Collection({
      name: 'production_reset_backups',
      type: 'base',
      // escrita apenas via API interna (hooks); leitura/gestão só admin
      listRule: '@request.auth.role = "admin"',
      viewRule: '@request.auth.role = "admin"',
      createRule: null,
      updateRule: null,
      deleteRule: '@request.auth.role = "admin"',
      fields: [
        { name: 'batch_id', type: 'text', required: true },
        { name: 'collection', type: 'text', required: true },
        { name: 'chunk_index', type: 'number' },
        { name: 'chunk_total', type: 'number' },
        { name: 'record_count', type: 'number' },
        { name: 'payload', type: 'json', maxSize: 20000000 },
        { name: 'created_by', type: 'text' },
        { name: 'created_by_name', type: 'text' },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: [
        'CREATE INDEX idx_prb_batch ON production_reset_backups (batch_id)',
        'CREATE INDEX idx_prb_collection ON production_reset_backups (collection)',
        'CREATE UNIQUE INDEX idx_prb_batch_chunk ON production_reset_backups (batch_id, collection, chunk_index)',
      ],
    })
    app.save(col)
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('production_reset_backups')
      if (col) app.delete(col)
    } catch (_) {}
  },
)
