// Endpoint de REGISTRO DE VISUALIZAÇÃO do chamado ("Quem viu o chamado").
// Chamado automaticamente pelo frontend quando alguém abre a ficha do chamado
// (TicketDetail, variant="page" e "panel" — cobre página, Tela Dividida e fila).
//
// Semântica:
// - Cada usuário tem NO MÁXIMO UM registro por chamado (índice único
//   ticket+user da migração 0577): a primeira abertura cria a linha com
//   first_viewed_at e last_viewed_at; aberturas seguintes ATUALIZAM
//   last_viewed_at (nunca criam linha nova).
// - "Mesma visita": se o mesmo usuário já registrou visualização há MENOS de
//   5 minutos (janela de sessão), last_viewed_at NÃO é atualizado — reabrir
//   o mesmo chamado em sequência não conta como nova visualização.
// - Leitura (getTicketViewers) é pública para qualquer usuário autenticado
//   que consiga abrir a ficha (list/view rule da coleção). Registrar a
//   própria visualização não exige permissão; a SEÇÃO "Quem viu" na ficha é
//   gated pela permissão 'ticket_viewers' (dupla barreira: frontend esconde
//   a seção, e este endpoint devolve a lista SOMENTE para quem tem a
//   permissão concedida no perfil ou é admin).
//
// Regras do JSVM: helpers 100% inline neste callback (hooks têm escopo
// próprio — helpers globais de outros arquivos só via globalThis com guard).
routerAdd(
  'POST',
  '/backend/v1/tickets/{id}/view',
  (e) => {
    var id = e.request.pathValue('id')
    var userId = e.auth ? e.auth.id : ''
    if (!userId) return e.unauthorizedError('Autenticação obrigatória')

    // ---------- Ticket existe? ----------
    try {
      $app.findRecordById('tickets', id)
    } catch (_) {
      return e.notFoundError('Chamado não encontrado')
    }

    var nowIso = new Date().toISOString()
    var nowMs = new Date(nowIso).getTime()
    // Janela de "mesma visita": visualizações com menos de 5 min de
    // diferença do registro existente não contam como nova.
    var SAME_VISIT_WINDOW_MS = 5 * 60 * 1000

    // ---------- Upsert (um registro por chamado+usuário) ----------
    var existing = null
    try {
      var rows = $app.findRecordsByFilter(
        'ticket_views',
        'ticket = "' + id + '" && user = "' + userId + '"',
        '',
        1,
        0,
      )
      if (rows.length > 0) existing = rows[0]
    } catch (_) {}

    if (existing) {
      var lastStr = existing.getString('last_viewed_at') || existing.getString('viewed_at')
      var lastMs = lastStr ? new Date(lastStr).getTime() : 0
      var sameVisit = !isNaN(lastMs) && lastMs > 0 && nowMs - lastMs < SAME_VISIT_WINDOW_MS
      if (sameVisit) {
        // Mesma visita em sequência: NÃO conta nova visualização.
        return e.json(200, {
          success: true,
          same_visit: true,
          first_viewed_at: existing.getString('first_viewed_at') || lastStr,
          last_viewed_at: lastStr,
        })
      }
      existing.set('last_viewed_at', nowIso)
      if (!existing.getString('first_viewed_at')) {
        existing.set('first_viewed_at', existing.getString('viewed_at') || lastStr || nowIso)
      }
      $app.save(existing)
      return e.json(200, {
        success: true,
        same_visit: false,
        first_viewed_at: existing.getString('first_viewed_at'),
        last_viewed_at: nowIso,
      })
    }

    // Primeira visualização deste usuário neste chamado.
    var viewsCol
    try {
      viewsCol = $app.findCollectionByNameOrId('ticket_views')
    } catch (_) {
      return e.json(500, { error: 'Coleção de visualizações indisponível' })
    }
    var rec = new Record(viewsCol)
    rec.set('ticket', id)
    rec.set('user', userId)
    rec.set('first_viewed_at', nowIso)
    rec.set('last_viewed_at', nowIso)
    rec.set('viewed_at', nowIso)
    try {
      $app.save(rec)
    } catch (saveErr) {
      // Corrida benigna: outro request do mesmo usuário criou a linha primeiro
      // (índice único). Trata como visualização já registrada.
      $app.logger().warn('ticket_view: concurrent insert ignored', 'error', saveErr.message)
      return e.json(200, {
        success: true,
        same_visit: true,
        first_viewed_at: nowIso,
        last_viewed_at: nowIso,
      })
    }

    return e.json(200, {
      success: true,
      same_visit: false,
      first_viewed_at: nowIso,
      last_viewed_at: nowIso,
    })
  },
  $apis.requireAuth(),
)

// ---------- Leitura da lista "Quem viu" (gated por permissão) ----------
routerAdd(
  'GET',
  '/backend/v1/tickets/{id}/viewers',
  (e) => {
    var id = e.request.pathValue('id')
    var userId = e.auth ? e.auth.id : ''
    if (!userId) return e.unauthorizedError('Autenticação obrigatória')

    // Dupla barreira (server-side): admin OU item 'ticket_viewers' do módulo
    // 'tickets' concedido no perfil.
    var canView = e.auth.getString('role') === 'admin'
    if (!canView) {
      try {
        var profId = e.auth.getString('profile_id')
        if (profId) {
          var permRows = $app.findRecordsByFilter(
            'profile_permissions',
            'profile = "' + profId + '" && item_key = "ticket_viewers" && granted = true',
            '',
            1,
            0,
          )
          canView = permRows.length > 0
        }
      } catch (_) {}
    }
    if (!canView) {
      return e.forbiddenError('Sem permissão para ver quem visualizou o chamado')
    }

    var viewers = []
    try {
      var rows = $app.findRecordsByFilter(
        'ticket_views',
        'ticket = "' + id + '"',
        '-last_viewed_at',
        0,
        0,
      )
      for (var i = 0; i < rows.length; i++) {
        var v = rows[i]
        var uid = v.getString('user')
        var name = ''
        var email = ''
        var role = ''
        var avatar = ''
        try {
          var u = $app.findRecordById('users', uid)
          name = u.getString('name') || u.getString('email') || 'Usuário'
          email = u.getString('email')
          role = u.getString('role')
          avatar = u.getString('avatar')
        } catch (_) {
          name = 'Usuário'
        }
        var firstStr = v.getString('first_viewed_at') || v.getString('viewed_at')
        var lastStr = v.getString('last_viewed_at') || firstStr
        viewers.push({
          user_id: uid,
          name: name,
          email: email,
          role: role,
          avatar: avatar,
          first_viewed_at: firstStr,
          last_viewed_at: lastStr,
        })
      }
    } catch (qErr) {
      $app.logger().error('ticket_viewers: query failed', 'error', qErr.message)
      return e.json(500, { error: 'Falha ao carregar visualizações' })
    }

    return e.json(200, { success: true, viewers: viewers })
  },
  $apis.requireAuth(),
)
