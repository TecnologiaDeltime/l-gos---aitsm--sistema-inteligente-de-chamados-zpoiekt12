/// <reference path="../pb_data/types.d.ts" />

// 0578 — Permissões dos relatórios de integridade de horas, módulo "reports":
// - rep_deleted_hours  (Total de Horas Excluídas)
// - rep_changed_hours  (Total de Horas Alteradas / retrabalho)
// Padrão da 0576: semeadas em TODOS os perfis com granted=false (nada muda para
// quem já usa o sistema) e ligadas APENAS nos perfis Administrador e Qualidade.
// Idempotente: reexecutar não duplica nem religa em quem não deve ter.
migrate(
  (app) => {
    if (!app.hasTable('profile_permissions') || !app.hasTable('profiles')) return

    var permCol = app.findCollectionByNameOrId('profile_permissions')
    var itemKeys = ['rep_deleted_hours', 'rep_changed_hours']
    var profiles = app.findRecordsByFilter('profiles', 'id != ""', '', 0, 0)

    for (var p = 0; p < profiles.length; p++) {
      var prof = profiles[p]
      var profileId = prof.id
      var profName = (prof.getString('name') || '').toLowerCase()

      // Apenas os perfis Administrador e Qualidade recebem as permissões.
      var allowed =
        profName.indexOf('admin') !== -1 ||
        profName === 'qualidade' ||
        profName.indexOf('qualidade') !== -1

      for (var k = 0; k < itemKeys.length; k++) {
        var itemKey = itemKeys[k]
        var existing = app.findRecordsByFilter(
          'profile_permissions',
          'profile = "' + profileId + '" && module_key = "reports" && item_key = "' + itemKey + '"',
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
        rec.set('module_key', 'reports')
        rec.set('item_key', itemKey)
        rec.set('granted', allowed)
        rec.set('level', allowed ? 'edit' : 'view')
        app.save(rec)
      }
    }
  },
  (app) => {
    if (app.hasTable('profile_permissions')) {
      app
        .db()
        .newQuery(
          'DELETE FROM profile_permissions WHERE module_key = "reports" AND item_key IN ("rep_deleted_hours", "rep_changed_hours")',
        )
        .execute()
    }
  },
)
