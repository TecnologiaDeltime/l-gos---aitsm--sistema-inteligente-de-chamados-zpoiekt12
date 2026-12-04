/// <reference path="../pb_data/types.d.ts" />

// 0576 — Permissão granular "ticket_delete" (Excluir Chamado), módulo tickets.
// Semeada em TODOS os perfis com granted=false (nada muda para quem já usa o
// sistema), e ligada APENAS nos perfis Administrador e Qualidade.
// Idempotente: reexecutar não duplica nem religa em quem não deve ter.
migrate(
  (app) => {
    if (!app.hasTable('profile_permissions') || !app.hasTable('profiles')) return

    var permCol = app.findCollectionByNameOrId('profile_permissions')
    var profiles = app.findRecordsByFilter('profiles', 'id != ""', '', 0, 0)

    for (var p = 0; p < profiles.length; p++) {
      var prof = profiles[p]
      var profileId = prof.id
      var profName = (prof.getString('name') || '').toLowerCase()

      // Apenas os perfis Administrador e Qualidade recebem a permissão.
      var allowed =
        profName.indexOf('admin') !== -1 ||
        profName === 'qualidade' ||
        profName.indexOf('qualidade') !== -1

      var existing = app.findRecordsByFilter(
        'profile_permissions',
        'profile = "' + profileId + '" && module_key = "tickets" && item_key = "ticket_delete"',
        '',
        1,
        0,
      )
      if (existing.length > 0) {
        // Garante o estado correto mesmo se já existir registro antigo.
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
      rec.set('module_key', 'tickets')
      rec.set('item_key', 'ticket_delete')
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
          'DELETE FROM profile_permissions WHERE module_key = "tickets" AND item_key = "ticket_delete"',
        )
        .execute()
    }
  },
)
