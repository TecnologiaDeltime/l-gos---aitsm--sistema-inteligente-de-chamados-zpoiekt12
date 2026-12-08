// Migração 0673: semeia o item de permissão 'admin_operator_teams' na matriz
// de permissões (regra permanente do projeto: todo recurso novo precisa de item
// no catálogo) e concede ao perfil Administrador.
//
// Também garante o backfill dos vínculos operator_team_links (migração 0672):
// todo operador com users.team preenchido deve ter o vínculo ativo correspondente.
migrate(
  (app) => {
    // ---- 1. Seed da permissão admin_operator_teams por perfil ----
    if (app.hasTable('profile_permissions') && app.hasTable('profiles')) {
      var profiles = app.findRecordsByFilter('profiles', 'id != ""', '', 0, 0)
      var permCol = app.findCollectionByNameOrId('profile_permissions')

      for (var i = 0; i < profiles.length; i++) {
        var prof = profiles[i]
        var profileId = prof.id
        // Regra permanente do projeto: Administrador (perfil sistema) recebe a permissão
        var isAdmin =
          prof.getBool('is_system') ||
          (prof.getString('name') || '').toLowerCase().indexOf('admin') !== -1

        var existing = app.findRecordsByFilter(
          'profile_permissions',
          'profile = "' +
            profileId +
            '" && module_key = "admin" && item_key = "admin_operator_teams"',
          '',
          1,
          0,
        )

        if (existing.length === 0 && isAdmin) {
          var rec = new Record(permCol)
          rec.set('profile', profileId)
          rec.set('module_key', 'admin')
          rec.set('item_key', 'admin_operator_teams')
          rec.set('granted', true)
          rec.set('level', 'edit')
          app.save(rec)
        }
      }
    }

    // ---- 2. Backfill idempotente operator_team_links a partir de users.team ----
    try {
      var queues = app.findRecordsByFilter('queues', 'id != ""', '', 0, 0)
      var idByName = {}
      for (var q = 0; q < queues.length; q++) idByName[queues[q].getString('name')] = queues[q].id

      var users = app.findRecordsByFilter('users', 'team != ""', '', 0, 0)
      var linkCol = app.findCollectionByNameOrId('operator_team_links')

      for (var u = 0; u < users.length; u++) {
        var user = users[u]
        var teamId = idByName[user.getString('team')]
        if (!teamId) continue

        var dup = app.findRecordsByFilter(
          'operator_team_links',
          'operator = "' + user.id + '" && team = "' + teamId + '"',
          '',
          1,
          0,
        )

        if (dup.length === 0) {
          var link = new Record(linkCol)
          link.set('operator', user.id)
          link.set('team', teamId)
          link.set('active', true)
          link.set('is_primary', true)
          app.save(link)
        } else if (!dup[0].getBool('active')) {
          dup[0].set('active', true)
          app.save(dup[0])
        }
      }
    } catch (e) {
      // operator_team_links pode não existir em instâncias muito antigas — não bloqueia
      app.logger().warn('0673: backfill operator_team_links ignorado', 'error', e.message)
    }
  },
  (app) => {
    if (app.hasTable('profile_permissions')) {
      app
        .db()
        .newQuery(
          'DELETE FROM profile_permissions WHERE module_key = "admin" AND item_key = "admin_operator_teams"',
        )
        .execute()
    }
    // Links de operador↔equipe: mantidos no down (dados operacionais)
  },
)
