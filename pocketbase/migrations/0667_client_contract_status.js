/// <reference path="../pb_data/types.d.ts" />

// ============================================================================
// 0667 — Ativar/Inativar Clientes e Contratos.
//
// A coleção `companies` já possui status (Ativo/Inativo) e `contracts` já
// possui status (Ativo/Expirado/Cancelado). Esta migração:
// 1. Garante "Inativo" como opção válida do select `contracts.status` (sem ela
//    o PocketBase rejeita o valor ao inativar um contrato).
// 2. Concede o item de permissão 'clients_status_toggle' (catálogo módulo
//    clients) a Administrador e Qualidade — o item é registrado no catálogo
//    pelo frontend (src/lib/permissions-registry.ts).
// Idempotente: seguro em reexecução e em bases que já têm os dois estados.
// ============================================================================

migrate(
  (app) => {
    // ---- 1. "Inativo" no select contracts.status ----
    var contracts = null
    try {
      contracts = app.findCollectionByNameOrId('contracts')
    } catch (_) {
      contracts = null
    }
    if (contracts) {
      var statusField = contracts.fields.getByName('status')
      if (statusField && statusField.type == 'select') {
        var values = statusField.values
        var hasInativo = false
        for (var i = 0; i < values.length; i++) {
          if (values[i] == 'Inativo') {
            hasInativo = true
            break
          }
        }
        if (!hasInativo) {
          values.push('Inativo')
          statusField.set('values', values)
          app.save(contracts)
        }
      }
    }

    // ---- 2. Permissão 'clients_status_toggle' → Administrador e Qualidade ----
    var permCol = app.findCollectionByNameOrId('profile_permissions')
    var profiles = app.findRecordsByFilter(
      'profiles',
      'name = "Administrador" || name = "Qualidade"',
      '',
      0,
      0,
    )
    for (var p = 0; p < profiles.length; p++) {
      var pid = profiles[p].id
      var exists = null
      try {
        exists = app.findFirstRecordByFilter(
          'profile_permissions',
          'profile = "' + pid + '" && module_key = "clients" && item_key = "clients_status_toggle"',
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
        rec.set('item_key', 'clients_status_toggle')
        rec.set('granted', true)
        rec.set('level', 'edit')
        app.save(rec)
      }
    }
  },
  (app) => {
    // Down: remove apenas a permissão concedida; a opção "Inativo" do select
    // permanece (removê-la poderia quebrar registros existentes com esse valor).
    try {
      var profiles = app.findRecordsByFilter(
        'profiles',
        'name = "Administrador" || name = "Qualidade"',
        '',
        0,
        0,
      )
      for (var i = 0; i < profiles.length; i++) {
        var recs = app.findRecordsByFilter(
          'profile_permissions',
          'profile = "' +
            profiles[i].id +
            '" && module_key = "clients" && item_key = "clients_status_toggle"',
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
