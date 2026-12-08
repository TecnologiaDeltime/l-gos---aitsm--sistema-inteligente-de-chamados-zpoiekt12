// ============================================================================
// A9_period_closing.js — Fechamento de Período (LÓGOS AITSM)
//
// Coleções (migration 0671):
//   period_closings  — um fechamento por data de corte (cutoff_date)
//   period_closing_approvals — aceite da qualidade por (closing, operator)
//
// IMPORTANTE (runtime Goja/PocketBase): cada callback (rota ou onRecord*)
// roda numa POOL DE VM SEPARADA — nada de funções top-level ou globalThis.
// TODA a lógica vive INLINE dentro de cada callback (padrão A2).
//
// Rotas:
//   GET  /backend/v1/period-closing/guard      → data de corte vigente (bloqueio)
//   POST /backend/v1/period-closing/start      → dispara fechamento (Admin/Qualidade)
//   GET  /backend/v1/period-closing/current    → fechamento + métricas + aceites
//   GET  /backend/v1/period-closing/list       → histórico de fechamentos
//   POST /backend/v1/period-closing/{id}/reopen          → só antes do aceite
//   POST /backend/v1/period-closing/{id}/approve-operator → aceite por operador
//   GET  /backend/v1/period-closing/my-report  → relatório individual (usuário PB)
//   GET  /backend/v1/period-closing/my-portal-report → relatório individual via
//       token de sessão do Portal Colaborador (padrão A2, sem $apis.requireAuth)
// ============================================================================

// ---------- Guard público (data mínima de lançamento) ----------
routerAdd('GET', '/backend/v1/period-closing/guard', (e) => {
  var blockedBefore = null
  var closingId = null
  var status = null
  try {
    var today = new Date().toLocaleString('en-US', { timeZone: 'America/Sao_Paulo' })
    var mp = today.match(/(\d+)\/(\d+)\/(\d+)/)
    var todayIso = ''
    if (mp) {
      var mm = mp[1]
      var dd = mp[2]
      var yy = mp[3]
      if (mm.length < 2) mm = '0' + mm
      if (dd.length < 2) dd = '0' + dd
      todayIso = yy + '-' + mm + '-' + dd
    } else {
      todayIso = new Date().toISOString().substring(0, 10)
    }
    var rows = $app.findRecordsByFilter(
      'period_closings',
      'cutoff_date <= "' + todayIso + '" && status != "Reaberto"',
      '-cutoff_date',
      1,
      0,
    )
    if (rows.length > 0) {
      blockedBefore = rows[0].getString('cutoff_date')
      closingId = rows[0].id
      status = rows[0].getString('status')
    }
  } catch (err) {
    $app.logger().error('period-closing/guard', 'error', String(err && err.message))
  }
  return e.json(200, { blocked_before: blockedBefore, closing_id: closingId, status: status })
})

// ---------- Disparo do fechamento (Admin + Qualidade: period_closing_manage) ----------
routerAdd(
  'POST',
  '/backend/v1/period-closing/start',
  (e) => {
    var auth = e.auth
    if (!auth) return e.unauthorizedError('Autenticação obrigatória')

    var canManage = false
    if (auth.getString('role') === 'admin') {
      canManage = true
    } else {
      try {
        var profId = auth.getString('profile_id')
        if (profId) {
          var perms = $app.findRecordsByFilter(
            'profile_permissions',
            'profile = "' +
              profId +
              '" && granted = true && module_key = "reports" && item_key = "period_closing_manage"',
            '',
            1,
            0,
          )
          canManage = perms.length > 0
        }
      } catch (_) {
        canManage = false
      }
    }
    if (!canManage) {
      return e.forbiddenError('Sem permissão para disparar o fechamento de período')
    }

    var body = e.requestInfo().body || {}
    var cutoff = String(body.cutoff_date || '').trim()
    if (!/^\d{4}-\d{2}-\d{2}$/.test(cutoff)) {
      return e.badRequestError('Informe a data de corte no formato AAAA-MM-DD')
    }

    // hoje em America/Sao_Paulo
    var todayIso
    try {
      var s = new Date().toLocaleString('en-US', { timeZone: 'America/Sao_Paulo' })
      var pp = s.match(/(\d+)\/(\d+)\/(\d+)/)
      var m1 = pp[1]
      var d1 = pp[2]
      var y1 = pp[3]
      if (m1.length < 2) m1 = '0' + m1
      if (d1.length < 2) d1 = '0' + d1
      todayIso = y1 + '-' + m1 + '-' + d1
    } catch (_) {
      todayIso = new Date().toISOString().substring(0, 10)
    }
    if (cutoff >= todayIso) {
      return e.badRequestError('A data de corte deve ser anterior a hoje (' + todayIso + ').')
    }

    // Já existe fechamento com esta data de corte?
    var existing = null
    try {
      existing = $app.findFirstRecordByFilter('period_closings', 'cutoff_date = "' + cutoff + '"')
    } catch (_) {
      existing = null
    }
    if (existing) {
      return e.json(409, {
        error: 'Já existe um fechamento com a data de corte ' + cutoff + '.',
        closing_id: existing.id,
      })
    }

    // Não pode haver fechamento em aberto (não aceito) anterior — conclua/reabra antes.
    var openPrev = $app.findRecordsByFilter(
      'period_closings',
      'cutoff_date < "' + cutoff + '" && status = "Aberto"',
      '-cutoff_date',
      1,
      0,
    )
    if (openPrev.length > 0) {
      return e.json(409, {
        error:
          'Já existe um fechamento em aberto (corte ' +
          openPrev[0].getString('cutoff_date') +
          '). Conclua o aceite da qualidade ou reabra antes de disparar outro.',
      })
    }

    // Operadores ativos (required_operators = quem precisa dar aceite)
    var operatorIds = []
    try {
      var ops = $app.findRecordsByFilter(
        'users',
        'active = true && role != "cliente_gestor" && role != "cliente_solicitante" && role != "auditor"',
        '',
        0,
        0,
      )
      for (var oi = 0; oi < ops.length; oi++) {
        operatorIds.push(ops[oi].id)
      }
    } catch (err) {
      $app.logger().error('period-closing/start operators', 'error', String(err && err.message))
    }

    var col = $app.findCollectionByNameOrId('period_closings')
    var rec = new Record(col)
    rec.set('cutoff_date', cutoff)
    rec.set('status', 'Aberto')
    rec.set('required_operators', JSON.stringify(operatorIds))
    rec.set('period_ym', cutoff.substring(0, 7))
    rec.set('started_by', auth.id)
    rec.set('started_by_name', auth.getString('name'))
    rec.set('started_at', new Date().toISOString())
    try {
      $app.save(rec)
    } catch (err) {
      $app.logger().error('period-closing/start save', 'error', String(err && err.message))
      return e.json(500, { error: 'Erro ao criar o fechamento: ' + (err && err.message) })
    }
    return e.json(200, {
      success: true,
      closing: {
        id: rec.id,
        cutoff_date: cutoff,
        status: rec.getString('status'),
        period_ym: rec.getString('period_ym'),
      },
    })
  },
  $apis.requireAuth(),
)

