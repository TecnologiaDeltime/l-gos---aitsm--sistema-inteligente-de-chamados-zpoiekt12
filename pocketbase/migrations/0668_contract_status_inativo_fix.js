/// <reference path="../pb_data/types.d.ts" />

// ============================================================================
// 0668 — Corretiva: garante "Inativo" no select contracts.status.
//
// A migração 0667 rodou mas a alteração do select `contracts.status` não
// persistiu (a concessão da permissão clients_status_toggle sim). Esta
// migração re-aplica a inclusão de "Inativo" de forma idempotente, e
// re-confirma a permissão para Administrador e Qualidade.
// ============================================================================

migrate(
  (app) => {
    var contracts = null
    try {
      contracts = app.findCollectionByNameOrId('contracts')
    } catch (_) {
      contracts = null
    }
    // Padrão da 0166 (aprovado nesta base): atribuir values no campo não persiste
    // na JSVM — é preciso remover o campo e recriá-lo com a lista completa.
    if (contracts) {
      var statusField = contracts.fields.getByName('status')
      if (statusField && statusField.type == 'select') {
        var current = statusField.values || []
        var hasInativo = false
        for (var i = 0; i < current.length; i++) {
          if (current[i] == 'Inativo') {
            hasInativo = true
            break
          }
        }
        if (!hasInativo) {
          var values = current.concat(['Inativo'])
          contracts.fields.removeByName('status')
          contracts.fields.add(new SelectField({ name: 'status', values: values, maxSelect: 1 }))
          app.save(contracts)
          console.log('0668: campo contracts.status recriado com valores: ' + values.join(' | '))
        }
      }
    }

    // Re-confirma a permissão (idempotente — mesma lógica da 0667).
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
    // Down: best-effort, não remove "Inativo" do select (registros podem usá-lo).
  },
)
