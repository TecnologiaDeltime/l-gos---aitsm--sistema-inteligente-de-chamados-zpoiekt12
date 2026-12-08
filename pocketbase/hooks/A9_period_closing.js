// ============================================================================
// A9_period_closing.js — Fechamento de Período (LÓGOS AITSM)
//
// Coleções (migration 0671):
//   period_closings  — um fechamento por data de corte (cutoff_date)
//   period_closing_approvals — aceite da qualidade por (closing, operator)
//
// Regras:
//   - Lançamentos de horas/logs com data ANTERIOR à data de fechamento vigente
//     são bloqueados (POST /backend/v1/period-closing/guard ou onRecordCreate
//     direto em ticket_interactions).
//   - Reabertura permitida APENAS enquanto houver aceite da qualidade
//     (após o aceite, o período fecha de vez).
//   - Aceite por operador: após o aceite do ÚLTIMO operador, o período entra
//     'Aceito' e o relatório individual é publicado no Portal Colaborador.
// ============================================================================

// ---------- helpers inline (JSVM: cada callback tem escopo próprio) ----------

function pcParseJson(raw) {
  if (raw === undefined || raw === null || raw === '') return null
  var t = typeof raw
  if (t === 'object') return raw
  try {
    return JSON.parse(String(raw))
  } catch (_) {
    return null
  }
}

// Fecha "agora" no fuso America/Sao_Paulo → 'YYYY-MM-DD'
function pcTodaySP() {
  var parts = new Date()
    .toLocaleString('en-US', { timeZone: 'America/Sao_Paulo' })
    .match(/(\d+)\/(\d+)\/(\d+)/) // en-US: M/D/Y
  if (!parts) {
    return new Date().toISOString().substring(0, 10)
  }
  var m = parts[1]
  var d = parts[2]
  var y = parts[3]
  if (m.length < 2) m = '0' + m
  if (d.length < 2) d = '0' + d
  return y + '-' + m + '-' + d
}

function pcYm(isoDate) {
  return String(isoDate || '').substring(0, 7) // 'YYYY-MM'
}

// Mês anterior (YYYY-MM) — dia 1º garantido via Date.UTC
function pcPrevYm(ym) {
  var p = String(ym || '').split('-')
  if (p.length < 2) return ''
  var y = parseInt(p[0], 10)
  var m = parseInt(p[1], 10)
  m -= 1
  if (m < 1) {
    m = 12
    y -= 1
  }
  return y + '-' + (m < 10 ? '0' + m : m)
}

// 'YYYY-MM-DD' (local) → 'YYYY-MM-DD 00:00:00.000Z' (menor instante UTC; os
// datetimes do banco são gravados em UTC — memória do projeto)
function pcIso(dateOnly) {
  return String(dateOnly || '').substring(0, 10) + ' 00:00:00.000Z'
}

function pcHasAnyPermission(e, itemKeys) {
  var auth = e.auth
  if (!auth) return false
  if (auth.getString('role') === 'admin') return true
  var profId = auth.getString('profile_id')
  if (!profId) return false
  try {
    var rows = $app.findRecordsByFilter(
      'profile_permissions',
      'profile = "' +
        profId +
        '" && granted = true && (module_key = "reports" || module_key = "clients") && (' +
        itemKeys
          .map(function (k) {
            return 'item_key = "' + k + '"'
          })
          .join(' || ') +
        ')',
      '',
      1,
      0,
    )
    return rows.length > 0
  } catch (_) {
    return false
  }
}

// Fechamento vigente: mais recente cujo corte já passou e que esteja fechado
function pcGetActiveClosing() {
  var today = pcTodaySP()
  var rows = $app.findRecordsByFilter(
    'period_closings',
    'cutoff_date <= "' + today + '" && status != "Reaberto"',
    '-cutoff_date',
    1,
    0,
  )
  return rows.length > 0 ? rows[0] : null
}