// ---------- Consulta do fechamento vigente + métricas + aceites ----------
routerAdd(
  'GET',
  '/backend/v1/period-closing/current',
  (e) => {
    var auth = e.auth
    if (!auth) return e.unauthorizedError('Autenticação obrigatória')

    // permissão: period_closing_manage || period_closing_report
    var canSee = false
    if (auth.getString('role') === 'admin') {
      canSee = true
    } else {
      try {
        var profId = auth.getString('profile_id')
        if (profId) {
          var perms = $app.findRecordsByFilter(
            'profile_permissions',
            'profile = "' +
              profId +
              '" && granted = true && module_key = "reports" && (item_key = "period_closing_manage" || item_key = "period_closing_report")',
            '',
            1,
            0,
          )
          canSee = perms.length > 0
        }
      } catch (_) {
        canSee = false
      }
    }
    if (!canSee) {
      return e.forbiddenError('Sem permissão para consultar o fechamento de período')
    }

    // fechamento vigente
    var todayIso
    try {
      var s0 = new Date().toLocaleString('en-US', { timeZone: 'America/Sao_Paulo' })
      var p0 = s0.match(/(\d+)\/(\d+)\/(\d+)/)
      var m0 = p0[1]
      var d0 = p0[2]
      var y0 = p0[3]
      if (m0.length < 2) m0 = '0' + m0
      if (d0.length < 2) d0 = '0' + d0
      todayIso = y0 + '-' + m0 + '-' + d0
    } catch (_) {
      todayIso = new Date().toISOString().substring(0, 10)
    }
    var actives = $app.findRecordsByFilter(
      'period_closings',
      'cutoff_date <= "' + todayIso + '" && status != "Reaberto"',
      '-cutoff_date',
      1,
      0,
    )
    if (actives.length === 0) {
      return e.json(200, { closing: null, operator_metrics: [], approvals: [] })
    }
    var rec = actives[0]
    var closingId = rec.id
    var cutoff = rec.getString('cutoff_date')
    var ym = cutoff.substring(0, 7)
    var periodStart = ym + '-01 00:00:00.000Z'
    var cutoffIso = cutoff + ' 00:00:00.000Z'
    // mês anterior
    var py = parseInt(ym.substring(0, 4), 10)
    var pm = parseInt(ym.substring(5, 7), 10) - 1
    if (pm < 1) {
      pm = 12
      py -= 1
    }
    var prevYm = py + '-' + (pm < 10 ? '0' + pm : pm)
    var prevStart = prevYm + '-01 00:00:00.000Z'
    var prevEnd = cutoffIso

    var operatorMetrics = []
    var operatorNames = {}
    var operatorEmails = {}
    try {
      var opsAll = $app.findRecordsByFilter('users', 'id != ""', '', 0, 0)
      for (var nI = 0; nI < opsAll.length; nI++) {
        operatorNames[opsAll[nI].id] = opsAll[nI].getString('name')
        operatorEmails[opsAll[nI].id] = opsAll[nI].getString('email')
      }
    } catch (_) {}

    var operators = {}
    function bucket(opId) {
      if (!operators[opId]) {
        operators[opId] = {
          operator: opId,
          operator_name: operatorNames[opId] || opId,
          operator_email: operatorEmails[opId] || '',
          current: {
            worked_hours: 0,
            log_hours: 0,
            project_hours: 0,
            project_count: 0,
            corrected_hours: 0,
            deleted_hours: 0,
          },
          previous: {
            worked_hours: 0,
            log_hours: 0,
            project_hours: 0,
            project_count: 0,
            corrected_hours: 0,
            deleted_hours: 0,
          },
        }
      }
      return operators[opId]
    }

    // 1. Horas trabalhadas (ciclos do operador: tickets.operator_worked_seconds, updated no período)
    try {
      var tkts = $app.findRecordsByFilter(
        'tickets',
        'operator_worked_seconds > 0 && updated >= "' +
          periodStart +
          '" && updated < "' +
          cutoffIso +
          '"',
        '',
        0,
        0,
      )
      for (var tI = 0; tI < tkts.length; tI++) {
        var t = tkts[tI]
        var opId = t.getString('operator_cycle_user') || t.getString('assigned_to')
        if (!opId) continue
        var sec = t.getInt('operator_worked_seconds') || 0
        if (sec <= 0) continue
        bucket(opId).current.worked_hours += sec / 3600
      }
    } catch (err) {
      $app.logger().error('period-closing/current tickets', 'error', String(err && err.message))
    }

    // 2. Horas de log (ticket_interactions.duration_minutes)
    try {
      var inters = $app.findRecordsByFilter(
        'ticket_interactions',
        'duration_minutes > 0 && created >= "' + periodStart + '" && created < "' + cutoffIso + '"',
        '',
        0,
        0,
      )
      for (var iI = 0; iI < inters.length; iI++) {
        var it = inters[iI]
        var author = it.getString('author')
        if (!author) continue
        var mins = it.getFloat('duration_minutes') || 0
        if (mins > 0) bucket(author).current.log_hours += mins / 60
      }
    } catch (err) {
      $app
        .logger()
        .error('period-closing/current interactions', 'error', String(err && err.message))
    }

    // 3. Horas em projetos + nº de projetos distintos
    var curProjectSet = {}
    try {
      var plogs = $app.findRecordsByFilter(
        'project_work_logs',
        'logged_at >= "' + periodStart + '" && logged_at < "' + cutoffIso + '"',
        '',
        0,
        0,
      )
      for (var pI = 0; pI < plogs.length; pI++) {
        var pl = plogs[pI]
        var u = pl.getString('user')
        if (!u) continue
        var b = bucket(u)
        b.current.project_hours += (pl.getFloat('duration_seconds') || 0) / 3600
        if (!curProjectSet[u]) curProjectSet[u] = {}
        curProjectSet[u][pl.getString('project')] = true
      }
    } catch (err) {
      $app
        .logger()
        .error('period-closing/current project logs', 'error', String(err && err.message))
    }
    for (var ck in curProjectSet) {
      if (curProjectSet.hasOwnProperty(ck)) {
        var cnt = 0
        for (var pid in curProjectSet[ck]) {
          if (curProjectSet[ck].hasOwnProperty(pid)) cnt++
        }
        bucket(ck).current.project_count = cnt
      }
    }

    // 4. Horas corrigidas/excluídas pela qualidade (audit_logs)
    try {
      var audits = $app.findRecordsByFilter(
        'audit_logs',
        'created >= "' + periodStart + '" && created < "' + cutoffIso + '"',
        '',
        0,
        0,
      )
      for (var aI = 0; aI < audits.length; aI++) {
        var au = audits[aI]
        var action = String(au.getString('action') || '')
        var isCorrection = false
        var isDeletion = false
        if (
          action.indexOf('horas trabalhadas') !== -1 ||
          action.indexOf('horas de acompanhamento') !== -1
        )
          isCorrection = true
        if (
          action.indexOf('Exclusão') !== -1 &&
          (action.indexOf('interação') !== -1 || action.indexOf('horas') !== -1)
        )
          isDeletion = true
        if (!isCorrection && !isDeletion) continue

        var meta = null
        try {
          var rawNew = au.get('new_values')
          if (rawNew !== undefined && rawNew !== null && rawNew !== '') {
            meta = typeof rawNew === 'object' ? rawNew : JSON.parse(String(rawNew))
          }
        } catch (_) {
          meta = null
        }
        var oldMeta = null
        try {
          var rawOld = au.get('old_values')
          if (rawOld !== undefined && rawOld !== null && rawOld !== '') {
            oldMeta = typeof rawOld === 'object' ? rawOld : JSON.parse(String(rawOld))
          }
        } catch (_) {
          oldMeta = null
        }

        // resolve o operador dono da hora
        var targetOp = ''
        var entityId = au.getString('entity_id')
        if (action.indexOf('horas trabalhadas') !== -1 && entityId) {
          try {
            var tk = $app.findRecordById('tickets', entityId)
            targetOp = tk.getString('operator_cycle_user') || tk.getString('assigned_to')
          } catch (_) {
            targetOp = ''
          }
        } else if (entityId) {
          try {
            var inter = $app.findRecordById('ticket_interactions', entityId)
            targetOp = inter.getString('author')
          } catch (_) {
            targetOp = ''
          }
        }
        if (!targetOp) targetOp = au.getString('user') || ''
        if (!targetOp) continue

        var deltaHours = 0
        var oldDur = Number((oldMeta && oldMeta.duration_minutes) || 0)
        var newDur = Number((meta && meta.duration_minutes) || 0)
        var oldSec = Number((oldMeta && oldMeta.operator_worked_seconds) || 0)
        var newSec = Number((meta && meta.operator_worked_seconds) || 0)
        if (oldDur || newDur) deltaHours = Math.abs(newDur - oldDur) / 60
        else if (oldSec || newSec) deltaHours = Math.abs(newSec - oldSec) / 3600

        var b2 = bucket(targetOp)
        if (isDeletion) b2.current.deleted_hours += deltaHours
        else b2.current.corrected_hours += deltaHours
      }
    } catch (err) {
      $app.logger().error('period-closing/current audit', 'error', String(err && err.message))
    }

    // 5. Período anterior (comparativo)
    try {
      var prevTkts = $app.findRecordsByFilter(
        'tickets',
        'operator_worked_seconds > 0 && updated >= "' +
          prevStart +
          '" && updated < "' +
          prevEnd +
          '"',
        '',
        0,
        0,
      )
      for (var ptI = 0; ptI < prevTkts.length; ptI++) {
        var ptk = prevTkts[ptI]
        var popId = ptk.getString('operator_cycle_user') || ptk.getString('assigned_to')
        if (!popId) continue
        var pSec = ptk.getInt('operator_worked_seconds') || 0
        if (pSec > 0) bucket(popId).previous.worked_hours += pSec / 3600
      }

      var prevInters = $app.findRecordsByFilter(
        'ticket_interactions',
        'duration_minutes > 0 && created >= "' + prevStart + '" && created < "' + prevEnd + '"',
        '',
        0,
        0,
      )
      for (var piI = 0; piI < prevInters.length; piI++) {
        var pit = prevInters[piI]
        var pAuthor = pit.getString('author')
        if (!pAuthor) continue
        var pMins = pit.getFloat('duration_minutes') || 0
        if (pMins > 0) bucket(pAuthor).previous.log_hours += pMins / 60
      }

      var prevProj = $app.findRecordsByFilter(
        'project_work_logs',
        'logged_at >= "' + prevStart + '" && logged_at < "' + prevEnd + '"',
        '',
        0,
        0,
      )
      var prevProjSet = {}
      for (var pjI = 0; pjI < prevProj.length; pjI++) {
        var ppl = prevProj[pjI]
        var pu = ppl.getString('user')
        if (!pu) continue
        bucket(pu).previous.project_hours += (ppl.getFloat('duration_seconds') || 0) / 3600
        if (!prevProjSet[pu]) prevProjSet[pu] = {}
        prevProjSet[pu][ppl.getString('project')] = true
      }
      for (var pk in prevProjSet) {
        if (prevProjSet.hasOwnProperty(pk)) {
          var c2 = 0
          for (var p2 in prevProjSet[pk]) {
            if (prevProjSet[pk].hasOwnProperty(p2)) c2++
          }
          bucket(pk).previous.project_count = c2
        }
      }
    } catch (err) {
      $app.logger().error('period-closing/current previous', 'error', String(err && err.message))
    }

    for (var fin in operators) {
      if (operators.hasOwnProperty(fin)) {
        operatorMetrics.push(operators[fin])
      }
    }
    operatorMetrics.sort(function (x, y) {
      return y.current.worked_hours - x.current.worked_hours
    })

    // aceites existentes
    var approvals = []
    try {
      var apRows = $app.findRecordsByFilter(
        'period_closing_approvals',
        'closing = "' + closingId + '"',
        '-approved_at',
        0,
        0,
      )
      for (var apI = 0; apI < apRows.length; apI++) {
        var ar = apRows[apI]
        approvals.push({
          id: ar.id,
          operator: ar.getString('operator'),
          operator_name:
            ar.getString('operator_name') ||
            operatorNames[ar.getString('operator')] ||
            ar.getString('operator'),
          approved: ar.getBool('approved'),
          approved_by: ar.getString('approved_by'),
          approved_by_name: ar.getString('approved_by_name'),
          approved_at: ar.getString('approved_at'),
          notes: ar.getString('notes'),
        })
      }
    } catch (_) {}

    return e.json(200, {
      closing: {
        id: rec.id,
        cutoff_date: cutoff,
        status: rec.getString('status'),
        period_ym: rec.getString('period_ym'),
        started_by_name: rec.getString('started_by_name'),
        started_at: rec.getString('started_at'),
        accepted_by_name: rec.getString('accepted_by_name'),
        accepted_at: rec.getString('accepted_at'),
        reopened_by_name: rec.getString('reopened_by_name'),
        reopened_at: rec.getString('reopened_at'),
        required_operators: (() => {
          try {
            var raw = rec.get('required_operators')
            if (raw === undefined || raw === null || raw === '') return []
            if (typeof raw === 'object') return raw
            return JSON.parse(String(raw))
          } catch (_) {
            return []
          }
        })(),
      },
      operator_metrics: operatorMetrics,
      approvals: approvals,
    })
  },
  $apis.requireAuth(),
)

