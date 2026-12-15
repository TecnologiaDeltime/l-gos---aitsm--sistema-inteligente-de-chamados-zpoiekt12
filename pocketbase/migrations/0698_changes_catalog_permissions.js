/// <reference path="../pb_data/types.d.ts" />

// ============================================================================
// 0698 — Permissões dos novos recursos de Mudanças:
//  - changes_normal_templates (módulo "changes"): Catálogo de Mudança Normal
//  - rep_changes_report (módulo "reports"): Relatório de Mudanças (PDF ABNT)
// Padrão da 0576/0692/0696: semeadas em TODOS os perfis com granted=false e
// ligadas APENAS nos perfis administrativos (nomes com 'admin', 'gestor' ou
// 'qualidade'). Idempotente: reexecutar não duplica nem religa em quem não deve.
// ============================================================================
migrate(
  (app) => {
    if (!app.hasTable('profile_permissions') || !app.hasTable('profiles')) return

    var permCol = app.findCollectionByNameOrId('profile_permissions')
    var profiles = app.findRecordsByFilter('profiles', 'id != ""', '', 0, 0)

    var items = [
      { itemKey: 'changes_normal_templates', moduleKey: 'changes' },
      { itemKey: 'rep_changes_report', moduleKey: 'reports' },
    ]

    for (var p = 0; p < profiles.length; p++) {
      var prof = profiles[p]
      var profileId = prof.id
      var profName = (prof.getString('name') || '').toLowerCase()

      var allowed =
        profName.indexOf('admin') !== -1 ||
        profName.indexOf('gestor') !== -1 ||
        profName.indexOf('qualidade') !== -1

      for (var i = 0; i < items.length; i++) {
        var itemKey = items[i].itemKey
        var moduleKey = items[i].moduleKey

        var existing = app.findRecordsByFilter(
          'profile_permissions',
          'profile = "' +
            profileId +
            '" && module_key = "' +
            moduleKey +
            '" && item_key = "' +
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
        rec.set('module_key', moduleKey)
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
          'DELETE FROM profile_permissions WHERE (module_key = "changes" AND item_key = "changes_normal_templates") OR (module_key = "reports" AND item_key = "rep_changes_report")',
        )
        .execute()
    }
  },
)
