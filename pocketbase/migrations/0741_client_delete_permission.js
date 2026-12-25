/// <reference path="../pb_data/types.d.ts" />

// ============================================================================
// 0741 — Excluir Clientes: permissão granular 'clients_delete'.
//
// Concede o item do catálogo (módulo 'clients', item 'clients_delete') aos
// perfis Administrador e Administrador Padrão (o frontend registra o item no
// catálogo via src/lib/permissions-registry.ts). A barreira server-side fica
// no hook clients_delete_cascade (DELETE /backend/v1/clients/{id}/delete-cascade).
// Idempotente.
// ============================================================================

migrate(
  (app) => {
    if (!app.hasTable('profile_permissions') || !app.hasTable('profiles')) return

    var permCol = app.findCollectionByNameOrId('profile_permissions')
    var profiles = app.findRecordsByFilter('profiles', 'id != ""', '', 0, 0)

    for (var p = 0; p < profiles.length; p++) {
      var profileId = profiles[p].id
      var profName = (profiles[p].getString('name') || '').toLowerCase()

      // Padrão 0670: ligado apenas nos perfis Administrador e Administrador Padrão.
      var allowed = profName.indexOf('admin') !== -1

      var existing = app.findRecordsByFilter(
        'profile_permissions',
        'profile = "' + profileId + '" && module_key = "clients" && item_key = "clients_delete"',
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
      rec.set('module_key', 'clients')
      rec.set('item_key', 'clients_delete')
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
          'DELETE FROM profile_permissions WHERE module_key = "clients" AND item_key = "clients_delete"',
        )
        .execute()
    }
  },
)
