// Migração 0672: operador em múltiplas equipes
// 1. Cria a coleção operator_team_links (vínculo operador ↔ equipe/fila,
//    is_primary para a equipe principal, active por padrão, autodate).
// 2. Backfill: para cada usuário com users.team preenchido (NOME da equipe),
//    cria um link is_primary=true resolvendo o nome → id em queues.
// 3. Registra o item 'admin_operator_teams' no catálogo de permissões
//    (módulo admin), habilitado por padrão para o perfil Administrador.
// users.team continua existindo como "equipe principal" (nome) para não quebrar
// os leitores existentes; a sincronização com a primeira equipe é feita na rota
// custom de vínculos (operator_team_links.js hook).
//
// Padrões PocketBase: campos como objetos planos { name, type } dentro de
// new Collection({ fields: [...] }) — SEM JsonField (construtor inexistente).
migrate(
  (app) => {
    var usersCol = app.findCollectionByNameOrId('users')
    var queuesCol = app.findCollectionByNameOrId('queues')

    var alreadyExists = false
    try {
      alreadyExists = !!app.findCollectionByNameOrId('operator_team_links')
    } catch (_) {
      alreadyExists = false
    }
    if (!alreadyExists) {
      var collection = new Collection({
        name: 'operator_team_links',
        type: 'base',
        listRule: "@request.auth.id != ''",
        viewRule: "@request.auth.id != ''",
        // A escrita dos vínculos acontece pela rota custom /backend/v1/operators/{id}/teams
        // (hook operator_team_links.js), que valida a permissão em JS e grava via
        // $app.save() — rotas server-side não passam por estas regras de API.
        createRule: null,
        updateRule: null,
        deleteRule: null,
        fields: [
          {
            name: 'operator',
            type: 'relation',
            required: true,
            collectionId: usersCol.id,
            minSelect: 1,
            maxSelect: 1,
          },
          {
            name: 'team',
            type: 'relation',
            required: true,
            collectionId: queuesCol.id,
            minSelect: 1,
            maxSelect: 1,
          },
          { name: 'is_primary', type: 'bool', required: false },
          { name: 'active', type: 'bool', required: false },
          { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
          { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
        ],
        indexes: [
          'CREATE UNIQUE INDEX idx_operator_team_links_pair ON operator_team_links (operator, team)',
        ],
      })
      app.save(collection)
    }
    console.log('[0672] coleção operator_team_links pronta')

    // ---- Backfill: users.team (nome) → link is_primary ----
    try {
      var withTeam = app.findRecordsByFilter('users', "team != '' && team != null", '', 0, 0)
      var linkCol = app.findCollectionByNameOrId('operator_team_links')
      var createdCount = 0
      for (var i = 0; i < withTeam.length; i++) {
        var u = withTeam[i]
        var teamName = (u.getString('team') || '').trim()
        if (!teamName) continue

        var teamRec = null
        try {
          var found = app.findRecordsByFilter(
            'queues',
            'name = "' + teamName.replace(/"/g, '\\"') + '"',
            '',
            1,
            0,
          )
          if (found && found.length > 0) teamRec = found[0]
        } catch (_) {}

        if (!teamRec) continue // equipe sem fila correspondente: nada a vincular

        var dupe = []
        try {
          dupe = app.findRecordsByFilter(
            'operator_team_links',
            'operator = "' + u.id + '" && team = "' + teamRec.id + '"',
            '',
            1,
            0,
          )
        } catch (_) {}

        if (dupe.length === 0) {
          var link = new Record(linkCol)
          link.set('operator', u.id)
          link.set('team', teamRec.id)
          link.set('is_primary', true)
          link.set('active', true)
          app.save(link)
          createdCount++
        }
      }
      console.log('[0672] backfill de vínculos criado: ' + createdCount)
    } catch (bfErr) {
      console.log('[0672] backfill falhou (não bloqueia): ' + bfErr.message)
    }

    // ---- Permissão no catálogo (padrão 0173): Administrador configura ----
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
      var col = app.findCollectionByNameOrId('operator_team_links')
      if (col) app.delete(col)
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