// ---------- Histórico de fechamentos ----------
routerAdd(
  'GET',
  '/backend/v1/period-closing/list',
  (e) => {
    var auth = e.auth
    if (!auth) return e.unauthorizedError('Autenticação obrigatória')
    var canSee = false
    if (auth.getString('role') === 'admin') {
      canSee = true
    } else {
      try {
        var profId = auth.getString('profile_id')
        if (profId) {
          var perms = $app.findRecordsByFilter(
            'profile_permissions',
            'profile = "' +
              profId +
              '" && granted = true && module_key = "reports" && (item_key = "period_closing_manage" || item_key = "period_closing_report")',
            '',
            1,
            0,
          )
          canSee = perms.length > 0
        }
      } catch (_) {
        canSee = false
      }
    }
    if (!canSee) return e.forbiddenError('Sem permissão para consultar fechamentos')
    var rows = $app.findRecordsByFilter('period_closings', 'id != ""', '-cutoff_date', 100, 0)
    var out = []
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i]
      out.push({
        id: r.id,
        cutoff_date: r.getString('cutoff_date'),
        status: r.getString('status'),
        period_ym: r.getString('period_ym'),
        started_by_name: r.getString('started_by_name'),
        started_at: r.getString('started_at'),
        accepted_at: r.getString('accepted_at'),
      })
    }
    return e.json(200, { closings: out })
  },
  $apis.requireAuth(),
)

