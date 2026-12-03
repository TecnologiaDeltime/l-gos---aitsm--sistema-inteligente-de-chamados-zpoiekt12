// ============================================================================
// A0_production_reset — LIMPEZA DE CHAMADOS PARA PRODUÇÃO
// ----------------------------------------------------------------------------
// Rota:  POST /backend/v1/admin/tickets-reset
// Corpo: { "confirm": "LIMPAR-CHAMADOS" }
// Papel: somente admin (403 para os demais).
//
// Fluxo:
//   1. Exige papel admin e confirmação explícita no corpo da requisição.
//   2. BACKUP pré-exclusão: exporta TODOS os chamados e todos os registros
//      vinculados como JSON na coleção production_reset_backups (migração
//      0571), em blocos de até 100 registros de origem por linha de backup.
//   3. Apaga TODOS os chamados e TODOS os registros vinculados (interações,
//      horas, anexos, histórico, pausas de SLA, aprovações, capturas, views,
//      workflows, conversas de atendimento, visitas e dependentes etc.),
//      sempre filhos antes dos pais. NADA é executado nesta rodada: o código
//      fica pronto para o admin acionar.
//   4. NÃO apaga nem altera cadastros/configurações (clientes, contratos,
//      operadores/usuários, perfis, catálogo, filas, settings, design,
//      auditoria, knowledge, laudos, projetos etc.).
//   5. Grava entrada no audit_logs e retorna o resumo em JSON.
//
// Regras do JSVM deste projeto: lógica 100% INLINE nos callbacks; Record usa
// `.id` (NUNCA `.getId()`); falha de log/backup nunca aborta a operação.
// Coleções inexistentes ou campos de relação inexistentes são simplesmente
// ignorados (try/catch), o que torna o hook resiliente a ajustes de schema.
// ============================================================================

