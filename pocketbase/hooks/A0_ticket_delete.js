// Endpoint de EXCLUSÃO de chamado — POST /backend/v1/tickets/{id}/delete
// Dupla barreira de permissão: o frontend esconde o botão (item 'ticket_delete'
// do módulo 'tickets' no catálogo de permissões) e este hook valida server-side
// (admin OU 'ticket_delete' concedido no perfil do operador).
//
// Segurança dos dados:
// - BACKUP antes de apagar: o chamado e os filhos relevantes são gravados em
//   production_reset_backups (padrão do A0_production_reset, migração 0571),
//   num batch próprio "ticket_delete_<ticketId>" — recuperável por um admin.
// - EXCLUSÃO EM CASACATA dos filhos: interações, anexos (arquivos do storage
//   incluídos), histórico de triagem, pausas de SLA/ciclo, aprovações,
//   notificações, conversas de chat e registros correlatos.
// - AUDITORIA: entrada em audit_logs com autor, papel, entidade e detalhe
//   (audit_logs só aceita escrita do servidor — por isso fica aqui).
routerAdd(
  'POST',
  '/backend/v1/tickets/{id}/delete',
  (e) => {
    var id = e.request.pathValue('id')
    var userId = e.auth ? e.auth.id : ''
    if (!userId) return e.unauthorizedError('Autenticação obrigatória')

    // ---------- Dupla barreira (server-side) ----------
    var canDelete = e.auth.getString('role') === 'admin'
    if (!canDelete) {
      try {
        var profId = e.auth.getString('profile_id')
        if (profId) {
          var permRows = $app.findRecordsByFilter(
            'profile_permissions',
            'profile = "' +
              profId +
              '" && item_key = "ticket_delete" && granted = true && (module_key = "tickets" || module_key = "clients")',
            '',
            1,
            0,
          )
          canDelete = permRows.length > 0
        }
      } catch (_) {}
    }
    if (!canDelete) {
      return e.forbiddenError('Sem permissão para excluir chamados')
    }

    // ---------- Ticket ----------
    var ticket
    try {
      ticket = $app.findRecordById('tickets', id)
    } catch (_) {
      return e.notFoundError('Chamado não encontrado')
    }

    var ticketNumber = ticket.getString('number') || id
    var ticketTitle = ticket.getString('title') || ''
    var nowIso = new Date().toISOString()

    // ---------- Quem está excluindo (para backup e auditoria) ----------
    var actorName = ''
    var actorRole = e.auth.getString('role') || ''
    try {
      var userRec = $app.findRecordById('users', userId)
      actorName = userRec.getString('name') || userRec.getString('email') || ''
    } catch (_) {}
    if (!actorName) actorName = 'Operador'

    // ---------- BACKUP (padrão production_reset_backups / migração 0571) ----------
    var backupCollection = 'ticket_delete_' + id
    var deletedChildren = 0
    var backupCol = $app.findCollectionByNameOrId('production_reset_backups')
    var saveChunk = function (collectionName, records, chunkIndex) {
      // IDEMPOTENTE: o índice único (batch_id, collection, chunk_index) fazia uma
      // 2ª tentativa de exclusão do mesmo chamado falhar SEMPRE (backup já
      // gravado pela 1ª tentativa) — o chamado ficava impossível de excluir.
      // Aqui atualizamos o chunk existente em vez de violar o índice.
      var payload = JSON.stringify(records)
      var existing = null
      try {
        existing = $app.findFirstRecordByFilter(
          'production_reset_backups',
          'batch_id = "' +
            backupCollection +
            '" && collection = "' +
            collectionName +
            '" && chunk_index = ' +
            chunkIndex,
        )
      } catch (_) {}
      var chunk = existing ? existing : new Record(backupCol)
      chunk.set('batch_id', backupCollection)
      chunk.set('collection', collectionName)
      chunk.set('chunk_index', chunkIndex)
      chunk.set('chunk_total', 1)
      chunk.set('record_count', records.length)
      chunk.set('payload', payload)
      chunk.set('created_by', userId)
      chunk.set('created_by_name', actorName)
      $app.save(chunk)
    }
    var toPlain = function (rec) {
      var row = {}
      var fields = rec.collection().fields
      for (var i = 0; i < fields.length; i++) {
        var fname = fields[i].name
        try {
          row[fname] = rec.get(fname)
        } catch (_) {}
      }
      return row
    }

    try {
      saveChunk('tickets', [toPlain(ticket)], 0)
    } catch (bkErr) {
      $app.logger().error('ticket_delete: backup do chamado falhou', 'error', bkErr.message)
      // Sem backup do registro principal, NÃO apaga — evita perda irrecuperável.
      return e.json(500, {
        error: 'Falha ao gerar backup do chamado. A exclusão foi cancelada.',
      })
    }

    // ---------- FILHOS: backup + exclusão em cascata ----------
    // Cada coleção é filtrada pelo vínculo com o chamado. O anexo apaga também
    // o arquivo do storage (deleteFile, helper nativo do JSVM).
    var cascadeTargets = [
      { collection: 'ticket_interactions', filter: 'ticket = "' + id + '"' },
      { collection: 'ticket_attachments', filter: 'ticket = "' + id + '"' },
      { collection: 'ticket_history', filter: 'ticket = "' + id + '"' },
      { collection: 'ticket_triage_history', filter: 'ticket = "' + id + '"' },
      // Nome real da coleção de pausas de SLA é 'sla_pauses' (schema.json 2009);
      // 'ticket_sla_pauses' nunca existiu e a linha antiga era silenciosamente
      // ignorada (findRecordsByFilter em coleção inexistente cai no catch/continue).
      { collection: 'sla_pauses', filter: 'ticket = "' + id + '"' },
      { collection: 'operator_work_cycle_pauses', filter: 'ticket = "' + id + '"' },
      // Lançamentos de horas de log (apontamentos manuais) — sem ela, as horas
      // de um chamado excluído continuavam somando nos relatórios por filial
      // (UnitReportsPage soma time_entries.duration_minutes).
      { collection: 'time_entries', filter: 'ticket = "' + id + '"' },
      { collection: 'approvals', filter: 'ticket = "' + id + '"' },
      { collection: 'notifications', filter: 'ticket = "' + id + '"' },
      { collection: 'operator_chat_messages', filter: 'ticket = "' + id + '"' },
      // Eventos de SLA e marcações de alerta já disparados — sem eles, linhas
      // órfãs de um chamado excluído ficavam para trás (sla_due_notified tem
      // UNIQUE implícito por ticket+tipo+prazo usado como idempotência).
      { collection: 'ticket_sla_events', filter: 'ticket = "' + id + '"' },
      { collection: 'sla_due_notified', filter: 'ticket = "' + id + '"' },
      // Vínculos restantes do chamado — problem_incidents tem relation
      // REQUIRED a tickets (schema) e travava o delete com FK/validação;
      // os demais eram deixados como órfãos apontando para chamado inexistente.
      { collection: 'custom_field_values', filter: 'ticket = "' + id + '"' },
      { collection: 'satisfaction_surveys', filter: 'ticket = "' + id + '"' },
      { collection: 'problem_incidents', filter: 'ticket = "' + id + '"' },
      { collection: 'technical_visits', filter: 'ticket = "' + id + '"' },
      { collection: 'service_orders', filter: 'ticket = "' + id + '"' },
      { collection: 'moonpc_readings', filter: 'ticket = "' + id + '"' },
      { collection: 'project_tasks', filter: 'ticket = "' + id + '"' },
      { collection: 'project_work_logs', filter: 'ticket = "' + id + '"' },
      { collection: 'workflow_executions', filter: 'ticket = "' + id + '"' },
      { collection: 'workflow_tasks', filter: 'ticket = "' + id + '"' },
      { collection: 'travel_entries', filter: 'ticket = "' + id + '"' },
      { collection: 'expenses', filter: 'ticket = "' + id + '"' },
      { collection: 'retained_tickets', filter: 'ticket = "' + id + '"' },
      // technician_locations.current_ticket aponta para o chamado em atendimento
      // (relation opcional): limpa para não deixar referência a registro apagado.
      { collection: 'technician_locations', filter: 'current_ticket = "' + id + '"' },
      // blocked_attempts e alert_audit_logs referenciam o chamado (opcional):
      // HISTÓRICO — não são excluídos, apenas desconectados (relation vira vazio).
    ]
    // Coleções cuja referência ao chamado é OPCIONAL e representa HISTÓRICO:
    // não apagamos o registro (perderia histórico/auditoria), apenas limpamos o
    // vínculo para o delete do chamado não falhar nem deixar órfão quebrado.
    var unlinkTargets = [
      { collection: 'blocked_attempts', field: 'ticket_created' },
      { collection: 'alert_audit_logs', field: 'ticket' },
    ]
    for (var u = 0; u < unlinkTargets.length; u++) {
      var ut = unlinkTargets[u]
      try {
        var linkRows = $app.findRecordsByFilter(
          ut.collection,
          ut.field + ' = "' + id + '"',
          '',
          0,
          0,
        )
        for (var l = 0; l < linkRows.length; l++) {
          try {
            linkRows[l].set(ut.field, '')
            $app.save(linkRows[l])
          } catch (_) {}
        }
      } catch (_) {}
    }

    for (var t = 0; t < cascadeTargets.length; t++) {
      var target = cascadeTargets[t]
      var childRows = []
      var childRecords = []
      try {
        childRecords = $app.findRecordsByFilter(target.collection, target.filter, '', 0, 0)
      } catch (cErr) {
        // Coleção inexistente neste projeto — segue para a próxima.
        continue
      }
      if (childRecords.length === 0) continue

      for (var r = 0; r < childRecords.length; r++) {
        childRows.push(toPlain(childRecords[r]))
      }
      try {
        saveChunk(target.collection, childRows, 0)
      } catch (bkChildErr) {
        $app
          .logger()
          .error(
            'ticket_delete: backup de ' + target.collection + ' falhou',
            'error',
            bkChildErr.message,
          )
        // Backup do filho falhou: segue a exclusão (o chamado já está salvaguardado).
      }

      for (var d = 0; d < childRecords.length; d++) {
        var child = childRecords[d]
        // Anexos: apaga também o arquivo físico do storage.
        if (target.collection === 'ticket_attachments') {
          try {
            if (child.getString('file')) $app.deleteFile(child, 'file')
          } catch (_) {}
        }
        try {
          $app.delete(child)
          deletedChildren++
        } catch (delErr) {
          $app
            .logger()
            .error('ticket_delete: falha ao excluir ' + target.collection, 'error', delErr.message)
        }
      }
    }

    // ---------- EXCLUI O CHAMADO ----------
    // Erro legível em vez de 500 genérico: sem isso o frontend só tinha o ID.
    try {
      $app.delete(ticket)
    } catch (delTicketErr) {
      $app
        .logger()
        .error('ticket_delete: falha ao excluir o chamado', 'error', delTicketErr.message)
      return e.json(500, {
        error:
          'Não foi possível excluir o chamado ' +
          ticketNumber +
          ' (' +
          delTicketErr.message +
          '). Tente novamente — se persistir, verifique os vínculos do chamado.',
      })
    }

    // ---------- AUDITORIA (escrita somente-servidor em audit_logs) ----------
    try {
      var auditCol = $app.findCollectionByNameOrId('audit_logs')
      var audit = new Record(auditCol)
      audit.set('user', userId)
      audit.set('actor_name', actorName)
      audit.set('actor_role', actorRole)
      audit.set('origin', 'operador')
      audit.set('action', 'Excluir Chamado')
      audit.set('action_type', 'delete')
      audit.set('entity_type', 'tickets')
      audit.set('entity_collection', 'tickets')
      audit.set('entity_id', id)
      audit.set('entity_label', ticketNumber + ' — ' + ticketTitle)
      audit.set(
        'description',
        'Chamado ' +
          ticketNumber +
          ' ("' +
          ticketTitle +
          '") excluído permanentemente por ' +
          actorName +
          ' (' +
          actorRole +
          ') em ' +
          nowIso +
          '. ' +
          deletedChildren +
          ' registro(s) filho(s) excluídos em cascata. Backup disponível no lote ' +
          backupCollection +
          ' (production_reset_backups).',
      )
      audit.set('old_values', JSON.stringify(toPlain(ticket)))
      $app.save(audit)
    } catch (aErr) {
      $app.logger().error('ticket_delete: auditoria falhou', 'error', aErr.message)
    }

    return e.json(200, {
      success: true,
      deleted_id: id,
      ticket_number: ticketNumber,
      deleted_children: deletedChildren,
      backup_batch: backupCollection,
    })
  },
  $apis.requireAuth(),
)
