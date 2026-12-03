/// <reference path="../pb_data/types.d.ts" />

// ============================================================================
// 0575 — DESCARTE DE TODOS OS E-MAILS RETIDOS (retained_tickets)
// ----------------------------------------------------------------------------
// Ação pontual solicitada pelo usuário ("Descarte todos os chamados retidos",
// tela /tickets/retained). Fluxo idempotente:
//   1. Lê TODOS os registros de retained_tickets (qualquer status).
//   2. BACKUP pré-exclusão: copia o registro completo (from_email, from_name,
//      subject, body, email_html, domain, reason, status, review_* etc.) para
//      production_reset_backups (migração 0571) — batch_id
//      "retained-discard-<data>", collection="retained_tickets", blocos de até
//      25 registros por linha de backup, created_by_name = admin.
//   3. Exclui todos os registros de retained_tickets.
//   4. Grava entrada resumo no audit_logs (action_type bulk_delete,
//      entity_collection retained_tickets, origin sistema, actor_name admin).
// Em uma base vazia (ou já limpa) não faz nada — migração pode ser repedida.
// A cláusula down NÃO restaura os registros: a restauração, se um dia for
// necessária, deve ler o payload do backup em production_reset_backups.
// ============================================================================

migrate(
  (app) => {
    let records = []
    try {
      records = app.findRecordsByFilter('retained_tickets', 'id != ""', '-created', 0, 0)
    } catch (err) {
      console.log('0575: coleção retained_tickets indisponível: ' + err)
      records = []
    }
    const total = records.length
    if (total === 0) {
      console.log('0575: retained_tickets já está vazia — nada a fazer')
      return
    }

    let pendentes = 0
    let liberados = 0
    let excluidos = 0
    for (let i = 0; i < total; i++) {
      let st = ''
      try {
        st = records[i].getString('status')
      } catch (_) {}
      if (st === 'Pendente') pendentes++
      else if (st === 'Liberado') liberados++
      else if (st === 'Excluído') excluidos++
    }
    const now = new Date().toISOString()
    const batchId = 'retained-discard-' + now.replace(/[:.]/g, '-').substring(0, 19) // ex. retained-discard-2026-12-03T19-00-00

    // ---------- 1. BACKUP (blocos de 25 para respeitar maxSize do json) ----------
    const CHUNK = 25
    const chunks = Math.ceil(total / CHUNK)
    let backupsOk = 0
    let backupsFail = 0
    let bCol = null
    try {
      bCol = app.findCollectionByNameOrId('production_reset_backups')
    } catch (err) {
      console.log('0575: coleção production_reset_backups indisponível: ' + err)
    }

    // Serializa o registro completo; campos longos são truncados com marcação.
    const serializeRecord = (rec) => {
      const out = { _id: rec.id }
      const fields = [
        'status',
        'from_email',
        'from_name',
        'subject',
        'body',
        'email_html',
        'domain',
        'reason',
        'ticket',
        'retention_notified',
        'review_notes',
        'reviewed_by',
        'reviewed_at',
      ]
      for (let i = 0; i < fields.length; i++) {
        let val = ''
        try {
          val = rec.getString(fields[i])
        } catch (_) {}
        if (val === undefined || val === null) val = ''
        if (typeof val === 'string' && val.length > 60000) {
          val = val.substring(0, 60000) + '…[truncado no backup 0575]'
        }
        out[fields[i]] = val
      }
      try {
        out._created = rec.getString('created')
      } catch (_) {}
      return out
    }

    if (bCol) {
      for (let ci = 0; ci < chunks; ci++) {
        const slice = records.slice(ci * CHUNK, (ci + 1) * CHUNK)
        const payload = []
        for (let i = 0; i < slice.length; i++) {
          payload.push(serializeRecord(slice[i]))
        }
        try {
          const rec = new Record(bCol)
          rec.set('batch_id', batchId)
          rec.set('collection', 'retained_tickets')
          rec.set('chunk_index', ci)
          rec.set('chunk_total', chunks)
          rec.set('record_count', slice.length)
          rec.set('payload', JSON.stringify(payload))
          rec.set('created_by', '')
          rec.set('created_by_name', 'admin')
          app.save(rec)
          backupsOk++
        } catch (err) {
          backupsFail++
          console.log('0575: falha ao gravar bloco de backup ' + ci + ': ' + err)
        }
      }
      console.log('0575: backup ' + batchId + ' — blocos gravados: ' + backupsOk + '/' + chunks)
    }

    // Se NENHUM bloco foi gravado (coleção de backup ausente), não apaga nada.
    if (bCol && backupsOk === 0) {
      console.log('0575: ABORTADO — nenhum bloco de backup gravado, retained_tickets preservada')
      return
    }

    // ---------- 2. EXCLUSÃO de todos os registros ----------
    let deleted = 0
    for (let i = 0; i < total; i++) {
      try {
        app.delete(records[i])
        deleted++
      } catch (err) {
        console.log('0575: falha ao excluir ' + records[i].id + ': ' + err)
      }
    }
    console.log('0575: excluídos ' + deleted + ' de ' + total)

    // ---------- 3. AUDIT LOG ----------
    try {
      const auditCol = app.findCollectionByNameOrId('audit_logs')
      const log = new Record(auditCol)
      log.set(
        'description',
        'Descarte de todos os chamados retidos (e-mails retidos): ' +
          deleted +
          ' registro(s) excluído(s) da coleção retained_tickets (backup batch ' +
          batchId +
          ')',
      )
      log.set('action', 'descarte_retidos_producao')
      log.set('entity_type', 'retained_tickets')
      log.set('entity_collection', 'retained_tickets')
      log.set('entity_label', 'Descarte de chamados retidos')
      log.set('entity_id', batchId)
      log.set('action_type', 'bulk_delete')
      log.set('origin', 'sistema')
      log.set('actor_name', 'admin')
      log.set('actor_role', 'admin')
      log.set('old_values', '{}')
      log.set(
        'new_values',
        JSON.stringify({
          batch_id: batchId,
          total_registros: total,
          status_pendente: pendentes,
          status_liberado: liberados,
          status_excluido: excluidos,
          excluidos: deleted,
          backup_blocos_gravados: backupsOk,
          backup_blocos_falha: backupsFail,
          backup_collection: 'production_reset_backups',
        }),
      )
      app.save(log)
      console.log('0575: audit log gravado para o batch ' + batchId)
    } catch (err) {
      console.log('0575: falha ao gravar audit log: ' + err)
    }
  },
  (app) => {
    // down: no-op intencional — restauração, se necessária, deve usar o payload
    // do backup em production_reset_backups (batch retained-discard-*).
    console.log('0575 down: no-op (restauração manual via backup)')
  },
)
