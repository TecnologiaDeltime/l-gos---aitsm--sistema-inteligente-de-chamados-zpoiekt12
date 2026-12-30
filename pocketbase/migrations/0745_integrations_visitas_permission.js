/// <reference path="../pb_data/types.d.ts" />

// ============================================================================
// 0745 — Integrações: permissão 'integrations_visitas_config' semeada nos perfis.
//
// Permite editar a URL da integração "Gestão Visitas Técnicas N2" na tela
// /integracoes (campo integrations_visitas_url do registro key="global" em
// system_settings). Espelha 1:1 a migração 0740 (integrations_nexus_config).
// A permissão de VISUALIZAR a integração é a 'integrations_view' existente
// (0738) — o item do menu é gated por ela, mesma regra do item Nexus.
// Concedida a: Administrador, Admin Padrão ('admin'), Gestão & Supervisão e
// perfis de sistema — padrão da migração 0738. Outros perfis recebem a linha
// na matriz com granted=false (só leitura na tela).
// JSVM: parâmetro `app` (NÃO usar $app aqui).
// ============================================================================

migrate(
  (app) => {
    if (!app.hasTable('profile_permissions') || !app.hasTable('profiles')) return

    var permCol = app.findCollectionByNameOrId('profile_permissions')
    var itemKey = 'integrations_visitas_config'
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
          'DELETE FROM profile_permissions WHERE module_key = "integracoes" AND item_key = "integrations_visitas_config"',
        )
        .execute()
    }
  },
)
