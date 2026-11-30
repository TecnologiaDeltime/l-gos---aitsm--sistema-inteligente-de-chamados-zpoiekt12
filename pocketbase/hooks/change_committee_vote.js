// Registra/troca o voto de um membro do Comitê Interno em uma mudança.
// POST /backend/v1/changes/{id}/committee-vote  body: { vote: 'Aprovado'|'Recusado', comment?: string }
// Regras: usuário precisa ser membro (user ou client_contact com user) do comitê
// interno ATIVO da empresa da mudança; prazo de votação não pode ter expirado;
// um voto por membro (índice único change+voter — reenvio atualiza o voto).
// Lógica 100% inline no callback (JSVM: helpers fora do callback não sobrevivem ao bundle).
routerAdd(
  'POST',
  '/backend/v1/changes/{id}/committee-vote',
  (e) => {
    var changeId = e.request.pathValue('id')
    var body = e.requestInfo().body || {}
    var vote = body.vote
    var comment = body.comment || ''
    var userId = e.auth ? e.auth.id : ''
    if (!userId) return e.unauthorizedError('auth required')
    if (vote !== 'Aprovado' && vote !== 'Recusado') {
      return e.badRequestError('vote deve ser Aprovado ou Recusado')
    }

    try {
      var change = $app.findRecordById('changes', changeId)
      var currentStatus = change.getString('status')
      if (currentStatus !== 'Solicitada' && currentStatus !== 'Aguardando Aprovação') {
        return e.badRequestError('Esta mudança não está em votação pelo comitê.')
      }

      // Prazo de votação
      var deadlineStr = change.getString('voting_deadline_at')
      if (deadlineStr) {
        var deadlineTime = new Date(deadlineStr).getTime()
        if (!isNaN(deadlineTime) && deadlineTime > 0 && new Date().getTime() > deadlineTime) {
          return e.badRequestError('O prazo de votação expirou.')
        }
      }

      var companyId = change.getString('company')
      if (!companyId) return e.badRequestError('Mudança sem empresa vinculada.')

      // Comitê interno ATIVO da empresa (apenas comitês is_internal votam aqui)
      var committee = null
      try {
        committee = $app.findFirstRecordByFilter(
          'change_committee',
          'company = "' +
            companyId +
            '" && committee_type = "Padrão" && active = true && is_internal = true',
        )
      } catch (_) {
        committee = null
      }
      if (!committee) {
        return e.badRequestError('Esta empresa não possui Comitê Interno ativo.')
      }

      // Membro? (user direto ou client_contact com user vinculado)
      var isMember = false
      var rawMembers = committee.get('members')
      var memberIds = []
      if (Array.isArray(rawMembers)) memberIds = rawMembers
      else if (typeof rawMembers === 'string' && rawMembers !== '') {
        try {
          var parsed = JSON.parse(rawMembers)
          if (Array.isArray(parsed)) memberIds = parsed
        } catch (_) {
          memberIds = rawMembers.split(',').map(function (s) {
            return s.trim()
          })
        }
      }
      var memberTypeMap = {}
      var rawMt = committee.get('member_type')
      if (typeof rawMt === 'string' && rawMt !== '') {
        try {
          memberTypeMap = JSON.parse(rawMt)
        } catch (_) {}
      }
      if (rawMt && typeof rawMt === 'object' && !Array.isArray(rawMt)) {
        memberTypeMap = rawMt
      }
      for (var i = 0; i < memberIds.length; i++) {
        var mid = memberIds[i]
        var origin = memberTypeMap[mid] || 'user'
        if (mid === userId) {
          isMember = true
          break
        }
        if (origin === 'client_contact') {
          try {
            var cc = $app.findRecordById('client_contacts', mid)
            if (cc.getString('user') === userId) {
              isMember = true
              break
            }
          } catch (_) {}
        }
      }
      if (!isMember) {
        return e.forbiddenError('Você não é membro do Comitê Interno desta empresa.')
      }

      // Cria ou atualiza o voto (índice único change+voter)
      var votesCol = $app.findCollectionByNameOrId('change_committee_votes')
      var existing = null
      try {
        existing = $app.findFirstRecordByFilter(
          'change_committee_votes',
          'change = "' + changeId + '" && voter = "' + userId + '"',
        )
      } catch (_) {
        existing = null
      }

      if (existing) {
        existing.set('vote', vote)
        existing.set('comment', comment)
        $app.save(existing)
      } else {
        var voteRec = new Record(votesCol)
        voteRec.set('change', changeId)
        voteRec.set('voter', userId)
        voteRec.set('vote', vote)
        voteRec.set('comment', comment)
        $app.save(voteRec)
      }

      // Auditoria
      try {
        var auditCol = $app.findCollectionByNameOrId('change_audit_logs')
        var log = new Record(auditCol)
        log.set('change', changeId)
        log.set('user', userId)
        log.set('action', 'Voto no Comitê Interno: ' + vote)
        log.set('field', 'committee_vote')
        log.set('old_value', existing ? 'Voto anterior' : '')
        log.set('new_value', vote)
        $app.save(log)
      } catch (_) {}

      // Conta votos: maioria simples dos membros do comitê decide
      var totalMembers = memberIds.length
      var approvedCount = 0
      var refusedCount = 0
      var votes = []
      try {
        votes = $app.findRecordsByFilter(
          'change_committee_votes',
          'change = "' + changeId + '"',
          '',
          100,
          0,
        )
      } catch (_) {}
      for (var v = 0; v < votes.length; v++) {
        if (votes[v].getString('vote') === 'Aprovado') approvedCount++
        else refusedCount++
      }

      var finalResult = ''
      var needed = Math.floor(totalMembers / 2) + 1
      if (approvedCount >= needed) finalResult = 'Aprovada'
      else if (refusedCount >= needed) finalResult = 'Recusada'

      if (finalResult === 'Aprovada' || finalResult === 'Recusada') {
        change.set('approval_status', finalResult)
        change.set('status', finalResult)
        change.set(
          'committee_decision',
          'Comitê Interno: ' + finalResult + ' (' + approvedCount + ' x ' + refusedCount + ')',
        )
        if (finalResult === 'Aprovada') {
          change.set('approved_by', userId)
          change.set('approved_at', new Date().toISOString())
        }
        $app.save(change)
      }

      // Notifica solicitante quando a votação se encerra
      if (finalResult) {
        var requesterId = change.getString('requester')
        if (requesterId) {
          try {
            var notifCol = $app.findCollectionByNameOrId('notifications')
            var notif = new Record(notifCol)
            notif.set('user', requesterId)
            notif.set('title', 'Votação do Comitê Interno encerrada')
            notif.set(
              'message',
              'Mudança #' +
                change.getString('number') +
                ' foi ' +
                finalResult.toLowerCase() +
                ' pelo Comitê Interno (' +
                approvedCount +
                ' aprovações x ' +
                refusedCount +
                ' rejeições).',
            )
            notif.set('type', 'Aprovação')
            notif.set('read', false)
            $app.save(notif)
          } catch (_) {}
        }
      }

      return e.json(200, {
        success: true,
        vote: vote,
        result: finalResult || 'Pendente',
        approved: approvedCount,
        refused: refusedCount,
        total_members: totalMembers,
        status: change.getString('status'),
      })
    } catch (err) {
      $app.logger().error('change_committee_vote error', 'error', err.message)
      return e.internalServerError(err.message)
    }
  },
  $apis.requireAuth(),
)
