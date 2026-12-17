/// <reference path="../pb_data/types.d.ts" />

// ============================================================================
// 0738 — Integrações: permissão 'integrations_view' semeada nos perfis.
//
// Regra permanente do projeto: recurso novo precisa de item no catálogo de
// permissões (src/lib/permissions-registry.ts, módulo 'integracoes').
// Todos os perfis recebem a linha na matriz (idempotente: atualiza 'granted'
// quando já existe); recebem granted=true: Administrador, Admin Padrão e
// Gestão & Supervisão — padrão da migração 0737 (0737_ai_text_review_permission).
// JSVM: parâmetro `app` (NÃO usar $app aqui).
// ============================================================================

migrate(
  (app) => {
    if (!app.hasTable('profile_permissions') || !app.hasTable('profiles')) return

    var permCol = app.findCollectionByNameOrId('profile_permissions')
    var itemKey = 'integrations_view'
    var profiles = app.findRecordsByFilter('profiles', 'id != ""', '', 0, 0)

    for (var i = 0; i < profiles.length; i++) {
      var prof = profiles[i]
      var profileId = prof.id
      var profName = (prof.getString('name') || '').toLowerCase()
      var isSystem = !!prof.getBool('is_system')

      // Concessão: Administrador, Admin Padrão (ambos casam com 'admin'),
      // Gestão & Supervisão ('gestão & supervisão' casa com 'gestão') e
      // perfis de sistema.
      var allowed =
        profName.indexOf('admin') !== -1 ||
        profName.indexOf('gestão') !== -1 ||
        profName.indexOf('gestao') !== -1 ||
        profName.indexOf('gestor') !== -1 ||
        isSystem

      var existing = app.findRecordsByFilter(
        'profile_permissions',
        'profile = "' +
          profileId +
          '" && module_key = "integracoes" && item_key = "' +
          itemKey +
          '"',
        '',
        1,
        0,
      )
      if (existing.length > 0) {
        var ex = existing[0]
        if (ex.getBool('granted') !== allowed) {
          ex.set('granted', allowed)
          ex.set('level', allowed ? 'edit' : 'view')
          app.save(ex)
        }
        continue
      }

      var rec = new Record(permCol)
      rec.set('profile', profileId)
      rec.set('module_key', 'integracoes')
      rec.set('item_key', itemKey)
      rec.set('granted', allowed)
      rec.set('level', allowed ? 'edit' : 'view')
      app.save(rec)
    }
  },
  (app) => {
    if (app.hasTable('profile_permissions')) {
      app
        .db()
        .newQuery(
          'DELETE FROM profile_permissions WHERE module_key = "integracoes" AND item_key = "integrations_view"',
        )
        .execute()
    }
  },
)