function pcGetApprovedOperatorIds(closingId) {
  var out = {}
  try {
    var rows = $app.findRecordsByFilter(
      'period_closing_approvals',
      'closing = "' + closingId + '" && approved = true',
      '',
      0,
      0,
    )
    for (var i = 0; i < rows.length; i++) {
      out[rows[i].getString('operator')] = true
    }
  } catch (_) {}
  return out
}

function pcAllApproved(rec, closingId) {
  var approved = pcGetApprovedOperatorIds(closingId)
  var required = pcParseJson(rec.get('required_operators')) || []
  var list = []
  for (var i = 0; i < required.length; i++) {
    var id = String(required[i] || '')
    if (id && !approved[id]) return false
    if (id) list.push(id)
  }
  return list.length > 0
}

function pcLoadOperatorNames() {
  var map = {}
  try {
    var rows = $app.findRecordsByFilter('operators', 'id != ""', '', 0, 0)
    for (var i = 0; i < rows.length; i++) {
      map[rows[i].id] = rows[i].getString('name')
    }
  } catch (_) {}
  return map
}

// ---------- rotas de gestão (Admin + Qualidade) ----------

routerAdd(
  'POST',
  '/backend/v1/period-closing/start',
  (e) => {
    var auth = e.auth
    if (!auth) return e.unauthorizedError('Autenticação obrigatória')
    if (!pcHasAnyPermission(e, ['period_closing_manage'])) {
      return e.forbiddenError('Sem permissão para disparar o fechamento de período')
    }
    var body = e.requestInfo().body || {}
    var cutoff = String(body.cutoff_date || '').trim()
    if (!/^\d{4}-\d{2}-\d{2}$/.test(cutoff)) {
      return e.badRequestError('Informe a data de corte no formato AAAA-MM-DD')
    }
    if (cutoff >= pcTodaySP()) {
      return e.badRequestError('A data de corte deve ser anterior a hoje (' + pcTodaySP() + ')')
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

    // Não pode haver fechamento em aberto (não aceito) com corte anterior —
    // fecha o anterior antes de abrir outro.
    var today = pcTodaySP()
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

    var col = $app.findCollectionByNameOrId('period_closings')
    var rec = new Record(col)
    rec.set('cutoff_date', cutoff)
    rec.set('status', 'Aberto')
    rec.set('required_operators', JSON.stringify(pcActiveOperatorIds()))
    rec.set('period_ym', pcYm(cutoff))
    rec.set('started_by', auth.id)
    rec.set('started_at', new Date().toISOString())
    try {
      $app.save(rec)
    } catch (err) {
      $app.logger().error('period-closing/start save', 'error', err.message)
      return e.json(500, { error: 'Erro ao criar o fechamento: ' + err.message })
    }
    return e.json(200, { success: true, closing: rec })
  },
  $apis.requireAuth(),
)

routerAdd(
  'GET',
  '/backend/v1/period-closing/current',
  (e) => {
    var auth = e.auth
    if (!auth) return e.unauthorizedError('Autenticação obrigatória')
    if (!pcHasAnyPermission(e, ['period_closing_manage', 'period_closing_report'])) {
      return e.forbiddenError('Sem permissão para consultar o fechamento de período')
    }
    var rec = pcGetActiveClosing()
    if (!rec) {
      return e.json(200, { closing: null, operator_metrics: [] })
    }
    var closingId = rec.id
    var cutoff = rec.getString('cutoff_date')
    var periodStart = pcIso(pcYm(cutoff) + '-01')
    var cutoffIso = pcIso(cutoff)

    // Métricas do período por operador (comparativo com o mês anterior)
    var prevStart = pcIso(pcPrevYm(pcYm(cutoff)) + '-01')
    var prevEnd = pcIso(cutoff)

    var operatorMetrics = pcComputeOperatorMetrics(periodStart, cutoffIso, prevStart, prevEnd)

    return e.json(200, {
      closing: rec,
      operator_metrics: operatorMetrics,
      approvals: pcListApprovals(closingId),
    })
  },
  $apis.requireAuth(),
)

// Lista os fechamentos existentes (histórico)
routerAdd(
  'GET',
  '/backend/v1/period-closing/list',
  (e) => {
    var auth = e.auth
    if (!auth) return e.unauthorizedError('Autenticação obrigatória')
    if (!pcHasAnyPermission(e, ['period_closing_manage', 'period_closing_report'])) {
      return e.forbiddenError('Sem permissão para consultar fechamentos')
    }
    var rows = $app.findRecordsByFilter('period_closings', 'id != ""', '-cutoff_date', 100, 0)
    var out = []
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i]
      out.push({
        id: r.id,
        cutoff_date: r.getString('cutoff_date'),
        status: r.getString('status'),
        period_ym: r.getString('period_ym'),
        started_at: r.getString('started_at'),
        accepted_at: r.getString('accepted_at'),
      })
    }
    return e.json(200, { closings: out })
  },
  $apis.requireAuth(),
)

