// Migração 0683: tempo de escalonamento automático configurável.
//
// 1. Campo escalation_timeout_minutes (number, 1..1440) na coleção
//    system_settings — sem seed: ausente/inválido = padrão 30 minutos no hook.
// 2. Regra permanente do projeto: item de permissão 'settings_escalation_timeout'
//    (módulo settings) semeado na matriz profile_permissions, concedido ao
//    perfil Administrador.
migrate(
  (app) => {
    // ---- 1. Campo na coleção system_settings ----
    try {
      var col = app.findCollectionByNameOrId('system_settings')
      var has = false
      try {
        col.fields.getByName('escalation_timeout_minutes')
        has = true
      } catch (_) {
        has = false
      }
      if (!has) {
        col.fields.add(
          new NumberField({
            name: 'escalation_timeout_minutes',
            min: 1,
            max: 1440,
            onlyInt: true,
          }),
        )
        app.save(col)
      }
    } catch (e) {
      app.logger().warn('0683: system_settings field ignored', 'error', e.message)
    }

    // ---- 2. Seed da permissão settings_escalation_timeout por perfil ----
    if (app.hasTable('profile_permissions') && app.hasTable('profiles')) {
      var profiles = app.findRecordsByFilter('profiles', 'id != ""', '', 0, 0)
      var permCol = app.findCollectionByNameOrId('profile_permissions')

      for (var i = 0; i < profiles.length; i++) {
        var prof = profiles[i]
        var profileId = prof.id
        // Padrão dos demais itens de configuração: Administrador recebe a permissão
        var isAdmin =
          prof.getBool('is_system') ||
          (prof.getString('name') || '').toLowerCase().indexOf('admin') !== -1

        var existing = app.findRecordsByFilter(
          'profile_permissions',
          'profile = "' +
            profileId +
            '" && module_key = "settings" && item_key = "settings_escalation_timeout"',
          '',
          1,
          0,
        )

        if (existing.length === 0 && isAdmin) {
          var rec = new Record(permCol)
          rec.set('profile', profileId)
          rec.set('module_key', 'settings')
          rec.set('item_key', 'settings_escalation_timeout')
          rec.set('granted', true)
          rec.set('level', 'edit')
          app.save(rec)
        }
      }
    }
  },
  (app) => {
    try {
      var col = app.findCollectionByNameOrId('system_settings')
      col.fields.removeByName('escalation_timeout_minutes')
      app.save(col)
    } catch (_) {}

    if (app.hasTable('profile_permissions')) {
      app
        .db()
        .newQuery(
          'DELETE FROM profile_permissions WHERE module_key = "settings" AND item_key = "settings_escalation_timeout"',
        )
        .execute()
    }
  },
)
