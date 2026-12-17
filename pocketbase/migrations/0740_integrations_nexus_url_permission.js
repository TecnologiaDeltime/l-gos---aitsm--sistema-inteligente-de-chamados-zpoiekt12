/// <reference path="../pb_data/types.d.ts" />

// ============================================================================
// 0740 — Integrações: permissão 'integrations_nexus_config' semeada nos perfis.
//
// Permite editar a URL do Sistema Nexus direto na tela /integracoes (campo
// integrations_nexus_url do registro key="global" em system_settings).
// Regra permanente do projeto: recurso novo precisa de item no catálogo de
// permissões (src/lib/permissions-registry.ts, módulo 'integracoes').
// Concedida a: Administrador, Admin Padrão ('admin'), Gestão & Supervisão e
// perfis de sistema — padrão da migração 0738. Outros perfis recebem a linha
// na matriz com granted=false (só leitura na tela).
// JSVM: parâmetro `app` (NÃO usar $app aqui).
// ============================================================================

migrate(
  (app) => {
    if (!app.hasTable('profile_permissions') || !app.hasTable('profiles')) return

    var permCol = app.findCollectionByNameOrId('profile_permissions')
    var itemKey = 'integrations_nexus_config'
    var profiles = app.findRecordsByFilter('profiles', 'id != ""', '', 0, 0)

    for (var i = 0; i < profiles.length; i++) {
      var prof = profiles[i]
      var profileId = prof.id
      var profName = (prof.getString('name') || '').toLowerCase()
      var isSystem = !!prof.getBool('is_system')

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
          'DELETE FROM profile_permissions WHERE module_key = "integracoes" AND item_key = "integrations_nexus_config"',
        )
        .execute()
    }
  },
)