// Reabertura: só quando NENHUM aceite da qualidade foi dado
routerAdd(
  'POST',
  '/backend/v1/period-closing/{id}/reopen',
  (e) => {
    var auth = e.auth
    if (!auth) return e.unauthorizedError('Autenticação obrigatória')
    if (!pcHasAnyPermission(e, ['period_closing_manage'])) {
      return e.forbiddenError('Sem permissão para reabrir o fechamento de período')
    }
    var id = e.request.pathValue('id')
    var rec
    try {
      rec = $app.findRecordById('period_closings', id)
    } catch (_) {
      return e.notFoundError('Fechamento não encontrado')
    }
    if (rec.getString('status') === 'Aceito') {
      return e.json(409, {
        error: 'O aceite da qualidade já foi dado — este período está fechado definitivamente.',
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
        error:
          'Já há aceite da qualidade neste fechamento (operador ' +
          approvals[0].getString('operator') +
          '). A reabertura não é mais permitida.',
      })
    }
    rec.set('status', 'Reaberto')
    rec.set('reopened_by', auth.id)
    rec.set('reopened_at', new Date().toISOString())
    try {
      $app.save(rec)
    } catch (err) {
      return e.json(500, { error: 'Erro ao reabrir o fechamento: ' + err.message })
    }
    return e.json(200, { success: true, closing: rec })
  },
  $apis.requireAuth(),
)