// ---------- Reabertura: só quando NENHUM aceite da qualidade foi dado ----------
routerAdd(
  'POST',
  '/backend/v1/period-closing/{id}/reopen',
  (e) => {
    var auth = e.auth
    if (!auth) return e.unauthorizedError('Autenticação obrigatória')
    var canManage = false
    if (auth.getString('role') === 'admin') {
      canManage = true
    } else {
      try {
        var profId = auth.getString('profile_id')
        if (profId) {
          var perms = $app.findRecordsByFilter(
            'profile_permissions',
            'profile = "' +
              profId +
              '" && granted = true && module_key = "reports" && item_key = "period_closing_manage"',
            '',
            1,
            0,
          )
          canManage = perms.length > 0
        }
      } catch (_) {
        canManage = false
      }
    }
    if (!canManage) return e.forbiddenError('Sem permissão para reabrir o fechamento de período')

    var id = e.request.pathValue('id')
    var rec
    try {
      rec = $app.findRecordById('period_closings', id)
    } catch (_) {
      return e.notFoundError('Fechamento não encontrado')
    }
    if (rec.getString('status') === 'Aceito') {
      return e.json(409, {
        error:
          'O aceite da qualidade já foi dado — este período está fechado definitivamente e não pode ser reaberto.',
      })
    }
    var approvals = $app.findRecordsByFilter(
      'period_closing_approvals',
      'closing = "' + id + '" && approved = true',
      '',
      1,
      0,
    )
    if (approvals.length > 0) {
      return e.json(409, {
        error: 'Já há aceite da qualidade neste fechamento — a reabertura não é mais permitida.',
      })
    }
    rec.set('status', 'Reaberto')
    rec.set('reopened_by', auth.id)
    rec.set('reopened_by_name', auth.getString('name'))
    rec.set('reopened_at', new Date().toISOString())
    try {
      $app.save(rec)
    } catch (err) {
      return e.json(500, { error: 'Erro ao reabrir o fechamento: ' + (err && err.message) })
    }
    return e.json(200, { success: true, closing: { id: rec.id, status: rec.getString('status') } })
  },
  $apis.requireAuth(),
)

// ---------- Aceite da qualidade por operador ----------
routerAdd(
  'POST',
  '/backend/v1/period-closing/{id}/approve-operator',
  (e) => {
    var auth = e.auth
    if (!auth) return e.unauthorizedError('Autenticação obrigatória')
    var canApprove = false
    if (auth.getString('role') === 'admin') {
      canApprove = true
    } else {
      try {
        var profId = auth.getString('profile_id')
        if (profId) {
          var perms = $app.findRecordsByFilter(
            'profile_permissions',
            'profile = "' +
              profId +
              '" && granted = true && module_key = "reports" && item_key = "period_closing_approve"',
            '',
            1,
            0,
          )
          canApprove = perms.length > 0
        }
      } catch (_) {
        canApprove = false
      }
    }
    if (!canApprove) return e.forbiddenError('Sem permissão para dar o aceite da qualidade')

    var id = e.request.pathValue('id')
    var rec
    try {
      rec = $app.findRecordById('period_closings', id)
    } catch (_) {
      return e.notFoundError('Fechamento não encontrado')
    }
    if (rec.getString('status') === 'Aceito') {
      return e.json(409, { error: 'O aceite do período já foi dado — não é possível alterá-lo.' })
    }
    var body = e.requestInfo().body || {}
    var operatorId = String(body.operator || '').trim()
    var approved = body.approved !== false
    if (!operatorId) return e.badRequestError('Informe o operador')

    // resolve nome/e-mail do operador
    var opName = ''
    var opEmail = ''
    try {
      var opRec = $app.findRecordById('users', operatorId)
      opName = opRec.getString('name')
      opEmail = opRec.getString('email')
    } catch (_) {}

    var existing = null
    try {
      existing = $app.findFirstRecordByFilter(
        'period_closing_approvals',
        'closing = "' + id + '" && operator = "' + operatorId + '"',
      )
    } catch (_) {
      existing = null
    }

    var approvalRec
    var col = $app.findCollectionByNameOrId('period_closing_approvals')
    if (existing) {
      approvalRec = existing
    } else {
      approvalRec = new Record(col)
      approvalRec.set('closing', id)
      approvalRec.set('operator', operatorId)
      approvalRec.set('operator_name', opName)
      approvalRec.set('operator_email', opEmail)
    }
    approvalRec.set('operator_name', opName)
    approvalRec.set('operator_email', opEmail)
    approvalRec.set('approved', !!approved)
    approvalRec.set('approved_by', auth.id)
    approvalRec.set('approved_by_name', auth.getString('name'))
    approvalRec.set('approved_at', new Date().toISOString())
    approvalRec.set('notes', String(body.notes || ''))
    try {
      $app.save(approvalRec)
    } catch (err) {
      return e.json(500, { error: 'Erro ao registrar o aceite: ' + (err && err.message) })
    }

    // Aceite do período: quando TODOS os operadores requeridos estiverem OK,
    // o período fecha de vez (reabertura deixa de ser permitida).
    var closingStatus = rec.getString('status')
    if (approved) {
      var allOk = true
      var required = []
      try {
        var rawReq = rec.get('required_operators')
        if (rawReq !== undefined && rawReq !== null && rawReq !== '') {
          required = typeof rawReq === 'object' ? rawReq : JSON.parse(String(rawReq))
        }
      } catch (_) {
        required = []
      }
      var approvedSet = {}
      var apRows = $app.findRecordsByFilter(
        'period_closing_approvals',
        'closing = "' + id + '" && approved = true',
        '',
        0,
        0,
      )
      for (var ai = 0; ai < apRows.length; ai++) {
        approvedSet[apRows[ai].getString('operator')] = true
      }
      var hasAny = false
      for (var ri = 0; ri < required.length; ri++) {
        var rid = String(required[ri] || '')
        if (!rid) continue
        hasAny = true
        if (!approvedSet[rid]) {
          allOk = false
          break
        }
      }
      if (hasAny && allOk) {
        rec.set('status', 'Aceito')
        rec.set('accepted_by', auth.id)
        rec.set('accepted_by_name', auth.getString('name'))
        rec.set('accepted_at', new Date().toISOString())
        try {
          $app.save(rec)
          closingStatus = 'Aceito'
        } catch (err) {
          return e.json(500, { error: 'Erro ao fechar o período: ' + (err && err.message) })
        }
      }
    }
    return e.json(200, {
      success: true,
      approval: {
        id: approvalRec.id,
        operator: operatorId,
        operator_name: opName,
        approved: !!approved,
        approved_by_name: auth.getString('name'),
        approved_at: approvalRec.getString('approved_at'),
        notes: approvalRec.getString('notes'),
      },
      closing_status: closingStatus,
    })
  },
  $apis.requireAuth(),
)

