/// <reference path="../pb_data/types.d.ts" />

// ============================================================================
// 0669 — Excluir Contratos: permissão granular 'contracts_delete'.
//
// Concede o item do catálogo (módulo 'clients', item 'contracts_delete') ao
// perfil Administrador. O item é registrado no catálogo pelo frontend
// (src/lib/permissions-registry.ts). Bloqueio de vínculos (chamados,
// contract_periods) é feito no endpoint A0_contract_delete.
// Idempotente.
// ============================================================================

migrate(
  (app) => {
    var permCol = app.findCollectionByNameOrId('profile_permissions')
    var profiles = app.findRecordsByFilter('profiles', 'name = "Administrador"', '', 0, 0)
    for (var p = 0; p < profiles.length; p++) {
      var pid = profiles[p].id
      var exists = null
      try {
        exists = app.findFirstRecordByFilter(
          'profile_permissions',
          'profile = "' + pid + '" && module_key = "clients" && item_key = "contracts_delete"',
        )
      } catch (_) {
        exists = null
      }
      if (exists) {
        if (!exists.getBool('granted')) {
          exists.set('granted', true)
          exists.set('level', 'edit')
          app.save(exists)
        }
      } else {
        var rec = new Record(permCol)
        rec.set('profile', pid)
        rec.set('module_key', 'clients')
        rec.set('item_key', 'contracts_delete')
        rec.set('granted', true)
        rec.set('level', 'edit')
        app.save(rec)
      }
    }
  },
  (app) => {
    // Down: remove a concessão do item.
    try {
      var profiles = app.findRecordsByFilter('profiles', 'name = "Administrador"', '', 0, 0)
      for (var i = 0; i < profiles.length; i++) {
        var recs = app.findRecordsByFilter(
          'profile_permissions',
          'profile = "' +
            profiles[i].id +
            '" && module_key = "clients" && item_key = "contracts_delete"',
          '',
          0,
          0,
        )
        for (var j = 0; j < recs.length; j++) {
          app.delete(recs[j])
        }
      }
    } catch (_) {
      // ignora: down é best-effort
    }
  },
)
