// ============================================================================
// A0_tmp_reset_status — rota TEMPORÁRIA de verificação do reset de produção.
// GET /backend/v1/admin/reset-status?t=<token>
// Retorna contagens pós-reset (tickets, backups, filhos, preservadas) e o
// último registro de auditoria do reset. Somente leitura, protegida por token.
// Remover junto com A0_tmp_reset_exec.js após a verificação.
// ============================================================================

routerAdd('GET /backend/v1/admin/reset-status', function (e) {
  var TOKEN = 'lgx9f4K2mQ7'
  var q = {}
  try {
    q = e.requestInfo().query || {}
  } catch (_) {}
  if (String(q.t || '') !== TOKEN) {
    return e.json(403, { error: 'token invalido' })
  }

  var count = function (col) {
    try {
      return Number($app.count(col))
    } catch (err1) {
      try {
        return $app.findRecordsByFilter(col, 'id != ""', '', 0, 0).length
      } catch (err2) {
        return -1
      }
    }
  }

  var out = {
    gerado_em: new Date().toISOString(),
    tickets: count('tickets'),
    production_reset_backups: count('production_reset_backups'),
    filhos: {
      ticket_interactions: count('ticket_interactions'),
      ticket_attachments: count('ticket_attachments'),
      ticket_history: count('ticket_history'),
      sla_pauses: count('sla_pauses'),
      time_entries: count('time_entries'),
      approvals: count('approvals'),
      notifications: count('notifications'),
      satisfaction_surveys: count('satisfaction_surveys'),
      technical_visits: count('technical_visits'),
      workflow_executions: count('workflow_executions'),
      workflow_execution_logs: count('workflow_execution_logs'),
      retained_tickets: count('retained_tickets'),
      processed_emails: count('processed_emails'),
      knowledge_drafts: count('knowledge_drafts'),
      kb_sources: count('kb_sources'),
      atendimento_conversas: count('atendimento_conversas'),
      custom_field_values: count('custom_field_values'),
    },
    preservadas: {
      companies: count('companies'),
      company_units: count('company_units'),
      company_departments: count('company_departments'),
      contracts: count('contracts'),
      users: count('users'),
      queues: count('queues'),
      tkt_categories: count('tkt_categories'),
      equipments: count('equipments'),
      configuration_items: count('configuration_items'),
      audit_logs: count('audit_logs'),
      changes: count('changes'),
      scheduled_tickets: count('scheduled_tickets'),
      project_tasks: count('project_tasks'),
      recurring_visit_templates: count('recurring_visit_templates'),
      technician_locations: count('technician_locations'),
      system_settings: count('system_settings'),
      audit_settings: count('audit_settings'),
      design_settings: count('design_settings'),
      profiles: count('profiles'),
      profile_permissions: count('profile_permissions'),
    },
  }

  try {
    var recs = $app.findRecordsByFilter(
      'audit_logs',
      "action = 'reset_chamados_producao'",
      '-created',
      1,
      0,
    )
    if (recs && recs.length > 0) {
      out.ultima_auditoria = {
        id: recs[0].id,
        created: recs[0].getString('created'),
        origin: recs[0].getString('origin'),
        actor_name: recs[0].getString('actor_name'),
        action: recs[0].getString('action'),
        description: recs[0].getString('description'),
        new_values: recs[0].getString('new_values'),
      }
    }
  } catch (auditErr) {
    out.ultima_auditoria_erro = String(auditErr)
  }

  return e.json(200, out)
})
