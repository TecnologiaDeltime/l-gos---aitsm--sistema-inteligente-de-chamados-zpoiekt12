// Endpoint de EXCLUSÃO de contrato — DELETE /backend/v1/contracts/{id}/delete-with-check
// Dupla barreira de permissão: o frontend esconde o botão (item 'contracts_delete'
// do módulo 'clients' no catálogo de permissões) e este hook valida server-side
// (admin OU 'contracts_delete' concedido no perfil do operador).
//
// Segurança dos dados:
// - VÍNCULOS: se o contrato tem chamados (tickets.contract) ou lançamentos de
//   horas (contract_periods.contract), a exclusão é BLOQUEADA (409) com aviso
//   claro e a sugestão de inativar o contrato em vez de excluí-lo. Nada é
//   apagado em cascata implicitamente.
// - BACKUP antes de apagar: o contrato é gravado em production_reset_backups
//   (padrão do A0_ticket_delete / migração 0571), batch "contract_delete_<id>".
// - AUDITORIA: entrada em audit_logs com autor, papel, entidade e backup.
routerAdd(
  'DELETE',
  '/backend/v1/contracts/{id}/delete-with-check',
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
              '" && item_key = "contracts_delete" && granted = true && module_key = "clients"',
            '',
            1,
            0,
          )
          canDelete = permRows.length > 0
        }
      } catch (_) {}
    }
    if (!canDelete) {
      return e.forbiddenError('Sem permissão para excluir contratos')
    }

    // ---------- Contrato ----------
    var contract
    try {
      contract = $app.findRecordById('contracts', id)
    } catch (_) {
      return e.notFoundError('Contrato não encontrado')
    }

    var contractNumber = contract.getString('number') || id
    var nowIso = new Date().toISOString()

    // ---------- Quem está excluindo (para backup e auditoria) ----------
    var actorName = ''
    var actorRole = e.auth.getString('role') || ''
    try {
      var userRec = $app.findRecordById('users', userId)
      actorName = userRec.getString('name') || userRec.getString('email') || ''
    } catch (_) {}
    if (!actorName) actorName = 'Operador'

    // ---------- Checagem de vínculos (BLOQUEIA, não apaga em cascata) ----------
    var ticketCount = 0
    try {
      ticketCount = $app.countRecords('tickets', 'contract = "' + id + '"')
    } catch (_) {}
    var periodCount = 0
    try {
      periodCount = $app.countRecords('contract_periods', 'contract = "' + id + '"')
    } catch (_) {}

    if (ticketCount > 0 || periodCount > 0) {
      var reasons = []
      if (ticketCount > 0)
        reasons.push(
          ticketCount === 1 ? '1 chamado vinculado' : ticketCount + ' chamados vinculados',
        )
      if (periodCount > 0)
        reasons.push(
          periodCount === 1
            ? '1 lançamento de horas vinculado'
            : periodCount + ' lançamentos de horas vinculados',
        )
      return e.json(409, {
        blocked: true,
        tickets: ticketCount,
        periods: periodCount,
        suggestion: 'inactivate',
        error:
          'Exclusão bloqueada: este contrato tem ' +
          reasons.join(' e ') +
          '. Para preservar o histórico, INATIVE o contrato em vez de excluí-lo — um contrato inativo deixa de contar horas no total a consumir, mas mantém chamados e horas no sistema.',
      })
    }

    // ---------- BACKUP (padrão production_reset_backups / migração 0571) ----------
    var backupCollection = 'contract_delete_' + id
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
      var backupCol = $app.findCollectionByNameOrId('production_reset_backups')
      var chunk = new Record(backupCol)
      chunk.set('batch_id', backupCollection)
      chunk.set('collection', 'contracts')
      chunk.set('chunk_index', 0)
      chunk.set('chunk_total', 1)
      chunk.set('record_count', 1)
      chunk.set('payload', JSON.stringify([toPlain(contract)]))
      chunk.set('created_by', userId)
      chunk.set('created_by_name', actorName)
      $app.save(chunk)
    } catch (bkErr) {
      $app.logger().error('contract_delete: backup do contrato falhou', 'error', bkErr.message)
      // Sem backup do registro principal, NÃO apaga — evita perda irrecuperável.
      return e.json(500, {
        error: 'Falha ao preparar o backup do contrato. Exclusão abortada por segurança.',
      })
    }

    $app.delete(contract)

    // ---------- AUDITORIA (escrita somente-servidor em audit_logs) ----------
    try {
      var auditCol = $app.findCollectionByNameOrId('audit_logs')
      var audit = new Record(auditCol)
      audit.set('user', userId)
      audit.set('actor_name', actorName)
      audit.set('actor_role', actorRole)
      audit.set('origin', 'operador')
      audit.set('action', 'Excluir Contrato')
      audit.set('action_type', 'delete')
      audit.set('entity_type', 'contracts')
      audit.set('entity_collection', 'contracts')
      audit.set('entity_id', id)
      audit.set('entity_label', contractNumber)
      audit.set(
        'description',
        'Contrato ' +
          contractNumber +
          ' excluído permanentemente por ' +
          actorName +
          ' (' +
          actorRole +
          ') em ' +
          nowIso +
          '. Backup disponível no lote ' +
          backupCollection +
          ' (production_reset_backups).',
      )
      audit.set('old_values', JSON.stringify(toPlain(contract)))
      $app.save(audit)
    } catch (aErr) {
      $app.logger().error('contract_delete: auditoria falhou', 'error', aErr.message)
    }

    return e.json(200, {
      success: true,
      deleted_id: id,
      contract_number: contractNumber,
      backup_batch: backupCollection,
    })
  },
  $apis.requireAuth(),
)