// ---------- Portal Colaborador: relatório individual pós-aceite ----------
routerAdd(
  'GET',
  '/backend/v1/period-closing/my-report',
  (e) => {
    var auth = e.auth
    if (!auth) return e.unauthorizedError('Autenticação obrigatória')
    var operatorId = auth.id
    var approvedRows = $app.findRecordsByFilter(
      'period_closing_approvals',
      'operator = "' + operatorId + '" && approved = true',
      '-approved_at',
      1,
      0,
    )
    if (approvedRows.length === 0) {
      return e.json(200, { report: null })
    }
    var rec
    try {
      rec = $app.findRecordById('period_closings', approvedRows[0].getString('closing'))
    } catch (_) {
      return e.json(200, { report: null })
    }
    if (rec.getString('status') !== 'Aceito') {
      return e.json(200, { report: null })
    }
    var cutoff = rec.getString('cutoff_date')
    var ym = cutoff.substring(0, 7)
    var periodStart = ym + '-01 00:00:00.000Z'
    var cutoffIso = cutoff + ' 00:00:00.000Z'
    var py = parseInt(ym.substring(0, 4), 10)
    var pm = parseInt(ym.substring(5, 7), 10) - 1
    if (pm < 1) {
      pm = 12
      py -= 1
    }
    var prevYm = py + '-' + (pm < 10 ? '0' + pm : pm)
    var prevStart = prevYm + '-01 00:00:00.000Z'

    var myMetrics = {
      operator: operatorId,
      operator_name: auth.getString('name'),
      operator_email: auth.getString('email'),
      current: {
        worked_hours: 0,
        log_hours: 0,
        project_hours: 0,
        project_count: 0,
        corrected_hours: 0,
        deleted_hours: 0,
      },
      previous: {
        worked_hours: 0,
        log_hours: 0,
        project_hours: 0,
        project_count: 0,
        corrected_hours: 0,
        deleted_hours: 0,
      },
    }

    // Horas trabalhadas (ciclos)
    try {
      var tkts = $app.findRecordsByFilter(
        'tickets',
        'operator_worked_seconds > 0 && updated >= "' +
          periodStart +
          '" && updated < "' +
          cutoffIso +
          '" && operator_cycle_user = "' +
          operatorId +
          '"',
        '',
        0,
        0,
      )
      var sumWorked = 0
      for (var tI = 0; tI < tkts.length; tI++) {
        sumWorked += tkts[tI].getInt('operator_worked_seconds') || 0
      }
      var tkts2 = $app.findRecordsByFilter(
        'tickets',
        'operator_worked_seconds > 0 && updated >= "' +
          periodStart +
          '" && updated < "' +
          cutoffIso +
          '" && assigned_to = "' +
          operatorId +
          '" && (operator_cycle_user = "" || operator_cycle_user = null)',
        '',
        0,
        0,
      )
      for (var tJ = 0; tJ < tkts2.length; tJ++) {
        sumWorked += tkts2[tJ].getInt('operator_worked_seconds') || 0
      }
      myMetrics.current.worked_hours = sumWorked / 3600
    } catch (err) {
      $app.logger().error('period-closing/my-report tickets', 'error', String(err && err.message))
    }

    // Horas de log
    try {
      var inters = $app.findRecordsByFilter(
        'ticket_interactions',
        'duration_minutes > 0 && created >= "' +
          periodStart +
          '" && created < "' +
          cutoffIso +
          '" && author = "' +
          operatorId +
          '"',
        '',
        0,
        0,
      )
      var sumLog = 0
      for (var iI = 0; iI < inters.length; iI++) {
        sumLog += inters[iI].getFloat('duration_minutes') || 0
      }
      myMetrics.current.log_hours = sumLog / 60
    } catch (err) {
      $app
        .logger()
        .error('period-closing/my-report interactions', 'error', String(err && err.message))
    }

    // Projetos: horas + contagem distinta
    try {
      var plogs = $app.findRecordsByFilter(
        'project_work_logs',
        'logged_at >= "' +
          periodStart +
          '" && logged_at < "' +
          cutoffIso +
          '" && user = "' +
          operatorId +
          '"',
        '',
        0,
        0,
      )
      var projSet = {}
      var sumProj = 0
      for (var pI = 0; pI < plogs.length; pI++) {
        var pl = plogs[pI]
        sumProj += pl.getFloat('duration_seconds') || 0
        projSet[pl.getString('project')] = true
      }
      var cnt = 0
      for (var pk in projSet) {
        if (projSet.hasOwnProperty(pk)) cnt++
      }
      myMetrics.current.project_hours = sumProj / 3600
      myMetrics.current.project_count = cnt
    } catch (err) {
      $app
        .logger()
        .error('period-closing/my-report project logs', 'error', String(err && err.message))
    }

    // Correções/exclusões da qualidade que tocaram horas deste operador
    try {
      var audits = $app.findRecordsByFilter(
        'audit_logs',
        'created >= "' + periodStart + '" && created < "' + cutoffIso + '"',
        '',
        0,
        0,
      )
      for (var aI = 0; aI < audits.length; aI++) {
        var au = audits[aI]
        var action = String(au.getString('action') || '')
        var isCorrection = false
        var isDeletion = false
        if (
          action.indexOf('horas trabalhadas') !== -1 ||
          action.indexOf('horas de acompanhamento') !== -1
        )
          isCorrection = true
        if (
          action.indexOf('Exclusão') !== -1 &&
          (action.indexOf('interação') !== -1 || action.indexOf('horas') !== -1)
        )
          isDeletion = true
        if (!isCorrection && !isDeletion) continue

        var targetOp = ''
        var entityId = au.getString('entity_id')
        if (action.indexOf('horas trabalhadas') !== -1 && entityId) {
          try {
            var tk = $app.findRecordById('tickets', entityId)
            targetOp = tk.getString('operator_cycle_user') || tk.getString('assigned_to')
          } catch (_) {
            targetOp = ''
          }
        } else if (entityId) {
          try {
            var inter = $app.findRecordById('ticket_interactions', entityId)
            targetOp = inter.getString('author')
          } catch (_) {
            targetOp = ''
          }
        }
        if (!targetOp || targetOp !== operatorId) continue

        var meta = null
        var oldMeta = null
        try {
          var rawNew = au.get('new_values')
          if (rawNew !== undefined && rawNew !== null && rawNew !== '') {
            meta = typeof rawNew === 'object' ? rawNew : JSON.parse(String(rawNew))
          }
          var rawOld = au.get('old_values')
          if (rawOld !== undefined && rawOld !== null && rawOld !== '') {
            oldMeta = typeof rawOld === 'object' ? rawOld : JSON.parse(String(rawOld))
          }
        } catch (_) {
          meta = null
          oldMeta = null
        }
        var deltaHours = 0
        var oldDur = Number((oldMeta && oldMeta.duration_minutes) || 0)
        var newDur = Number((meta && meta.duration_minutes) || 0)
        var oldSec = Number((oldMeta && oldMeta.operator_worked_seconds) || 0)
        var newSec = Number((meta && meta.operator_worked_seconds) || 0)
        if (oldDur || newDur) deltaHours = Math.abs(newDur - oldDur) / 60
        else if (oldSec || newSec) deltaHours = Math.abs(newSec - oldSec) / 3600

        if (isDeletion) myMetrics.current.deleted_hours += deltaHours
        else myMetrics.current.corrected_hours += deltaHours
      }
    } catch (err) {
      $app.logger().error('period-closing/my-report audit', 'error', String(err && err.message))
    }

    // Período anterior (comparativo)
    try {
      var pTkts = $app.findRecordsByFilter(
        'tickets',
        'operator_worked_seconds > 0 && updated >= "' +
          prevStart +
          '" && updated < "' +
          cutoffIso +
          '" && operator_cycle_user = "' +
          operatorId +
          '"',
        '',
        0,
        0,
      )
      var pSum = 0
      for (var qI = 0; qI < pTkts.length; qI++) {
        pSum += pTkts[qI].getInt('operator_worked_seconds') || 0
      }
      var pTkts2 = $app.findRecordsByFilter(
        'tickets',
        'operator_worked_seconds > 0 && updated >= "' +
          prevStart +
          '" && updated < "' +
          cutoffIso +
          '" && assigned_to = "' +
          operatorId +
          '" && (operator_cycle_user = "" || operator_cycle_user = null)',
        '',
        0,
        0,
      )
      for (var qJ = 0; qJ < pTkts2.length; qJ++) {
        pSum += pTkts2[qJ].getInt('operator_worked_seconds') || 0
      }
      myMetrics.previous.worked_hours = pSum / 3600

      var pInters = $app.findRecordsByFilter(
        'ticket_interactions',
        'duration_minutes > 0 && created >= "' +
          prevStart +
          '" && created < "' +
          cutoffIso +
          '" && author = "' +
          operatorId +
          '"',
        '',
        0,
        0,
      )
      var pLog = 0
      for (var rI = 0; rI < pInters.length; rI++) {
        pLog += pInters[rI].getFloat('duration_minutes') || 0
      }
      myMetrics.previous.log_hours = pLog / 60

      var pLogs = $app.findRecordsByFilter(
        'project_work_logs',
        'logged_at >= "' +
          prevStart +
          '" && logged_at < "' +
          cutoffIso +
          '" && user = "' +
          operatorId +
          '"',
        '',
        0,
        0,
      )
      var pProjSet = {}
      var pProjSum = 0
      for (var sI = 0; sI < pLogs.length; sI++) {
        pProjSum += pLogs[sI].getFloat('duration_seconds') || 0
        pProjSet[pLogs[sI].getString('project')] = true
      }
      var pCnt = 0
      for (var sK in pProjSet) {
        if (pProjSet.hasOwnProperty(sK)) pCnt++
      }
      myMetrics.previous.project_hours = pProjSum / 3600
      myMetrics.previous.project_count = pCnt
    } catch (err) {
      $app.logger().error('period-closing/my-report previous', 'error', String(err && err.message))
    }

    return e.json(200, {
      report: {
        operator: operatorId,
        operator_name: auth.getString('name'),
        cutoff_date: cutoff,
        accepted_at: rec.getString('accepted_at'),
        period_ym: rec.getString('period_ym'),
        metrics: myMetrics.current,
        previous: myMetrics.previous,
      },
    })
  },
  $apis.requireAuth(),
)

