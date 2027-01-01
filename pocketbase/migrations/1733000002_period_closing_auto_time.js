// Migração 1733000002: horário do disparo automático do Fechamento de Período.
//
// 1. Campo period_closing_auto_time (texto "HH:MM") na coleção system_settings,
//    com valor padrão "06:30" semeado no registro global (key="global") — o
//    mesmo horário fixo que o cron usava antes (30 6 * * * UTC).
// 2. Regra permanente do projeto: item de permissão 'settings_period_closing_time'
//    (módulo settings) semeado na matriz profile_permissions, concedido ao
//    perfil Administrador.
migrate(
  (app) => {
    // ---- 1. Campo na coleção system_settings ----
    var col = app.findCollectionByNameOrId('system_settings')
    if (col && !col.fields.getByName('period_closing_auto_time')) {
      col.fields.add(
        new TextField({
          name: 'period_closing_auto_time',
          max: 5,
        }),
      )
      app.save(col)
    }

    // ---- Seed do registro global com o padrão 06:30 ----
    // (findRecordByFilter com só 2 args — assinatura com extras falha em
    // silêncio no JSVM; aqui a migração roda no núcleo Go, então usamos a
    // mesma forma por segurança)
    if (col) {
      var settings = app.findRecordsByFilter('system_settings', 'key = "global"', '', 1, 0)
      if (settings.length > 0 && !String(settings[0].getString('period_closing_auto_time') || '')) {
        settings[0].set('period_closing_auto_time', '06:30')
        app.save(settings[0])
      }
    }

    // ---- 2. Seed da permissão settings_period_closing_time por perfil ----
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
            '" && module_key = "settings" && item_key = "settings_period_closing_time"',
          '',
          1,
          0,
        )

        if (existing.length === 0 && isAdmin) {
          var rec = new Record(permCol)
          rec.set('profile', profileId)
          rec.set('module_key', 'settings')
          rec.set('item_key', 'settings_period_closing_time')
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
      col.fields.removeByName('period_closing_auto_time')
      app.save(col)
    } catch (_) {}

    if (app.hasTable('profile_permissions')) {
      app
        .db()
        .newQuery(
          'DELETE FROM profile_permissions WHERE module_key = "settings" AND item_key = "settings_period_closing_time"',
        )
        .execute()
    }
  },
)
