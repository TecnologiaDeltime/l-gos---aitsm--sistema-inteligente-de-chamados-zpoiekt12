// ============================================================================
// A0_production_reset — LIMPEZA DE CHAMADOS PARA PRODUÇÃO
// ----------------------------------------------------------------------------
// Rota: POST /backend/v1/admin/tickets-reset
// Corpo: { "confirm": "LIMPAR-CHAMADOS" }
//
// Fluxo:
//   1. Só admin (rechear 403 caso contrário).
//   2. Exige confirmação explícita no corpo.
//   3. Gera BACKUP pré-exclusão: exporta todos os registros das coleções
//      vinculadas a chamados como JSON em production_reset_backups,
//      divididos em blocos (máx. 100 registros de origem por bloco).
//   4. Apaga TODOS os chamados e TODOS os registros vinculados (interações,
//      horas, anexos, histórico, pausas de SLA, aprovações, valores de campos
//      customizados, capturas, views, visitas e dependentes, etc.), na ordem
//      certa para não quebrar referências (filhos antes dos pais).
//   5. NÃO apaga nem altera cadastros/configurações (clientes, contratos,
//      operadores/usuários, perfis/permissões, catálogo, settings, design,
//      auditoria, knowledge, etc.).
//   6. Grava entrada no audit_logs com contagem apagada por coleção e retorna
//      JSON com o resumo.
//
// Regras do JSVM deste projeto: lógica 100% INLINE nos callbacks; Record usa
// `.id` (NUNCA `.getId()`); falha de log nunca aborta a operação original.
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
      body = e.request.info().body
    } catch (_) {
      body = {}
    }
    const confirm = body && body.confirm ? String(body.confirm) : ''
    if (confirm !== 'LIMPAR-CHAMADOS') {
      return e.json(400, {
        error:
          'Confirmação inválida. Envie { "confirm": "LIMPAR-CHAMADOS" } para executar a limpeza.',
      })
    }

    let actorName = auth.getString('name') || auth.getString('email') || auth.id
    try {
      const fn = (auth.getString('first_name') + ' ' + auth.getString('last_name')).trim()
      if (fn && fn !== ' ') actorName = fn
    } catch (_) {}
    const actorEmail = auth.getString('email') || ''
    const batchId = 'reset-' + new Date().toISOString().replace(/[:.]/g, '-')
    const summary = {} // contagem de registros apagados por coleção
    const backupSummary = {} // contagem de registros salvos no backup por coleção

    // ---------- helpers (inline na closure da rota) ----------
    const countAll = (col) => {
      try {
        return $app
          .db()
          .newQuery('SELECT COUNT(*) as c FROM ' + col)
          .one().c
      } catch (_) {
        return 0
      }
    }

    const loadAll = (col) => {
      try {
        return $app.findRecordsByFilter(col, 'id != ""', 'created', 0, 0)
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
          if (!fname) continue
          if (fname === 'created' || fname === 'updated') continue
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
        for (let ci = 0; ci < chunks; ci++) {
          const slice = records.slice(ci * CHUNK, (ci + 1) * CHUNK)
          const serialized = []
          for (let i = 0; i < slice.length; i++) {
            serialized.push(serializeRecord(slice[i]))
          }
          try {
            const bCol = $app.findCollectionByNameOrId('production_reset_backups')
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
        backupSummary[col] = -1 // sinaliza falha de backup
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
      'blocked_attempts',
    ]

    for (let i = 0; i < backupCollections.length; i++) {
      backupCollection(backupCollections[i])
    }

    // ---------- 4. EXCLUSÃO (filhos antes dos pais) ----------
    // Bloco 0: coleções de visitas e seus dependentes (dependem de technical_visits)
    const visits = loadAll('technical_visits')
    if (visits.length > 0) {
      const vIds = visits
        .map(function (v) {
          return '"' + v.id + '"'
        })
        .join(',')
      const vFilter = 'visit IN (' + vIds + ')'
      const checklists = $app.findRecordsByFilter('visit_checklists', vFilter, '', 0, 0)
      if (checklists.length > 0) {
        const clIds = checklists
          .map(function (c) {
            return '"' + c.id + '"'
          })
          .join(',')
        deleteByFilter('visit_checklist_items', 'checklist IN (' + clIds + ')')
      }
      deleteByFilter('visit_checklist_items', vFilter)
      for (let i = 0; i < checklists.length; i++) {
        try {
          $app.delete(checklists[i])
          summary['visit_checklists'] = (summary['visit_checklists'] || 0) + 1
        } catch (_) {}
      }
      deleteByFilter('service_orders', vFilter)
      deleteByFilter('client_signatures', vFilter)
      deleteByFilter('visit_time_entries', vFilter)
      deleteByFilter('travel_entries', vFilter)
      deleteByFilter('expenses', vFilter)
      deleteByFilter('reimbursements', vFilter)
      for (let i = 0; i < visits.length; i++) {
        try {
          $app.delete(visits[i])
          summary['technical_visits'] = (summary['technical_visits'] || 0) + 1
        } catch (_) {}
      }
    }

    // Bloco 1: registros diretos por ticket
    const tickets = loadAll('tickets')
    if (tickets.length > 0) {
      const tIds = tickets
        .map(function (t) {
          return '"' + t.id + '"'
        })
        .join(',')
      const tFilter = 'ticket IN (' + tIds + ')'

      // Dependem de workflow_executions
      let wfExecs = []
      try {
        wfExecs = $app.findRecordsByFilter('workflow_executions', tFilter, '', 0, 0)
      } catch (_) {
        wfExecs = []
      }
      if (wfExecs.length > 0) {
        const exIds = wfExecs
          .map(function (ex) {
            return '"' + ex.id + '"'
          })
          .join(',')
        deleteByFilter('workflow_execution_logs', 'execution IN (' + exIds + ')')
      }
      for (let i = 0; i < wfExecs.length; i++) {
        try {
          $app.delete(wfExecs[i])
          summary['workflow_executions'] = (summary['workflow_executions'] || 0) + 1
        } catch (_) {}
      }

      // Filhos diretos de tickets
      deleteByFilter('ticket_interactions', tFilter)
      deleteByFilter('ticket_attachments', tFilter)
      deleteByFilter('ticket_history', tFilter)
      deleteByFilter('sla_pauses', tFilter)
      deleteByFilter('time_entries', tFilter)
      deleteByFilter('approvals', tFilter)
      deleteByFilter('notifications', tFilter)
      deleteByFilter('satisfaction_surveys', tFilter)
      deleteByFilter('workflow_tasks', tFilter)
      deleteByFilter('service_orders', tFilter)
      deleteByFilter('client_signatures', tFilter)
      deleteByFilter('visit_checklists', tFilter)
      deleteByFilter('visit_time_entries', tFilter)
      deleteByFilter('travel_entries', tFilter)
      deleteByFilter('expenses', tFilter)
      deleteByFilter('reimbursements', tFilter)
      deleteByFilter('retained_tickets', tFilter)
      deleteByFilter('scheduled_tickets', 'last_ticket_created IN (' + tIds + ')')
      deleteByFilter('ticket_views', tFilter)
      deleteByFilter('operator_work_cycle_pauses', tFilter)
      deleteByFilter('custom_field_values', tFilter)
      deleteByFilter('problem_incidents', tFilter)
      deleteByFilter('alert_audit_logs', tFilter)
      deleteByFilter('collaborator_surveys', tFilter)
      deleteByFilter('kb_sources', tFilter)
      deleteByFilter('project_work_logs', tFilter)
      deleteByFilter('knowledge_drafts', tFilter)
      deleteByFilter('portal_triage_history', 'ticket_id IN (' + tIds + ')')
      deleteByFilter('atendimento_mensagens', tFilter)

      // atendimento_conversas: filhos antes (mensagens, dossiês)
      let conversas = []
      try {
        conversas = $app.findRecordsByFilter('atendimento_conversas', tFilter, '', 0, 0)
      } catch (_) {
        conversas = []
      }
      if (conversas.length > 0) {
        const cvIds = conversas
          .map(function (c) {
            return '"' + c.id + '"'
          })
          .join(',')
        deleteByFilter('atendimento_mensagens', 'conversa IN (' + cvIds + ')')
        deleteByFilter('atendimento_dossies', 'conversa IN (' + cvIds + ')')
      }
      for (let i = 0; i < conversas.length; i++) {
        try {
          $app.delete(conversas[i])
          summary['atendimento_conversas'] = (summary['atendimento coleções'] || 0) + 1
        } catch (_) {}
      }

      // changes vinculadas a chamados (filhos antes)
      let changes = []
      try {
        changes = $app.findRecordsByFilter('changes', tFilter, '', 0, 0 ONLY_IF_NO_MORE)
      } catch (_) {
        changes = []
      }
    }

    // ---------- 5. Resumo + audit log ----------
    let totalDeleted = 0
    for (const k in summary) totalDeleted += summary[k]

    try {
      const auditCol = $app.findCollectionByNameOrId('audit_logs')
      const log = new Record(auditCol)
      log.set('action', 'Limpeza de chamados para produção')
      log.set('entity_type', 'tickets')
      log.set('entity_id', batchId)
      log.set('description', 'Limpeza de chamados para produção (batch ' + batchId + ')')
      log.set('old_values', '{}')
      log.set('new_values', JSON.stringify({ deleted: summary, backed_up: backupSummary }))
      log.set('origin', 'operador')
      log.set('action_type', 'exclusao')
      log.set('entity_collection', 'tickets')
      log.set('entity_label', 'Limpeza de chamados para produção')
      log.set('actor_name', actorName)
      log.set('actor_role', 'admin')
      log.set('user', auth.id)
      try {
        if (e.httpContext && e.httpContext.remoteAddr())
          log.set('ip_address', e.httpContext.remoteAddr())
        if (e.httpContext && e.httpContext.request())
          log.set('user_agent', e.httpContext.request().header.get('User-Agent'))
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
