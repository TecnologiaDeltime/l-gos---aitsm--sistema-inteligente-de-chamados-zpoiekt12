migrate(
  (app) => {
    // Migração 0672 — Operador em múltiplas equipes
    // 1. Novo campo JSON `teams` na coleção users (lista de nomes de equipes/filas).
    // 2. Backfill idempotente: cada operador existente com `team` preenchido recebe
    //    teams = [team], preservando o vínculo atual (nada se perde).
    // 3. Regra PERMANENTE: item de permissão 'admin_operator_teams' (módulo admin)
    //    no catálogo, concedido por padrão apenas ao perfil Administrador.
    var usersCol = app.findCollectionByNameOrId('users')

    if (!usersCol.fields.getByName('teams')) {
      usersCol.fields.add(new JsonField({ name: 'teams', maxSize: 2000000 }))
      app.save(usersCol)
    }
    console.log('[0672] campo users.teams pronto')

    // Backfill preservando vínculos existentes (equipe única -> primeira da lista)
    var withTeam = app.findRecordsByFilter('users', 'team != ""', '', 0, 0)
    var migrated = 0
    for (var i = 0; i < withTeam.length; i++) {
      var u = withTeam[i]
      var teamName = u.getString('team')
      if (!teamName) continue
      var current = []
      try {
        current = JSON.parse(String(u.get('teams') || '[]')) || []
      } catch (_) {
        current = []
      }
      if (current.length > 0) continue // já tem multi-vínculo: não mexe
      u.set('teams', JSON.stringify([teamName]))
      app.save(u)
      migrated++
    }
    console.log('[0672] backfill teams concluído: ' + migrated + ' operadores')

    // Permissão no catálogo (padrão 0173): só Administrador nasce com acesso
    if (app.hasTable('profile_permissions') && app.hasTable('profiles')) {
      var profiles = app.findRecordsByFilter('profiles', 'id != ""', '', 0, 0)
      var permCol = app.findCollectionByNameOrId('profile_permissions')

      var moduleKey = 'admin'
      var itemKey = 'admin_operator_teams'

      for (var j = 0; j < profiles.length; j++) {
        var profileId = profiles[j].id
        var profName = (profiles[j].getString('name') || '').toLowerCase()

        var granted = profName.includes('admin')
        var assignedLevel = granted ? 'configure' : 'view'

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

        if (existing.length === 0) {
          var rec = new Record(permCol)
          rec.set('profile', profileId)
          rec.set('module_key', moduleKey)
          rec.set('item_key', itemKey)
          rec.set('granted', granted)
          rec.set('level', assignedLevel)
          app.save(rec)
        }
      }
    }
    console.log('[0672] permissões admin_operator_teams sincronizadas')
  },
  (app) => {
    try {
      var usersCol = app.findCollectionByNameOrId('users')
      var field = usersCol.fields.getByName('teams')
      if (field) {
        usersCol.fields.remove(field)
        app.save(usersCol)
      }
    } catch (_) {}

    if (app.hasTable('profile_permissions')) {
      app
        .db()
        .newQuery(
          'DELETE FROM profile_permissions WHERE module_key = "admin" AND item_key = "admin_operator_teams"',
        )
        .execute()
    }
  },
)