// Aceite da qualidade por operador
routerAdd(
  'POST',
  '/backend/v1/period-closing/{id}/approve-operator',
  (e) => {
    var auth = e.auth
    if (!auth) return e.unauthorizedError('Autenticação obrigatória')
    if (!pcHasAnyPermission(e, ['period_closing_approve'])) {
      return e.forbiddenError('Sem permissão para dar o aceite da qualidade')
    }
    var id = e.request.pathValue('id')
    var rec
    try {
      rec = $app.findRecordById('period_closings', id)
    } catch (_) {
      return e.notFoundError('Fechamento não encontrado')
    }
    var body = e.requestInfo().body || {}
    var operatorId = String(body.operator || '').trim()
    var approved = body.approved !== false
    if (!operatorId) return e.badRequestError('Informe o operador')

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
    }
    approvalRec.set('approved', !!approved)
    approvalRec.set('approved_by', auth.id)
    approvalRec.set('approved_at', new Date().toISOString())
    approvalRec.set('notes', String(body.notes || ''))
    try {
      $app.save(approvalRec)
    } catch (err) {
      return e.json(500, { error: 'Erro ao registrar o aceite: ' + err.message })
    }

    // Aceite do período: quando TODOS os operadores requeridos estiverem OK,
    // o período fecha de vez (reabertura deixa de ser permitida).
    if (approved && pcAllApproved(rec, id)) {
      rec.set('status', 'Aceito')
      rec.set('accepted_by', auth.id)
      rec.set('accepted_at', new Date().toISOString())
      try {
        $app.save(rec)
      } catch (err) {
        return e.json(500, { error: 'Erro ao fechar o período: ' + err.message })
      }
    }
    return e.json(200, {
      success: true,
      approval: approvalRec,
      closing_status: rec.getString('status'),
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
    // Operador logado no portal (auth do próprio operador)
    var operatorId = auth.id
    // O vínculo operador ↔ fechamento vive em period_closing_approvals
    // (um aceite aprovado por operador). O relatório só existe após o aceite.
    var approvals = $app.findRecordsByFilter(
      'period_closing_approvals',
      'operator = "' + operatorId + '" && approved = true',
      '-created',
      1,
      0,
    )
    if (approvals.length === 0) {
      return e.json(200, { report: null })
    }
    var rec
    try {
      rec = $app.findRecordById('period_closings', approvals[0].getString('closing'))
    } catch (_) {
      return e.json(200, { report: null })
    }
    if (rec.getString('status') !== 'Aceito') {
      return e.json(200, { report: null })
    }
    var cutoff = rec.getString('cutoff_date')
    var periodStart = pcIso(pcYm(cutoff) + '-01')
    var cutoffIso = pcIso(cutoff)
    var prevStart = pcIso(pcPrevYm(pcYm(cutoff)) + '-01')

    var metrics = pcComputeOperatorMetrics(periodStart, cutoffIso, prevStart, cutoffIso)
    var mine = null
    for (var i = 0; i < metrics.length; i++) {
      if (metrics[i].operator === operatorId) {
        mine = metrics[i]
        break
      }
    }
    if (!mine) {
      mine = {
        operator: operatorId,
        operator_name: auth.getString('name'),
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
    return e.json(200, {
      report: {
        operator: operatorId,
        operator_name: auth.getString('name'),
        cutoff_date: cutoff,
        accepted_at: rec.getString('accepted_at'),
        metrics: mine.current,
        previous: mine.previous,
      },
    })
  },
  $apis.requireAuth(),
)

// ---------- Guard: bloqueio de lançamentos retroativos ----------

routerAdd('GET', '/backend/v1/period-closing/guard', (e) => {
  var rec = pcGetActiveClosing()
  return e.json(200, {
    blocked_before: rec ? rec.getString('cutoff_date') : null,
    closing_id: rec ? rec.id : null,
    status: rec ? rec.getString('status') : null,
  })
})

// Bloqueio REAL: hook onRecordCreate em ticket_interactions — a criação
// direta (createInteraction / Stopwatch) passa por aqui.
onRecordCreate((e) => {
  var rec = e.record
  if (!rec) return
  var created = rec.getString('created') || rec.getDateTime('created') || ''
  var day = String(created).substring(0, 10)
  if (!day) return
  var active = pcGetActiveClosing()
  if (!active) return
  if (day < active.getString('cutoff_date')) {
    throw new BadRequestError(
      'Este lançamento está em data anterior ao fechamento de período vigente (corte ' +
        active.getString('cutoff_date') +
        '). ' +
        'Peça à qualidade a reabertura do período ou registre com a data de hoje.',
    )
  }
}, 'ticket_interactions')

// Ids de operadores ativos (required_operators do fechamento)
function pcActiveOperatorIds() {
  var out = []
  try {
    var rows = $app.findRecordsByFilter('operators', 'status = "Ativo"', '', 0, 0)
    for (var i = 0; i < rows.length; i++) out.push(rows[i].id)
  } catch (_) {
    try {
      var all = $app.findRecordsByFilter('operators', 'id != ""', '', 0, 0)
      for (var j = 0; j < all.length; j++) out.push(all[j].id)
    } catch (_) {}
  }
  return out
}

function pcListApprovals(closingId) {
  var out = []
  try {
    var rows = $app.findRecordsByFilter(
      'period_closing_approvals',
      'closing = "' + closingId + '"',
      '-approved_at',
      0,
      0,
    )
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i]
      out.push({
        id: r.id,
        operator: r.getString('operator'),
        approved: r.getBool('approved'),
        approved_by: r.getString('approved_by'),
        approved_at: r.getString('approved_at'),
        notes: r.getString('notes'),
      })
    }
  } catch (_) {}
  return out
}

// Métricas por operador: horas trabalhadas (tickets.operator_worked_seconds no
// ciclo do período), horas de log (ticket_interactions duration), horas em
// projetos (project_time_logs.duration_seconds), nº de projetos distintos,
// comparativo com o período anterior e horas corrigidas/excluídas pela
// qualidade (audit_logs 'Edição de horas trabalhadas'/'Edição de horas de
// acompanhamento' + 'Exclusão de interação')
function pcComputeOperatorMetrics(periodStart, periodEnd, prevStart, prevEnd) {
  var names = pcLoadOperatorNames()
  var operators = {}

  function bucket(opId) {
    if (!operators[opId]) {
      operators[opId] = {
        operator: opId,
        operator_name: names[opId] || opId,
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

  // 1. Horas trabalhadas: tickets com operator (assigned_to) e ciclo no período
  try {
    var tickets = $app.findRecordsByFilter(
      'tickets',
      'operator_worked_seconds > 0 && updated >= "' +
        periodStart +
        '" && updated < "' +
        periodEnd +
        '"',
      '',
      0,
      0,
    )
    for (var i = 0; i < tickets.length; i++) {
      var t = tickets[i]
      var opId = t.getString('assigned_to')
      if (!opId) continue
      var sec = t.getInt('operator_worked_seconds') || 0
      if (sec <= 0) continue
      bucket(opId).current.worked_hours += sec / 3600
    }
  } catch (err) {
    $app.logger().error('pcComputeOperatorMetrics tickets', 'error', err.message)
  }

  // 2. Horas de log (ticket_interactions.duration_minutes) e correções
  try {
    var inters = $app.findRecordsByFilter(
      'ticket_interactions',
      'duration_minutes > 0 && created >= "' + periodStart + '" && created < "' + periodEnd + '"',
      '',
      0,
      0,
    )
    for (var k = 0; k < inters.length; k++) {
      var it = inters[k]
      var author = it.getString('author')
      if (!author) continue
      var mins = it.getFloat('duration_minutes') || 0
      if (mins > 0) bucket(author).current.log_hours += mins / 60
    }
  } catch (err) {
    $app.logger().error('pcComputeOperatorMetrics interactions', 'error', err.message)
  }

  // 3. Projetos: project_time_logs por usuário no período
  try {
    var plogs = $app.findRecordsByFilter(
      'project_time_logs',
      'created >= "' + periodStart + '" && created < "' + periodEnd + '"',
      '',
      0,
      0,
    )
    var projectSet = {} // operator -> { projectId: true }
    for (var m = 0; m < plogs.length; m++) {
      var pl = plogs[m]
      var u = pl.getString('user')
      if (!u) continue
      var b = bucket(u)
      b.current.project_hours += (pl.getFloat('duration_seconds') || 0) / 3600
      if (!projectSet[u]) projectSet[u] = {}
      projectSet[u][pl.getString('project')] = true
    }
    for (var opKey in projectSet) {
      if (projectSet.hasOwnProperty(opKey)) {
        var cnt = 0
        for (var pidKey in projectSet[opKey]) {
          if (projectSet[opKey].hasOwnProperty(pidKey)) cnt++
        }
        bucket(opKey).current.project_count = cnt
      }
    }
  } catch (err) {
    $app.logger().error('pcComputeOperatorMetrics project logs', 'error', err.message)
  }

  // 4. Correções/exclusões da qualidade (audit_logs)
  try {
    var audits = $app.findRecordsByFilter(
      'audit_logs',
      '(action = "Edição de horas trabalhadas" || action = "Edição de horas de acompanhamento" || action ~ "Exclusão de interação" || action ~ "Horas de acompanhamento corrigidas") && created >= "' +
        periodStart +
        '" && created < "' +
        periodEnd +
        '"',
      '',
      0,
      0,
    )
    for (var a = 0; a < audits.length; a++) {
      var au = audits[a]
      var meta = pcParseJson(au.get('new_values'))
      var opId = pcResolveAuditOperator(au, meta)
      if (!opId) continue
      var bucket2 = bucket(opId)
      if (au.getString('action').indexOf('Exclusão') !== -1) {
        bucket2.current.deleted_hours += pcAuditHours(au, meta)
      } else {
        bucket2.current.corrected_hours += pcAuditHours(au, meta)
      }
    }
  } catch (err) {
    $app.logger().error('pcComputeOperatorMetrics audit', 'error', err.message)
  }

  // 5. Período anterior (comparativo)
  try {
    var prevInters = $app.findRecordsByFilter(
      'ticket_interactions',
      'duration_minutes > 0 && created >= "' + prevStart + '" && created < "' + prevEnd + '"',
      '',
      0,
      0,
    )
    for (var pi = 0; pi < prevInters.length; pi++) {
      var pit = prevInters[pi]
      var pAuthor = pit.getString('author')
      if (!pAuthor) continue
      var pMins = pit.getFloat('duration_minutes') || 0
      if (pMins > 0) bucket(pAuthor).previous.log_hours += pMins / 60
    }

    var prevProj = $app.findRecordsByFilter(
      'project_time_logs',
      'created >= "' + prevStart + '" && created < "' + prevEnd + '"',
      '',
      0,
      0,
    )
    var prevProjSet = {}
    for (var pj = 0; pj < prevProj.length; pj++) {
      var ppl = prevProj[pj]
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

    var prevTickets = $app.findRecordsByFilter(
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
    for (var pt = 0; pt < prevTickets.length; pt++) {
      var ptk = prevTickets[pt]
      var popId = ptk.getString('assigned_to')
      if (!popId) continue
      var pSec = ptk.getInt('operator_worked_seconds') || 0
      if (pSec > 0) bucket(popId).previous.worked_hours += pSec / 3600
    }
  } catch (err) {
    $app.logger().error('pcComputeOperatorMetrics previous period', 'error', err.message)
  }

  var out = []
  for (var key in operators) {
    if (operators.hasOwnProperty(key)) out.push(operators[key])
  }
  out.sort(function (x, y) {
    return y.current.worked_hours - x.current.worked_hours
  })
  return out
}

// Resolve de qual operador era a hora corrigida/excluída (do audit log):
// - Edição de horas trabalhadas: entity_id é o ticket → author do ciclo.
// - Edição/acomp. de interação: entity_id é a interação → author da interação.
function pcResolveAuditOperator(au, meta) {
  try {
    var action = au.getString('action')
    var entityId = au.getString('entity_id')
    if (!entityId) return ''
    if (action === 'Edição de horas trabalhadas') {
      var t = $app.findRecordById('tickets', entityId)
      return t.getString('assigned_to')
    }
    if (action === 'Edição de horas de acompanhamento' || action.indexOf('Exclusão') !== -1) {
      var inter = $app.findRecordById('ticket_interactions', entityId)
      return inter.getString('author')
    }
    // Ação de correção (trace) — sem vínculo direto: usa o usuário que executou
    var u = au.getString('user')
    return u || ''
  } catch (_) {
    return ''
  }
}

function pcAuditHours(au, meta) {
  // delta de horas corrigidas/excluídas: |novo − antigo| (edição) ou o valor
  // antigo (exclusão). meta vem de new_values/old_values.
  try {
    if (!meta) return 0
    var oldV = pcParseJson(au.get('old_values')) || {}
    var oldDur = Number(oldV.duration_minutes || 0)
    var newDur = Number(meta.duration_minutes || 0)
    if (newDur || oldDur) return Math.abs(newDur - oldDur) / 60
    var oldSec = Number(oldV.operator_worked_seconds || 0)
    var newSec = Number(meta.operator_worked_seconds || 0)
    if (newSec || oldSec) return Math.abs(newSec - oldSec) / 3600
    return 0
  } catch (_) {
    return 0
  }
}