// ---------- Portal Colaborador: relatório individual pós-aceite (token do portal) ----------
// A rota my-report usa $apis.requireAuth (usuário PocketBase), mas o Portal
// Colaborador autentica por token de portal_collaborators (padrão A2). Esta
// rota dedicada valida o token da sessão do portal e devolve SÓ o relatório
// do operador correspondente ao e-mail do colaborador — e somente depois do
// aceite da qualidade (status 'Aceito' no fechamento).
routerAdd('GET', '/backend/v1/period-closing/my-portal-report', (e) => {
  var token = e.request.url ? String(e.request.url.query().get('token') || '') : ''
  if (!token) return e.json(401, { error: 'Sessão inválida.' })
  var collab = null
  try {
    collab = $app.findFirstRecordByFilter(
      'portal_collaborators',
      '(session_token = "' + token + '" || support_token = "' + token + '") && active = true',
    )
  } catch (_) {
    collab = null
  }
  if (!collab) return e.json(401, { error: 'Sessão expirada. Entre novamente.' })

  // Operador correspondente: usuário ativo com o MESMO e-mail do colaborador.
  var operatorId = ''
  var operatorName = collab.getString('name')
  var operatorEmail = collab.getString('email')
  try {
    var opRec = $app.findFirstRecordByFilter('users', 'email = "' + operatorEmail + '"')
    operatorId = opRec.id
    operatorName = opRec.getString('name') || operatorName
  } catch (_) {
    operatorId = ''
  }
  if (!operatorId) return e.json(200, { report: null })

  // Último aceite deste operador — e o fechamento precisa estar 'Aceito'.
  var approvedRows = $app.findRecordsByFilter(
    'period_closing_approvals',
    'operator = "' + operatorId + '" && approved = true',
    '-approved_at',
    1,
    0,
  )
  if (approvedRows.length === 0) {
    return e.json(200, { report: null })
  }
  var rec
  try {
    rec = $app.findRecordById('period_closings', approvedRows[0].getString('closing'))
  } catch (_) {
    return e.json(200, { report: null })
  }
  if (rec.getString('status') !== 'Aceito') {
    return e.json(200, { report: null })
  }
  var cutoff = rec.getString('cutoff_date')
  var ym = cutoff.substring(0, 7)
  var periodStart = ym + '-01 00:00:00.000Z'
  var cutoffIso = cutoff + ' 00:00:00.000Z'
  var py = parseInt(ym.substring(0, 4), 10)
  var pm = parseInt(ym.substring(5, 7), 10) - 1
  if (pm < 1) {
    pm = 12
    py -= 1
  }
  var prevYm = py + '-' + (pm < 10 ? '0' + pm : pm)
  var prevStart = prevYm + '-01 00:00:00.000Z'

  var myMetrics = {
    operator: operatorId,
    operator_name: operatorName,
    operator_email: operatorEmail,
    current: {
      worked_hours: 0,
      log_hours: 0,
      project_hours: 0,
      project_count: 0,
      corrected_hours: 0,
      deleted_hours: 0,
    },
    previous: {
      worked_hours: 0,
      log_hours: 0,
      project_hours: 0,
      project_count: 0,
      corrected_hours: 0,
      deleted_hours: 0,
    },
  }

  // Horas trabalhadas (ciclos do operador)
  try {
    var tkts = $app.findRecordsByFilter(
      'tickets',
      'operator_worked_seconds > 0 && updated >= "' +
        periodStart +
        '" && updated < "' +
        cutoffIso +
        '" && operator_cycle_user = "' +
        operatorId +
        '"',
      '',
      0,
      0,
    )
    var sumWorked = 0
    for (var tI = 0; tI < tkts.length; tI++) {
      sumWorked += tkts[tI].getInt('operator_worked_seconds') || 0
    }
    var tkts2 = $app.findRecordsByFilter(
      'tickets',
      'operator_worked_seconds > 0 && updated >= "' +
        periodStart +
        '" && updated < "' +
        cutoffIso +
        '" && assigned_to = "' +
        operatorId +
        '" && (operator_cycle_user = "" || operator_cycle_user = null)',
      '',
      0,
      0,
    )
    for (var tJ = 0; tJ < tkts2.length; tJ++) {
      sumWorked += tkts2[tJ].getInt('operator_worked_seconds') || 0
    }
    myMetrics.current.worked_hours = sumWorked / 3600
  } catch (err) {
    $app
      .logger()
      .error('period-closing/my-portal-report tickets', 'error', String(err && err.message))
  }

  // Horas de log de chamado
  try {
    var inters = $app.findRecordsByFilter(
      'ticket_interactions',
      'duration_minutes > 0 && created >= "' +
        periodStart +
        '" && created < "' +
        cutoffIso +
        '" && author = "' +
        operatorId +
        '"',
      '',
      0,
      0,
    )
    var sumLog = 0
    for (var iI = 0; iI < inters.length; iI++) {
      sumLog += inters[iI].getFloat('duration_minutes') || 0
    }
    myMetrics.current.log_hours = sumLog / 60
  } catch (err) {
    $app
      .logger()
      .error('period-closing/my-portal-report interactions', 'error', String(err && err.message))
  }

  // Projetos: horas + contagem distinta
  try {
    var plogs = $app.findRecordsByFilter(
      'project_work_logs',
      'logged_at >= "' +
        periodStart +
        '" && logged_at < "' +
        cutoffIso +
        '" && user = "' +
        operatorId +
        '"',
      '',
      0,
      0,
    )
    var projSet = {}
    var sumProj = 0
    for (var pI = 0; pI < plogs.length; pI++) {
      var pl = plogs[pI]
      sumProj += pl.getFloat('duration_seconds') || 0
      projSet[pl.getString('project')] = true
    }
    var cnt = 0
    for (var pk in projSet) {
      if (projSet.hasOwnProperty(pk)) cnt++
    }
    myMetrics.current.project_hours = sumProj / 3600
    myMetrics.current.project_count = cnt
  } catch (err) {
    $app
      .logger()
      .error('period-closing/my-portal-report project logs', 'error', String(err && err.message))
  }

  // Correções/exclusões da qualidade que tocaram horas deste operador
  try {
    var audits = $app.findRecordsByFilter(
      'audit_logs',
      'created >= "' + periodStart + '" && created < "' + cutoffIso + '"',
      '',
      0,
      0,
    )
    for (var aI = 0; aI < audits.length; aI++) {
      var au = audits[aI]
      var action = String(au.getString('action') || '')
      var isCorrection = false
      var isDeletion = false
      if (
        action.indexOf('horas trabalhadas') !== -1 ||
        action.indexOf('horas de acompanhamento') !== -1
      )
        isCorrection = true
      if (
        action.indexOf('Exclusão') !== -1 &&
        (action.indexOf('interação') !== -1 || action.indexOf('horas') !== -1)
      )
        isDeletion = true
      if (!isCorrection && !isDeletion) continue

      var targetOp = ''
      var entityId = au.getString('entity_id')
      if (action.indexOf('horas trabalhadas') !== -1 && entityId) {
        try {
          var tk = $app.findRecordById('tickets', entityId)
          targetOp = tk.getString('operator_cycle_user') || tk.getString('assigned_to')
        } catch (_) {
          targetOp = ''
        }
      } else if (entityId) {
        try {
          var inter = $app.findRecordById('ticket_interactions', entityId)
          targetOp = inter.getString('author')
        } catch (_) {
          targetOp = ''
        }
      }
      if (!targetOp || targetOp !== operatorId) continue

      var meta = null
      var oldMeta = null
      try {
        var rawNew = au.get('new_values')
        if (rawNew !== undefined && rawNew !== null && rawNew !== '') {
          meta = typeof rawNew === 'object' ? rawNew : JSON.parse(String(rawNew))
        }
        var rawOld = au.get('old_values')
        if (rawOld !== undefined && rawOld !== null && rawOld !== '') {
          oldMeta = typeof rawOld === 'object' ? rawOld : JSON.parse(String(rawOld))
        }
      } catch (_) {
        meta = null
        oldMeta = null
      }
      var deltaHours = 0
      var oldDur = Number((oldMeta && oldMeta.duration_minutes) || 0)
      var newDur = Number((meta && meta.duration_minutes) || 0)
      var oldSec = Number((oldMeta && oldMeta.operator_worked_seconds) || 0)
      var newSec = Number((meta && meta.operator_worked_seconds) || 0)
      if (oldDur || newDur) deltaHours = Math.abs(newDur - oldDur) / 60
      else if (oldSec || newSec) deltaHours = Math.abs(newSec - oldSec) / 3600

      if (isDeletion) myMetrics.current.deleted_hours += deltaHours
      else myMetrics.current.corrected_hours += deltaHours
    }
  } catch (err) {
    $app
      .logger()
      .error('period-closing/my-portal-report audit', 'error', String(err && err.message))
  }

  // Período anterior (comparativo)
  try {
    var pTkts = $app.findRecordsByFilter(
      'tickets',
      'operator_worked_seconds > 0 && updated >= "' +
        prevStart +
        '" && updated < "' +
        cutoffIso +
        '" && operator_cycle_user = "' +
        operatorId +
        '"',
      '',
      0,
      0,
    )
    var pSum = 0
    for (var qI = 0; qI < pTkts.length; qI++) {
      pSum += pTkts[qI].getInt('operator_worked_seconds') || 0
    }
    var pTkts2 = $app.findRecordsByFilter(
      'tickets',
      'operator_worked_seconds > 0 && updated >= "' +
        prevStart +
        '" && updated < "' +
        cutoffIso +
        '" && assigned_to = "' +
        operatorId +
        '" && (operator_cycle_user = "" || operator_cycle_user = null)',
      '',
      0,
      0,
    )
    for (var qJ = 0; qJ < pTkts2.length; qJ++) {
      pSum += pTkts2[qJ].getInt('operator_worked_seconds') || 0
    }
    myMetrics.previous.worked_hours = pSum / 3600

    var pInters = $app.findRecordsByFilter(
      'ticket_interactions',
      'duration_minutes > 0 && created >= "' +
        prevStart +
        '" && created < "' +
        cutoffIso +
        '" && author = "' +
        operatorId +
        '"',
      '',
      0,
      0,
    )
    var pLog = 0
    for (var rI = 0; rI < pInters.length; rI++) {
      pLog += pInters[rI].getFloat('duration_minutes') || 0
    }
    myMetrics.previous.log_hours = pLog / 60

    var pLogs = $app.findRecordsByFilter(
      'project_work_logs',
      'logged_at >= "' +
        prevStart +
        '" && logged_at < "' +
        cutoffIso +
        '" && user = "' +
        operatorId +
        '"',
      '',
      0,
      0,
    )
    var pProjSet = {}
    var pProjSum = 0
    for (var sI = 0; sI < pLogs.length; sI++) {
      pProjSum += pLogs[sI].getFloat('duration_seconds') || 0
      pProjSet[pLogs[sI].getString('project')] = true
    }
    var pCnt = 0
    for (var sK in pProjSet) {
      if (pProjSet.hasOwnProperty(sK)) pCnt++
    }
    myMetrics.previous.project_hours = pProjSum / 3600
    myMetrics.previous.project_count = pCnt
  } catch (err) {
    $app
      .logger()
      .error('period-closing/my-portal-report previous', 'error', String(err && err.message))
  }

  return e.json(200, {
    report: {
      operator: operatorId,
      operator_name: operatorName,
      cutoff_date: cutoff,
      accepted_at: rec.getString('accepted_at'),
      period_ym: rec.getString('period_ym'),
      metrics: myMetrics.current,
      previous: myMetrics.previous,
    },
  })
})

