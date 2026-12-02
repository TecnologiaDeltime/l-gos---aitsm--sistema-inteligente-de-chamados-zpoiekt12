/// <reference path="../pb_data/types.d.ts" />

// ============================================================================
// 0569 — LOG DE AUDITORIA GLOBAL (audit_logs + audit_settings + permissão)
// ----------------------------------------------------------------------------
// - A coleção audit_logs JÁ EXISTE (criada em migrações anteriores com user,
//   action, entity_type, entity_id, description, old_values, new_values,
//   ip_address, user_agent). Esta migração a ESTENDE para auditoria completa:
//     * user deixa de ser obrigatório (automações/agente não têm usuário);
//     * novos campos: origin (operador/automacao/agente/sistema), action_type,
//       entity_collection, entity_label, actor_name, actor_role;
//     * índices para os filtros da tela (data, origem, tipo, coleção, entidade).
// - Cria a coleção audit_settings (ligar/desligar, o que registrar e retenção)
//   com seed "global": auditoria LIGADA, todas as origens ativas, 90 dias.
// - Semeia a permissão settings_audit_log (módulo settings) nos perfis:
//   admin/gestor = configure (concedido); demais perfis = item visível,
//   não concedido (a gestão libera pela matriz de permissões).
// - Idempotente: todas as etapas verificam o estado atual antes de agir.
// ============================================================================

migrate(
  (app) => {
    // ---------- 1. Estender audit_logs ----------
    let auditCol = null
    try {
      auditCol = app.findCollectionByNameOrId('audit_logs')
    } catch (_) {
      auditCol = null
    }
    if (auditCol) {
      const hasField = (n) => {
        try {
          return !!auditCol.fields.getByName(n)
        } catch (_) {
          return false
        }
      }

      // user deixa de ser obrigatório (ação de automação/agente não tem auth)
      try {
        const userField = auditCol.fields.getByName('user')
        if (userField) userField.required = false
      } catch (_) {}

      if (!hasField('origin')) {
        auditCol.fields.add(
          new SelectField({
            name: 'origin',
            values: ['operador', 'automacao', 'agente', 'sistema'],
            maxSelect: 1,
          }),
        )
      }
      if (!hasField('action_type')) {
        auditCol.fields.add(new TextField({ name: 'action_type' }))
      }
      if (!hasField('entity_collection')) {
        auditCol.fields.add(new TextField({ name: 'entity_collection' }))
      }
      if (!hasField('entity_label')) {
        auditCol.fields.add(new TextField({ name: 'entity_label' }))
      }
      if (!hasField('actor_name')) {
        auditCol.fields.add(new TextField({ name: 'actor_name' }))
      }
      if (!hasField('actor_role')) {
        auditCol.fields.add(new TextField({ name: 'actor_role' }))
      }
      app.save(auditCol)

      // Índices para os filtros da tela (idempotentes via IF NOT EXISTS)
      const idxStatements = [
        'CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs (created)',
        'CREATE INDEX IF NOT EXISTS idx_audit_logs_origin ON audit_logs (origin)',
        'CREATE INDEX IF NOT EXISTS idx_audit_logs_action_type ON audit_logs (action_type)',
        'CREATE INDEX IF NOT EXISTS idx_audit_logs_entity_collection ON audit_logs (entity_collection)',
        'CREATE INDEX IF NOT EXISTS idx_audit_logs_entity_id ON audit_logs (entity_id)',
      ]
      for (let i = 0; i < idxStatements.length; i++) {
        try {
          app.db().newQuery(idxStatements[i]).execute()
        } catch (_) {}
      }
    }

    // ---------- 2. Coleção audit_settings ----------
    let settingsCol = null
    try {
      settingsCol = app.findCollectionByNameOrId('audit_settings')
    } catch (_) {
      settingsCol = null
    }
    if (!settingsCol) {
      settingsCol = new Collection({
        name: 'audit_settings',
        type: 'base',
        listRule: '@request.auth.role = "admin"',
        viewRule: '@request.auth.role = "admin"',
        createRule: '@request.auth.role = "admin"',
        updateRule: '@request.auth.role = "admin"',
        deleteRule: '@request.auth.role = "admin"',
        fields: [
          { name: 'key', type: 'text', required: true },
          { name: 'enabled', type: 'bool' },
          { name: 'log_operador', type: 'bool' },
          { name: 'log_automacao', type: 'bool' },
          { name: 'log_agente', type: 'bool' },
          { name: 'log_sistema', type: 'bool' },
          { name: 'tracked_collections', type: 'json' },
          { name: 'retention_days', type: 'number', min: 7, max: 3650 },
          { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
          { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
        ],
        indexes: ['CREATE UNIQUE INDEX idx_audit_settings_key ON audit_settings (key)'],
      })
      app.save(settingsCol)
    }

    // Seed "global" — nasce LIGADO com todas as origens e coleções ativas
    let seed = null
    try {
      seed = app.findFirstRecordByFilter('audit_settings', 'key = "global"')
    } catch (_) {
      seed = null
    }
    if (!seed) {
      const tracked = [
        'tickets',
        'clients',
        'companies',
        'contracts',
        'users',
        'profiles',
        'knowledge_articles',
        'equipments',
        'inventory_devices',
        'tkt_categories',
        'queues',
        'change_committees',
        'vault_credentials',
      ].map((c) => ({ collection: c, enabled: true }))
      const rec = new Record(settingsCol)
      rec.set('key', 'global')
      rec.set('enabled', true)
      rec.set('log_operador', true)
      rec.set('log_automacao', true)
      rec.set('log_agente', true)
      rec.set('log_sistema', true)
      rec.set('tracked_collections', JSON.stringify(tracked))
      rec.set('retention_days', 90)
      app.save(rec)
    }

    // ---------- 3. Permissão settings_audit_log (módulo settings) ----------
    if (app.hasTable('profile_permissions') && app.hasTable('profiles')) {
      let profiles = []
      try {
        profiles = app.findRecordsByFilter('profiles', 'id != ""', '', 0, 0)
      } catch (_) {
        profiles = []
      }
      const permCol = app.findCollectionByNameOrId('profile_permissions')
      const moduleKey = 'settings'
      const itemKey = 'settings_audit_log'

      for (let i = 0; i < profiles.length; i++) {
        const prof = profiles[i]
        const profName = (prof.getString('name') || '').toLowerCase()
        const isAdminProfile = profName.includes('admin') || profName.includes('gestor')

        let existing = []
        try {
          existing = app.findRecordsByFilter(
            'profile_permissions',
            'profile = "' +
              prof.id +
              '" && module_key = "' +
              moduleKey +
              '" && item_key = "' +
              itemKey +
              '"',
            '',
            1,
            0,
          )
        } catch (_) {
          existing = []
        }
        if (existing.length > 0) continue // já semeado

        const rec = new Record(permCol)
        rec.set('profile', prof.id)
        rec.set('module_key', moduleKey)
        rec.set('item_key', itemKey)
        rec.set('granted', isAdminProfile)
        rec.set('level', isAdminProfile ? 'configure' : 'view')
        app.save(rec)
      }
    }
  },
  (app) => {
    // Down: remove a permissão semeada e a coleção de configurações.
    try {
      app
        .db()
        .newQuery(
          'DELETE FROM profile_permissions WHERE module_key = "settings" AND item_key = "settings_audit_log"',
        )
        .execute()
    } catch (_) {}
    try {
      const col = app.findCollectionByNameOrId('audit_settings')
      if (col) app.delete(col)
    } catch (_) {}
  },
)
