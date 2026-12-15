/// <reference path="../pb_data/types.d.ts" />

// ============================================================================
// 0696 — Permissão do Relatório de Chamados Zabbix (módulo "reports"):
// rep_zabbix_report.
// Padrão da 0576/0692: semeadas em TODOS os perfis com granted=false e ligadas
// APENAS nos perfis administrativos (nomes com 'admin', 'gestor' ou
// 'qualidade'). Idempotente: reexecutar não duplica nem religa em quem não
// deve ter.
// ============================================================================
migrate(
  (app) => {
    if (!app.hasTable('profile_permissions') || !app.hasTable('profiles')) return

    var permCol = app.findCollectionByNameOrId('profile_permissions')
    var itemKey = 'rep_zabbix_report'
    var profiles = app.findRecordsByFilter('profiles', 'id != ""', '', 0, 0)

    for (var p = 0; p < profiles.length; p++) {
      var prof = profiles[p]
      var profileId = prof.id
      var profName = (prof.getString('name') || '').toLowerCase()

      var allowed =
        profName.indexOf('admin') !== -1 ||
        profName.indexOf('gestor') !== -1 ||
        profName.indexOf('qualidade') !== -1

      var existing = app.findRecordsByFilter(
        'profile_permissions',
        'profile = "' + profileId + '" && module_key = "reports" && item_key = "' + itemKey + '"',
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
      rec.set('module_key', 'reports')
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
          'DELETE FROM profile_permissions WHERE module_key = "reports" AND item_key = "rep_zabbix_report"',
        )
        .execute()
    }
  },
)