routerAdd(
  'POST',
  '/backend/v1/admin/tickets-reset',
  (e) => {
    // ---------- 1. somente admin ----------
    const auth = e.auth
    if (!auth) return e.json(401, { error: 'Autenticação obrigatória' })
    let role = ''
    try {
      role = auth.getString('role') || ''
    } catch (_) {
      role = ''
    }
    if (role !== 'admin') {
      return e.json(403, { error: 'Acesso restrito a administradores' })
    }

    // ---------- 2. confirmação explícita ----------
    let body = {}
    try {
      body = e.requestInfo().body
    } catch (_) {
      body = {}
    }
    if (!body || !body.confirm) {
      // Fallback: bindBody deserializa o corpo JSON no objeto informado.
      try {
        const bound = {}
        e.bindBody(bound)
        body = bound
      } catch (_) {}
    }
    const confirm = body && body.confirm ? String(body.confirm) : ''
    if (confirm !== 'LIMPAR-CHAMADOS') {
      return e.json(400, {
        error:
          'Confirmação inválida. Envie { "confirm": "LIMPAR-CHAMADOS" } para executar a limpeza.',
      })
    }

    let actorName = ''
    try {
      actorName = auth.getString('name') || auth.getString('email') || auth.id
    } catch (_) {
      actorName = String(auth.id)
    }
    try {
      const fn = (auth.getString('first_name') + ' ' + auth.getString('last_name')).trim()
      if (fn && fn !== ' ') actorName = fn
    } catch (_) {}
    const actorEmail = auth.getString('email') || ''
    const batchId = 'reset-' + new Date().toISOString().replace(/[:.]/g, '-')
    const summary = {} // apagados por coleção
    const backupSummary = {} // registros salvos no backup por coleção

    // ---------- helpers ----------
    const q = (id) => '"' + id + '"'

    const safeSet = (rec, k, v) => {
      try {
        rec.set(k, v)
      } catch (_) {}
    }

    const loadAll = (col) => {
      try {
        return $app.findRecordsByFilter(col, 'id != ""', '', 0, 0)
      } catch (_) {
        return []
      }
    }

    // Serializa um registro para o backup (sem dados binários de arquivos).
    const serializeRecord = (rec) => {
      const out = { _id: rec.id }
      try {
        const fields = rec.collection().fields
        for (let i = 0; i < fields.length; i++) {
          let fname = ''
          try {
            fname = fields[i].name
          } catch (_) {
            continue
          }
          if (!fname || fname === 'created' || fname === 'updated') continue
          try {
            const ftype = String(fields[i].type || '')
            if (ftype === 'file') continue // arquivos não entram no JSON
            let val = rec.getString(fname)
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

    // Exporta uma coleção inteira em blocos para production_reset_backups.
    const backupCollection = (col) => {
      try {
        const records = loadAll(col)
        if (!records || records.length === 0) {
          backupSummary[col] = 0
          return
        }
        const CHUNK = 100
        const chunks = Math.ceil(records.length / CHUNK)
        let bCol = null
        try {
          bCol = $app.findCollectionByNameOrId('production_reset_backups')
        } catch (_) {
          backupSummary[col] = -1
          return
        }
        for (let ci = 0; ci < chunks; ci++) {
          const slice = records.slice(ci * CHUNK, (ci + 1) * CHUNK)
          const serialized = []
          for (let i = 0; i < slice.length; i++) {
            serialized.push(serializeRecord(slice[i]))
          }
          try {
            const rec = new Record(bCol)
            rec.set('batch_id', batchId)
            rec.set('collection', col)
            rec.set('chunk_index', ci)
            rec.set('chunk_total', chunks)
            rec.set('record_count', slice.length)
            rec.set('payload', JSON.stringify(serialized))
            rec.set('created_by', auth.id)
            rec.set('created_by_name', actorName)
            $app.save(rec)
          } catch (saveErr) {
            console.log(
              'tickets-reset: falha ao gravar bloco ' + ci + ' de ' + col + ': ' + saveErr,
            )
          }
        }
        backupSummary[col] = records.length
      } catch (err) {
        console.log('tickets-reset: backup de ' + col + ' falhou: ' + err)
        backupSummary[col] = -1
      }
    }

    // Apaga registros por filtro, contando o que foi realmente excluído.
    const deleteByFilter = (col, filter) => {
      let n = 0
      try {
        const records = $app.findRecordsByFilter(col, filter, '', 0, 0)
        for (let i = 0; i < records.length; i++) {
          try {
            $app.delete(records[i])
            n++
          } catch (_) {}
        }
      } catch (_) {}
      if (n > 0) summary[col] = (summary[col] || 0) + n
      return n
    }

    // Apaga registros de `col` cujo campo de relação `field` aponte para um
    // dos ids em `ids` — em lotes de 200 ids por consulta.
    const deleteByRelation = (col, field, ids) => {
      let n = 0
      const SIZE = 200
      for (let i = 0; i < ids.length; i += SIZE) {
        const slice = ids.slice(i, i + SIZE)
        n += deleteByFilter(col, field + ' IN (' + slice.map(q).join(',') + ')')
      }
      return n
    }

    // Desvincula (não apaga) registros de `col` cujo campo de relação `field`
    // aponte para um dos ids em `ids` — usado para PRESERVAR registros que não
    // são chamados (mudanças, agendamentos recorrentes, tarefas de projeto,
    // localização de técnicos), apenas removendo o vínculo com o chamado.
    const unlinkByRelation = (col, field, ids) => {
      let n = 0
      const SIZE = 200
      for (let i = 0; i < ids.length; i += SIZE) {
        const slice = ids.slice(i, i + SIZE)
        let records = []
        try {
          records = $app.findRecordsByFilter(
            col,
            field + ' IN (' + slice.map(q).join(',') + ')',
            '',
            0,
            0,
          )
        } catch (_) {
          continue
        }
        for (let j = 0; j < records.length; j++) {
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

    // ---------- 3. BACKUP pré-exclusão ----------
    const backupCollections = [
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
    for (let i = 0; i < backupCollections.length; i++) {
      backupCollection(backupCollections[i])
    }

    // ---------- 4. EXCLUSÃO (filhos antes dos pais) ----------
    // Bloco A: visitas técnicas e seus dependentes.
    const visits = loadAll('technical_visits')
    if (visits.length > 0) {
      const vIds = visits.map(function (v) {
        return v.id
      })
      const checklists = loadAll('visit_checklists')
      const clDoVisit = []
      for (let i = 0; i < checklists.length; i++) {
        let belongs = false
        try {
          belongs = vIds.indexOf(checklists[i].getString('visit')) !== -1
        } catch (_) {}
        if (belongs) clDoVisit.push(checklists[i].id)
      }
      if (clDoVisit.length > 0) {
        deleteByRelation('visit_checklist_items', 'checklist', clDoVisit)
      }
      deleteByRelation('visit_checklist_items', 'visit', vIds)
      deleteByRelation('visit_checklists', 'visit', vIds)
      deleteByRelation('service_orders', 'visit', vIds)
      deleteByRelation('client_signatures', 'visit', vIds)
      deleteByRelation('visit_time_entries', 'visit', vIds)
      deleteByRelation('travel_entries', 'visit', vIds)
      deleteByRelation('expenses', 'visit', vIds)
      deleteByRelation('reimbursements', 'visit', vIds)
      for (let i = 0; i < visits.length; i++) {
        try {
          $app.delete(visits[i])
          summary['technical_visits'] = (summary['technical_visits'] || 0) + 1
        } catch (_) {}
      }
    }

    // Bloco B: registros diretos por chamado.
    const tickets = loadAll('tickets')
    if (tickets.length > 0) {
      const tIds = tickets.map(function (t) {
        return t.id
      })

      // Execuções de workflow: apagar antes os logs de execução.
      const wfExecs = loadAll('workflow_executions')
      const exDoTicket = []
      for (let i = 0; i < wfExecs.length; i++) {
        let belongs = false
        try {
          belongs = tIds.indexOf(wfExecs[i].getString('ticket')) !== -1
        } catch (_) {}
        if (belongs) exDoTicket.push(wfExecs[i].id)
      }
      if (exDoTicket.length > 0) {
        deleteByRelation('workflow_execution_logs', 'execution', exDoTicket)
        for (let i = 0; i < wfExecs.length; i++) {
          if (exDoTicket.indexOf(wfExecs[i].id) === -1) continue
          try {
            $app.delete(wfExecs[i])
            summary['workflow_executions'] = (summary['workflow_executions'] || 0) + 1
          } catch (_) {}
        }
      }

      // Filhos diretos do chamado (campo de relação → coleção).
      const ticketChildren = [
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
      for (let i = 0; i < ticketChildren.length; i++) {
        deleteByRelation(ticketChildren[i][0], ticketChildren[i][1], tIds)
      }

      // Conversas de atendimento: apagar mensagens/dossiês pelas conversas.
      const conversas = loadAll('atendimento_conversas')
      const cvDoTicket = []
      for (let i = 0; i < conversas.length; i++) {
        let belongs = false
        try {
          belongs = tIds.indexOf(conversas[i].getString('chamado_vinculado')) !== -1
        } catch (_) {}
        if (belongs) cvDoTicket.push(conversas[i].id)
      }
      if (cvDoTicket.length > 0) {
        deleteByRelation('atendimento_mensagens', 'conversa', cvDoTicket)
        deleteByRelation('atendimento_dossies', 'conversa', cvDoTicket)
        for (let i = 0; i < conversas.length; i++) {
          if (cvDoTicket.indexOf(conversas[i].id) === -1) continue
          try {
            $app.delete(conversas[i])
            summary['atendimento_conversas'] = (summary['atendimento_conversas'] || 0) + 1
          } catch (_) {}
        }
      }

      // Registros que DEVEM ser preservados (não são chamados): apenas remove
      // o vínculo com o chamado antes de apagá-los.
      unlinkByRelation('changes', 'ticket', tIds)
      unlinkByRelation('scheduled_tickets', 'last_ticket_created', tIds)
      unlinkByRelation('project_tasks', 'ticket', tIds)
      unlinkByRelation('recurring_visit_templates', 'ticket', tIds)
      unlinkByRelation('technician_locations', 'current_ticket', tIds)

      // Por fim, os chamados em si.
      for (let i = 0; i < tickets.length; i++) {
        try {
          $app.delete(tickets[i])
          summary['tickets'] = (summary['tickets'] || 0) + 1
        } catch (_) {}
      }
    }

    // ---------- 5. Resumo + audit log ----------
    let totalDeleted = 0
    for (const k in summary) totalDeleted += summary[k]

    try {
      const auditCol = $app.findCollectionByNameOrId('audit_logs')
      const log = new Record(auditCol)
      safeSet(log, 'description', 'Limpeza de chamados para produção (batch ' + batchId + ')')
      safeSet(log, 'action', 'reset_chamados_producao')
      safeSet(log, 'entity_type', 'tickets')
      safeSet(log, 'entity_collection', 'tickets')
      safeSet(log, 'entity_label', 'Limpeza de chamados para produção')
      safeSet(log, 'entity_id', batchId)
      safeSet(log, 'action_type', 'exclusao')
      safeSet(log, 'origin', 'operador')
      safeSet(log, 'actor_name', actorName)
      safeSet(log, 'actor_role', 'admin')
      safeSet(log, 'user', auth.id)
      safeSet(log, 'old_values', '{}')
      safeSet(
        log,
        'new_values',
        JSON.stringify({
          batch_id: batchId,
          actor_email: actorEmail,
          deleted: summary,
          backed_up: backupSummary,
        }),
      )
      try {
        // `header` é PROPRIEDADE de e.request (não método); remoteAddr via
        // httpContext, mesmo padrão de A0_audit_log_system.js.
        if (e.httpContext && e.httpContext.remoteAddr()) {
          log.set('ip_address', e.httpContext.remoteAddr())
        }
      } catch (_) {}
      try {
        log.set('user_agent', e.request.header.get('User-Agent'))
      } catch (_) {}
      $app.save(log)
    } catch (logErr) {
      console.log('tickets-reset: falha ao gravar audit log: ' + logErr)
    }

    return e.json(200, {
      success: true,
      batch_id: batchId,
      backup_collection: 'production_reset_backups',
      backup: backupSummary,
      deleted: summary,
      total_deleted: totalDeleted,
    })
  },
  $apis.requireAuth(),
)