// ---------- Bloqueio REAL: onRecordCreate em ticket_interactions ----------
onRecordCreate((e) => {
  var rec = e.record
  if (!rec) {
    e.next()
    return
  }
  // data de hoje em America/Sao_Paulo
  var todayIso
  try {
    var s0 = new Date().toLocaleString('en-US', { timeZone: 'America/Sao_Paulo' })
    var p0 = s0.match(/(\d+)\/(\d+)\/(\d+)/)
    var m0 = p0[1]
    var d0 = p0[2]
    var y0 = p0[3]
    if (m0.length < 2) m0 = '0' + m0
    if (d0.length < 2) d0 = '0' + d0
    todayIso = y0 + '-' + m0 + '-' + d0
  } catch (_) {
    todayIso = new Date().toISOString().substring(0, 10)
  }
  var actives = $app.findRecordsByFilter(
    'period_closings',
    'cutoff_date <= "' + todayIso + '" && status != "Reaberto"',
    '-cutoff_date',
    1,
    0,
  )
  if (actives.length === 0) {
    e.next()
    return
  }
  var cutoff = actives[0].getString('cutoff_date')

  // data do lançamento (start_time 'YYYY-MM-DD HH:MM:SS' ou created)
  var day = ''
  try {
    var st = String(rec.getString('start_time') || '')
    if (st.length >= 10) {
      day = st.substring(0, 10)
    }
  } catch (_) {}
  if (!day) {
    try {
      var dt = rec.getDateTime('created')
      day = String(dt || '').substring(0, 10)
    } catch (_) {}
  }
  if (!day) {
    e.next()
    return
  }
  if (day < cutoff) {
    throw new BadRequestError(
      'Este lançamento está em data anterior ao fechamento de período vigente (corte ' +
        cutoff +
        '). Peça à qualidade a reabertura do período ou registre com a data de hoje.',
    )
  }
  // e.next() garante a gravação (sem isso o PocketBase pula o INSERT)
  e.next()
}, 'ticket_interactions')

