// pocketbase/hooks/operator_team_links.js
// Rota de sincronização dos vínculos multi-equipe de um operador
// (coleção operator_team_links, criada na migração 0672).
//
// POST /backend/v1/operators/{id}/teams
//   body: { teams: string[] } — ids (ou nomes) das filas/equipes desejadas.
//
// Semântica (upsert):
// - Para cada equipe desejada: reativa o vínculo existente (active=true) ou cria
//   um novo. Vínculos que saíram da lista viram active=false, is_primary=false.
// - is_primary=true na PRIMEIRA equipe da lista (a principal).
// - users.team (texto com o NOME da equipe) é sincronizado de volta com o nome
//   da equipe principal — mantém os leitores legados funcionando.
//
// Permissão (dupla barreira, server-side): role 'admin' OU item
// 'admin_operator_teams' (módulo 'admin') concedido no perfil do usuário
// (profile_permissions.granted = true). Sem isso a rota devolve 403 — a
// coleção tem createRule/updateRule/deleteRule = null, então a escrita direta
// pela API também é recusada.
//
// IMPORTANTE (JSVM/PocketBase): toda a lógica vive 100% INLINE dentro do
// callback da rota. Helpers fora do callback não são visíveis em runtime.

routerAdd(
  'POST',
  '/backend/v1/operators/{id}/teams',
  (e) => {
    var operatorId = e.request.pathValue('id')
    var authUser = e.auth
    if (!authUser) return e.unauthorizedError('Autenticação obrigatória')
    if (!operatorId) return e.badRequestError('ID do operador é obrigatório')

    // ---------- Gate de permissão (admin OU admin_operator_teams) ----------
    var canManage = false
    try {
      canManage = String(authUser.getString('role') || '') === 'admin'
    } catch (_) {}
    if (!canManage) {
      try {
        var profId = authUser.getString('profile_id')
        if (profId) {
          var permRows = $app.findRecordsByFilter(
            'profile_permissions',
            'profile = "' +
              profId +
              '" && item_key = "admin_operator_teams" && granted = true && module_key = "admin"',
            '',
            1,
            0,
          )
          canManage = permRows.length > 0
        }
      } catch (_) {}
    }
    if (!canManage) {
      return e.forbiddenError(
        'Sem permissão para alterar as equipes do operador (admin_operator_teams)',
      )
    }

    // ---------- Operador existe? ----------
    var operatorRec = null
    try {
      operatorRec = $app.findRecordById('users', operatorId)
    } catch (_) {
      return e.notFoundError('Operador não encontrado')
    }

    // ---------- Body ----------
    var body = e.requestInfo().body || {}
    var rawTeams = body.teams
    if (rawTeams === undefined || rawTeams === null) rawTeams = []
    if (!rawTeams.length) {
      // aceita também { team_ids: [...] } por compatibilidade
      rawTeams = body.team_ids || []
    }

    // ---------- Resolve cada entrada (id OU nome) para um registro de fila ----------
    var wantedIds = []
    var wantedNames = []
    for (var t = 0; t < rawTeams.length; t++) {
      var entry = String(rawTeams[t] || '').trim()
      if (!entry) continue
      var teamRec = null
      try {
        teamRec = $app.findRecordById('queues', entry)
      } catch (_) {
        try {
          var byName = $app.findRecordsByFilter(
            'queues',
            'name = "' + entry.replace(/"/g, '\\"') + '"',
            '',
            1,
            0,
          )
          if (byName && byName.length > 0) teamRec = byName[0]
        } catch (_) {}
      }
      if (!teamRec) continue // nome/id desconhecido: ignorado (idempotente)
      if (wantedIds.indexOf(teamRec.id) === -1) {
        wantedIds.push(teamRec.id)
        wantedNames.push(teamRec.getString('name') || '')
      }
    }

    if (wantedIds.length === 0) {
      return e.json(400, {
        error: 'Nenhuma equipe válida informada. Envie ids ou nomes existentes em "teams".',
      })
    }

    var linkCol = $app.findCollectionByNameOrId('operator_team_links')

    // ---------- Upsert ----------
    // 1. Vínculos existentes: reativa os que voltaram, desativa os removidos.
    var existing = []
    try {
      existing = $app.findRecordsByFilter(
        'operator_team_links',
        'operator = "' + operatorId.replace(/"/g, '\\"') + '"',
        '-created',
        0,
        0,
      )
    } catch (_) {}

    var existingByTeam = {}
    for (var x = 0; x < existing.length; x++) {
      existingByTeam[existing[x].getString('team')] = existing[x]
    }

    for (var k = 0; k < existing.length; k++) {
      var lk = existing[k]
      var teamKey = lk.getString('team')
      if (wantedIds.indexOf(teamKey) !== -1) {
        if (lk.getBool('active') !== true) {
          lk.set('active', true)
          $app.save(lk)
        }
      } else if (lk.getBool('active') !== false || lk.getBool('is_primary') === true) {
        lk.set('active', false)
        lk.set('is_primary', false)
        $app.save(lk)
      }
    }

    // 2. Cria os vínculos que faltam.
    for (var w = 0; w < wantedIds.length; w++) {
      var wid = wantedIds[w]
      if (existingByTeam[wid]) continue
      var link = new Record(linkCol)
      link.set('operator', operatorId)
      link.set('team', wid)
      link.set('is_primary', w === 0)
      link.set('active', true)
      try {
        $app.save(link)
        existingByTeam[wid] = link
      } catch (crErr) {
        // Índice único (operator,team) pode ter pego uma condição de corrida:
        // relê e segue.
        try {
          var dupe = $app.findRecordsByFilter(
            'operator_team_links',
            'operator = "' +
              operatorId.replace(/"/g, '\\"') +
              '" && team = "' +
              wid.replace(/"/g, '\\"') +
              '"',
            '',
            1,
            0,
          )
          if (dupe && dupe.length > 0) existingByTeam[wid] = dupe[0]
        } catch (_) {}
        $app.logger().warn('operator_team_links: criação falhou', 'error', crErr.message)
      }
    }

    // 3. is_primary: primeira da lista como principal, todos os outros falso.
    var primaryId = wantedIds[0]
    for (var p = 0; p < wantedIds.length; p++) {
      var pLink = existingByTeam[wantedIds[p]]
      if (!pLink) continue
      var shouldBePrimary = wantedIds[p] === primaryId
      if (pLink.getBool('is_primary') !== shouldBePrimary) {
        pLink.set('is_primary', shouldBePrimary)
        $app.save(pLink)
      }
    }

    // ---------- Sync de volta para users.team (nome da equipe principal) ----------
    var primaryName = wantedNames[0] || ''
    if (primaryName && operatorRec.getString('team') !== primaryName) {
      operatorRec.set('team', primaryName)
      $app.save(operatorRec)
    }

    $app
      .logger()
      .info(
        'operator_team_links: vínculos sincronizados',
        'operator',
        operatorId,
        'teams',
        wantedNames.join(', '),
        'primary',
        primaryName,
        'by',
        authUser.id,
      )

    // ---------- Resposta com o estado final ----------
    var finalLinks = []
    try {
      var fl = $app.findRecordsByFilter(
        'operator_team_links',
        'operator = "' + operatorId.replace(/"/g, '\\"') + '"',
        '-created',
        0,
        0,
      )
      for (var fl2 = 0; fl2 < fl.length; fl2++) {
        var fLink = fl[fl2]
        if (fLink.getBool('active') === false) continue
        var fTeamName = ''
        try {
          var fTeamRec = $app.findRecordById('queues', fLink.getString('team'))
          fTeamName = fTeamRec.getString('name') || ''
        } catch (_) {}
        finalLinks.push({
          id: fLink.id,
          team: fLink.getString('team'),
          team_name: fTeamName,
          is_primary: fLink.getBool('is_primary'),
          active: fLink.getBool('active'),
        })
      }
    } catch (_) {}

    return e.json(200, {
      success: true,
      operator: operatorId,
      primary_team: primaryName,
      links: finalLinks,
    })
  },
  $apis.requireAuth(),
)
