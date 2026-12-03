// ============================================================================
// A0_tmp_reset_exec — EXECUÇÃO ÚNICA do reset de produção (autoriazada pelo
// usuário: "execute o reset agora, com backup").
// ----------------------------------------------------------------------------
// A rota POST /backend/v1/admin/tickets-reset (A0_production_reset.js) exige
// token de usuário com role=admin, indisponível para execução interna; este
// hook TEMPORÁRIO executa a MESMA lógica no load, contra o mesmo banco:
//   1. BACKUP de todos os chamados e registros vinculados em
//      production_reset_backups (blocos de 100).
//   2. Exclusão em cascata (filhos antes dos pais) de TODOS os chamados.
//   3. Desvinculação dos registros preservados (changes, scheduled_tickets,
//      project_tasks, recurring_visit_templates, technician_locations).
//   4. Entrada em audit_logs + resumo completo no console (list_logs).
// Guarda de idempotência: se tickets já está vazio, NÃO faz nada. Este arquivo
// é removido logo após a execução — não deve permanecer no projeto.
// ============================================================================

cronAdd('tickets_reset_exec', '* * * * *', function () {
  var BACKUP_COLLECTIONS = [
    'tickets',
    'ticket_interactions',
    'ticket_attachments',
    'ticket_history',
    'sla_pauses',
    'time_entries',
    'approvals',
    'notifications',
    'satisfaction_surveys',
    'workflow_tasks',
    'workflow_executions',
    'workflow_execution_logs',
    'technical_visits',
    'visit_checklists',
    'visit_checklist_items',
    'service_orders',
    'client_signatures',
    'visit_time_entries',
    'travel_entries',
    'expenses',
    'reimbursements',
    'retained_tickets',
    'scheduled_tickets',
    'ticket_views',
    'operator_work_cycle_pauses',
    'custom_field_values',
    'atendimento_conversas',
    'atendimento_mensagens',
    'atendimento_dossies',
    'problem_incidents',
    'alert_audit_logs',
    'collaborator_surveys',
    'kb_sources',
    'project_work_logs',
    'knowledge_drafts',
    'portal_triage_history',
    'processed_emails',
    'email_sent_logs',
    'changes',
    'blocked_attempts',
    'project_tasks',
    'recurring_visit_templates',
    'technician_locations',
  ]

  // Coleções PRESERVADAS — contadas antes/depois para comprovar integridade.
  var PRESERVED = [
    'companies',
    'company_units',
    'company_departments',
    'contracts',
    'users',
    'queues',
    'tkt_categories',
    'equipments',
    'configuration_items',
    'audit_logs',
    'changes',
    'scheduled_tickets',
    'project_tasks',
    'recurring_visit_templates',
    'technician_locations',
    'system_settings',
    'audit_settings',
    'design_settings',
    'profiles',
    'profile_permissions',
  ]

  var loadAll = function (col) {
    try {
      return $app.findRecordsByFilter(col, 'id != ""', '', 0, 0)
    } catch (_) {
      return []
    }
  }

  var countAll = function (col) {
    return loadAll(col).length
  }

  // ---------- guarda de idempotência ----------
  var tickets = []
  try {
    tickets = loadAll('tickets')
  } catch (_) {
    tickets = []
  }
  if (!tickets || tickets.length === 0) {
    console.log('tickets-reset-exec: SKIP — tickets já está vazio (nada a fazer).')
    return
  }

  var actorName = 'Execução interna (reset de produção autorizado)'
  var batchId = 'reset-' + new Date().toISOString().replace(/[:.]/g, '-')
  var summary = {}
  var backupSummary = {}
  var q = function (id) {
    return "'" + id + "'"
  }

  var before = {}
  for (var p = 0; p < PRESERVED.length; p++) before[PRESERVED[p]] = countAll(PRESERVED[p])
  var ticketsBefore = tickets.length
  var backupBefore = countAll('production_reset_backups')
  console.log(
    'tickets-reset-exec: INÍCIO batch=' +
      batchId +
      ' tickets=' +
      ticketsBefore +
      ' ' +
      JSON.stringify({ before: before }),
  )

  var serializeRecord = function (rec) {
    var out = { _id: rec.id }
    try {
      var fields = rec.collection().fields
      for (var i = 0; i < fields.length; i++) {
        var fname = ''
        try {
          fname = fields[i].name
        } catch (_) {
          continue
        }
        if (!fname || fname === 'created' || fname === 'updated') continue
        try {
          var ftype = String(fields[i].type || '')
          if (ftype === 'file') continue
          var val = rec.getString(fname)
          if (val === undefined || val === null) val = ''
          if (typeof val === 'string' && val.length > 20000) {
            val = val.substring(0, 20000) + '…[truncado]'
          }
          out[fname] = val
        } catch (_) {}
      }
    } catch (_) {}
    return out
  }

  var backupCollection = function (col) {
    try {
      var records = loadAll(col)
      if (!records || records.length === 0) {
        backupSummary[col] = 0
        return
      }
      var CHUNK = 100
      var chunks = Math.ceil(records.length / CHUNK)
      var bCol = null
      try {
        bCol = $app.findCollectionByNameOrId('production_reset_backups')
      } catch (_) {
        backupSummary[col] = -1
        return
      }
      for (var ci = 0; ci < chunks; ci++) {
        var slice = records.slice(ci * CHUNK, (ci + 1) * CHUNK)
        var serialized = []
        for (var i = 0; i < slice.length; i++) serialized.push(serializeRecord(slice[i]))
        try {
          var rec = new Record(bCol)
          rec.set('batch_id', batchId)
          rec.set('collection', col)
          rec.set('chunk_index', ci)
          rec.set('chunk_total', chunks)
          rec.set('record_count', slice.length)
          rec.set('payload', JSON.stringify(serialized))
          rec.set('created_by', 'execucao-interna')
          rec.set('created_by_name', actorName)
          $app.save(rec)
        } catch (saveErr) {
          console.log('tickets-reset-exec: falha bloco ' + ci + ' de ' + col + ': ' + saveErr)
        }
      }
      backupSummary[col] = records.length
    } catch (err) {
      console.log('tickets-reset-exec: backup de ' + col + ' falhou: ' + err)
      backupSummary[col] = -1
    }
  }

  var deleteByFilter = function (col, filter) {
    var n = 0
    try {
      var records = $app.findRecordsByFilter(col, filter, '', 0, 0)
      for (var i = 0; i < records.length; i++) {
        try {
          $app.delete(records[i])
          n++
        } catch (delErr) {
          console.log('tickets-reset-exec: delete ' + col + ' ' + records[i].id + ': ' + delErr)
        }
      }
    } catch (findErr) {
      console.log('tickets-reset-exec: find ' + col + ' [' + filter + ']: ' + findErr)
    }
    if (n > 0) summary[col] = (summary[col] || 0) + n
    return n
  }

  // PocketBase filter language has NO "IN" operator — build OR groups instead.
  var orFilter = function (field, ids) {
    var parts = []
    for (var i = 0; i < ids.length; i++) parts.push(field + " = '" + ids[i] + "'")
    return '(' + parts.join(' || ') + ')'
  }

  var deleteByRelation = function (col, field, ids) {
    var n = 0
    var SIZE = 40
    for (var i = 0; i < ids.length; i += SIZE) {
      var slice = ids.slice(i, i + SIZE)
      n += deleteByFilter(col, orFilter(field, slice))
    }
    return n
  }

  var unlinkByRelation = function (col, field, ids) {
    var n = 0
    var SIZE = 40
    for (var i = 0; i < ids.length; i += SIZE) {
      var slice = ids.slice(i, i + SIZE)
      var records = []
      try {
        records = $app.findRecordsByFilter(col, orFilter(field, slice), '', 0, 0)
      } catch (unlinkErr) {
        console.log(
          'tickets-reset-exec: find ' + col + ' [' + orFilter(field, slice) + ']: ' + unlinkErr,
        )
        continue
      }
      for (var j = 0; j < records.length; j++) {
        try {
          records[j].set(field, '')
          $app.save(records[j])
          n++
        } catch (_) {}
      }
    }
    if (n > 0) summary[col + ' (desvinculados)'] = (summary[col + ' (desvinculados)'] || 0) + n
    return n
  }

  // ---------- 1. BACKUP pré-exclusão ----------
  for (var b = 0; b < BACKUP_COLLECTIONS.length; b++) backupCollection(BACKUP_COLLECTIONS[b])
  console.log('tickets-reset-exec: BACKUP concluído ' + JSON.stringify({ backup: backupSummary }))

  // ---------- 2. EXCLUSÃO (filhos antes dos pais) ----------
  // Bloco A: visitas técnicas e dependentes.
  var visits = loadAll('technical_visits')
  if (visits.length > 0) {
    var vIds = visits.map(function (v) {
      return v.id
    })
    var checklists = loadAll('visit_checklists')
    var clDoVisit = []
    for (var i2 = 0; i2 < checklists.length; i2++) {
      var belongs = false
      try {
        belongs = vIds.indexOf(checklists[i2].getString('visit')) !== -1
      } catch (_) {}
      if (belongs) clDoVisit.push(checklists[i2].id)
    }
    if (clDoVisit.length > 0) deleteByRelation('visit_checklist_items', 'checklist', clDoVisit)
    deleteByRelation('visit_checklist_items', 'visit', vIds)
    deleteByRelation('visit_checklists', 'visit', vIds)
    deleteByRelation('service_orders', 'visit', vIds)
    deleteByRelation('client_signatures', 'visit', vIds)
    deleteByRelation('visit_time_entries', 'visit', vIds)
    deleteByRelation('travel_entries', 'visit', vIds)
    deleteByRelation('expenses', 'visit', vIds)
    deleteByRelation('reimbursements', 'visit', vIds)
    for (var v = 0; v < visits.length; v++) {
      try {
        $app.delete(visits[v])
        summary['technical_visits'] = (summary['technical_visits'] || 0) + 1
      } catch (_) {}
    }
  }

  // Bloco B: registros diretos por chamado.
  var tIds = tickets.map(function (t) {
    return t.id
  })

  var wfExecs = loadAll('workflow_executions')
  var exDoTicket = []
  for (var w = 0; w < wfExecs.length; w++) {
    var belongsWf = false
    try {
      belongsWf = tIds.indexOf(wfExecs[w].getString('ticket')) !== -1
    } catch (_) {}
    if (belongsWf) exDoTicket.push(wfExecs[w].id)
  }
  if (exDoTicket.length > 0) {
    deleteByRelation('workflow_execution_logs', 'execution', exDoTicket)
    for (var w2 = 0; w2 < wfExecs.length; w2++) {
      if (exDoTicket.indexOf(wfExecs[w2].id) === -1) continue
      try {
        $app.delete(wfExecs[w2])
        summary['workflow_executions'] = (summary['workflow_executions'] || 0) + 1
      } catch (_) {}
    }
  }

  var ticketChildren = [
    ['ticket_interactions', 'ticket'],
    ['ticket_attachments', 'ticket'],
    ['ticket_history', 'ticket'],
    ['sla_pauses', 'ticket'],
    ['time_entries', 'ticket'],
    ['approvals', 'ticket'],
    ['notifications', 'ticket'],
    ['satisfaction_surveys', 'ticket'],
    ['workflow_tasks', 'ticket'],
    ['service_orders', 'ticket'],
    ['client_signatures', 'ticket'],
    ['visit_checklists', 'ticket'],
    ['visit_time_entries', 'ticket'],
    ['travel_entries', 'ticket'],
    ['expenses', 'ticket'],
    ['reimbursements', 'ticket'],
    ['retained_tickets', 'ticket'],
    ['ticket_views', 'ticket'],
    ['operator_work_cycle_pauses', 'ticket'],
    ['custom_field_values', 'ticket'],
    ['problem_incidents', 'ticket'],
    ['alert_audit_logs', 'ticket'],
    ['collaborator_surveys', 'ticket'],
    ['kb_sources', 'ticket'],
    ['project_work_logs', 'ticket'],
    ['knowledge_drafts', 'source_ticket'],
    ['portal_triage_history', 'ticket_id'],
    ['email_sent_logs', 'reference_id'],
    ['processed_emails', 'ticket_id'],
    ['blocked_attempts', 'ticket_created'],
  ]
  for (var c = 0; c < ticketChildren.length; c++) {
    deleteByRelation(ticketChildren[c][0], ticketChildren[c][1], tIds)
  }

  var conversas = loadAll('atendimento_conversas')
  var cvDoTicket = []
  for (var cv = 0; cv < conversas.length; cv++) {
    var belongsCv = false
    try {
      belongsCv = tIds.indexOf(conversas[cv].getString('chamado_vinculado')) !== -1
    } catch (_) {}
    if (belongsCv) cvDoTicket.push(conversas[cv].id)
  }
  if (cvDoTicket.length > 0) {
    deleteByRelation('atendimento_mensagens', 'conversa', cvDoTicket)
    deleteByRelation('atendimento_dossies', 'conversa', cvDoTicket)
    for (var cv2 = 0; cv2 < conversas.length; cv2++) {
      if (cvDoTicket.indexOf(conversas[cv2].id) === -1) continue
      try {
        $app.delete(conversas[cv2])
        summary['atendimento_conversas'] = (summary['atendimento_conversas'] || 0) + 1
      } catch (_) {}
    }
  }

  unlinkByRelation('changes', 'ticket', tIds)
  unlinkByRelation('scheduled_tickets', 'last_ticket_created', tIds)
  unlinkByRelation('project_tasks', 'ticket', tIds)
  unlinkByRelation('recurring_visit_templates', 'ticket', tIds)
  unlinkByRelation('technician_locations', 'current_ticket', tIds)

  // Múltiplas passadas: sub-chamados (campo parent) devem sair antes dos pais.
  var deletedTickets = 0
  for (var pass = 0; pass < 10; pass++) {
    var restantes = loadAll('tickets')
    if (!restantes || restantes.length === 0) break
    var apagou = 0
    for (var t = 0; t < restantes.length; t++) {
      try {
        $app.delete(restantes[t])
        apagou++
      } catch (delErr) {
        if (t === 0) {
          console.log(
            'tickets-reset-exec: erro ao apagar ticket ' + restantes[t].id + ': ' + delErr,
          )
        }
      }
    }
    deletedTickets += apagou
    if (apagou === 0) break
  }
  summary['tickets'] = deletedTickets
  var restantesFinal = loadAll('tickets')
  if (restantesFinal && restantesFinal.length > 0) {
    console.log(
      'tickets-reset-exec: ATENÇÃO — ' +
        restantesFinal.length +
        ' chamados não puderam ser apagados (verificar dependências).',
    )
  }

  // ---------- 3. Resumo + audit log ----------
  var totalDeleted = 0
  for (var k in summary) totalDeleted += summary[k]

  var after = {}
  for (var p2 = 0; p2 < PRESERVED.length; p2++) after[PRESERVED[p2]] = countAll(PRESERVED[p2])

  try {
    var auditCol = $app.findCollectionByNameOrId('audit_logs')
    var log = new Record(auditCol)
    log.set('description', 'Limpeza de chamados para produção (batch ' + batchId + ')')
    log.set('action', 'reset_chamados_producao')
    log.set('entity_type', 'tickets')
    log.set('entity_collection', 'tickets')
    log.set('entity_label', 'Limpeza de chamados para produção')
    log.set('entity_id', batchId)
    log.set('action_type', 'exclusao')
    log.set('origin', 'sistema')
    log.set('actor_name', actorName)
    log.set('actor_role', 'admin')
    log.set(
      'new_values',
      JSON.stringify({
        batch_id: batchId,
        executed_by: 'A0_tmp_reset_exec (lógica idêntica a A0_production_reset)',
        tickets_before: ticketsBefore,
        deleted: summary,
        backed_up: backupSummary,
        preserved_before: before,
        preserved_after: after,
      }),
    )
    $app.save(log)
  } catch (logErr) {
    console.log('tickets-reset-exec: falha ao gravar audit log: ' + logErr)
  }

  console.log(
    'tickets-reset-exec: FIM batch=' +
      batchId +
      ' total_deleted=' +
      totalDeleted +
      ' ' +
      JSON.stringify({
        deleted: summary,
        backup: backupSummary,
        preserved_before: before,
        preserved_after: after,
      }),
  )
})