// ---------- Bloqueio REAL: onRecordCreate em time_entries (horas trabalhadas) ----------
onRecordCreate((e) => {
  var rec = e.record
  if (!rec) {
    e.next()
    return
  }
  var todayIso
  try {
    var s0 = new Date().toLocaleString('en-US', { timeZone: 'America/Sao_Paulo' })
    var p0 = s0.match(/(\d+)\/(\d+)\/(\d+)/)
    var m0 = p0[1]
    var d0 = p0[2]
    var y0 = p0[3]
    if (m0.length < 2) m0 = '0' + m0
    if (d0.length < 2) d0 = '0' + d0
    todayIso = y0 + '-' + m0 + '-' + d0
  } catch (_) {
    todayIso = new Date().toISOString().substring(0, 10)
  }
  var actives = $app.findRecordsByFilter(
    'period_closings',
    'cutoff_date <= "' + todayIso + '" && status != "Reaberto"',
    '-cutoff_date',
    1,
    0,
  )
  if (actives.length === 0) {
    e.next()
    return
  }
  var cutoff = actives[0].getString('cutoff_date')

  var day = ''
  try {
    var ed = String(rec.getString('entry_date') || '')
    if (ed.length >= 10) day = ed.substring(0, 10)
  } catch (_) {}
  if (!day) {
    try {
      var dt = rec.getDateTime('created')
      day = String(dt || '').substring(0, 10)
    } catch (_) {}
  }
  if (!day) {
    e.next()
    return
  }
  if (day < cutoff) {
    throw new BadRequestError(
      'Este lançamento de horas trabalhadas está em data anterior ao fechamento de período vigente (corte ' +
        cutoff +
        '). Peça à qualidade a reabertura do período ou registre com a data de hoje.',
    )
  }
  // e.next() garante a gravação (sem isso o PocketBase pula o INSERT)
  e.next()
}, 'time_entries')

// ---------- Bloqueio REAL: onRecordCreate em project_work_logs (horas em projetos) ----------
onRecordCreate((e) => {
  var rec = e.record
  if (!rec) {
    e.next()
    return
  }
  var todayIso
  try {
    var s0 = new Date().toLocaleString('en-US', { timeZone: 'America/Sao_Paulo' })
    var p0 = s0.match(/(\d+)\/(\d+)\/(\d+)/)
    var m0 = p0[1]
    var d0 = p0[2]
    var y0 = p0[3]
    if (m0.length < 2) m0 = '0' + m0
    if (d0.length < 2) d0 = '0' + d0
    todayIso = y0 + '-' + m0 + '-' + d0
  } catch (_) {
    todayIso = new Date().toISOString().substring(0, 10)
  }
  var actives = $app.findRecordsByFilter(
    'period_closings',
    'cutoff_date <= "' + todayIso + '" && status != "Reaberto"',
    '-cutoff_date',
    1,
    0,
  )
  if (actives.length === 0) {
    e.next()
    return
  }
  var cutoff = actives[0].getString('cutoff_date')

  var day = ''
  try {
    var la = String(rec.getString('logged_at') || '')
    if (la.length >= 10) day = la.substring(0, 10)
  } catch (_) {}
  if (!day) {
    try {
      var dt = rec.getDateTime('created')
      day = String(dt || '').substring(0, 10)
    } catch (_) {}
  }
  if (!day) {
    e.next()
    return
  }
  if (day < cutoff) {
    throw new BadRequestError(
      'Este lançamento de horas em projeto está em data anterior ao fechamento de período vigente (corte ' +
        cutoff +
        '). Peça à qualidade a reabertura do período ou registre com a data de hoje.',
    )
  }
  // e.next() garante a gravação (sem isso o PocketBase pula o INSERT)
  e.next()
}, 'project_work_logs')
