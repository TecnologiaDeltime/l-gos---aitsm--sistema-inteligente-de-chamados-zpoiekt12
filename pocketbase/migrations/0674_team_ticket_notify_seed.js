// Migração 0674: semeia o alerta 'team_ticket_notify' (notificação por equipe)
// em email_alert_settings, nascendo DESLIGADO (padrão do projeto: alerta novo
// só liga na Central de Alertas). Também semeia o item de permissão
// 'settings_team_ticket_notify' no catálogo, concedido ao Administrador.
// Idempotente — não duplica nada se já existir.
migrate(
  (app) => {
    // ---- 1. Seed do alerta team_ticket_notify ----
    if (app.hasTable('email_alert_settings')) {
      var existing = app.findRecordsByFilter(
        'email_alert_settings',
        'alert_key = "team_ticket_notify"',
        '',
        1,
        0,
      )
      if (existing.length === 0) {
        var col = app.findCollectionByNameOrId('email_alert_settings')
        var rec = new Record(col)
        rec.set('alert_key', 'team_ticket_notify')
        rec.set('name', 'Notificação por equipe no chamado')
        rec.set(
          'description',
          'Notifica por e-mail e sino os operadores da equipe/fila do chamado ' +
            '(multi-equipe via operator_team_links, fallback users.team) quando o ' +
            'chamado é aberto direcionado à equipe ou reatribuído para outra equipe.',
        )
        rec.set('enabled', false)
        rec.set('category', 'tickets')
        app.save(rec)
        console.log('[0674] alerta team_ticket_notify semeado (desligado)')
      } else {
        console.log('[0674] alerta team_ticket_notify já semeado — nada a fazer')
      }
    }

    // ---- 2. Seed do item de permissão settings_team_ticket_notify (regra
    // permanente do projeto: todo recurso novo precisa de item no catálogo),
    // concedida ao perfil Administrador. Idempotente. ----
    if (app.hasTable('profile_permissions') && app.hasTable('profiles')) {
      var profiles = app.findRecordsByFilter('profiles', 'id != ""', '', 0, 0)
      var permCol = app.findCollectionByNameOrId('profile_permissions')

      for (var i = 0; i < profiles.length; i++) {
        var prof = profiles[i]
        var profileId = prof.id
        var isAdmin =
          prof.getBool('is_system') ||
          (prof.getString('name') || '').toLowerCase().indexOf('admin') !== -1

        var existingPerm = app.findRecordsByFilter(
          'profile_permissions',
          'profile = "' +
            profileId +
            '" && module_key = "settings" && item_key = "settings_team_ticket_notify"',
          '',
          1,
          0,
        )

        if (existingPerm.length === 0 && isAdmin) {
          var perm = new Record(permCol)
          perm.set('profile', profileId)
          perm.set('module_key', 'settings')
          perm.set('item_key', 'settings_team_ticket_notify')
          perm.set('granted', true)
          perm.set('level', 'configure')
          app.save(perm)
        }
      }
      console.log('[0674] permissão settings_team_ticket_notify semeada para administradores')
    }
  },
  (app) => {
    if (app.hasTable('email_alert_settings')) {
      app
        .db()
        .newQuery('DELETE FROM email_alert_settings WHERE alert_key = "team_ticket_notify"')
        .execute()
    }
    if (app.hasTable('profile_permissions')) {
      app
        .db()
        .newQuery(
          'DELETE FROM profile_permissions WHERE module_key = "settings" AND item_key = "settings_team_ticket_notify"',
        )
        .execute()
    }
  },
)
