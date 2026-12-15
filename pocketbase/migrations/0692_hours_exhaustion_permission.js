/// <reference path="../pb_data/types.d.ts" />

// ============================================================================
// 0692 — Permissão do Alerta Preventivo de Estouro de Horas (módulo
// "settings"): settings_hours_exhaustion_alert.
// Padrão da 0576/0578: semeadas em TODOS os perfis com granted=false e ligadas
// APENAS nos perfis administrativos (Administrador, Gestor, Qualidade e
// Gestão & Supervisão — perfis com 'admin' ou 'gestor' no nome, ou Qualidade).
// Idempotente: reexecutar não duplica nem religa em quem não deve ter.
// ============================================================================
migrate(
  (app) => {
    if (!app.hasTable('profile_permissions') || !app.hasTable('profiles')) return

    var permCol = app.findCollectionByNameOrId('profile_permissions')
    var itemKey = 'settings_hours_exhaustion_alert'
    var profiles = app.findRecordsByFilter('profiles', 'id != ""', '', 0, 0)

    for (var p = 0; p < profiles.length; p++) {
      var prof = profiles[p]
      var profileId = prof.id
      var profName = (prof.getString('name') || '').toLowerCase()

      // Perfis administrativos: Administrador, Gestor (e variações), Qualidade.
      var allowed =
        profName.indexOf('admin') !== -1 ||
        profName.indexOf('gestor') !== -1 ||
        profName.indexOf('qualidade') !== -1

      var existing = app.findRecordsByFilter(
        'profile_permissions',
        'profile = "' + profileId + '" && module_key = "settings" && item_key = "' + itemKey + '"',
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
      rec.set('module_key', 'settings')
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
          'DELETE FROM profile_permissions WHERE module_key = "settings" AND item_key = "settings_hours_exhaustion_alert"',
        )
        .execute()
    }
  },
)
