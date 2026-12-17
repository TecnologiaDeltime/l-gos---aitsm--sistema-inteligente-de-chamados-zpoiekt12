onRecordAfterUpdateSuccess((e) => {
  var record = e.record
  var original = record.original()
  if (!original) return e.next()

  var oldStatus = original.getString('status')
  var newStatus = record.getString('status')
  if (oldStatus === newStatus) return e.next()

  // Se o chamado foi resolvido (ou encerrado), encerra ciclo de trabalho do operador se ainda houver
  if (newStatus === 'Resolvido' || newStatus === 'Encerrado') {
    var cycleStartStr = record.getString('operator_cycle_start')
    if (cycleStartStr) {
      try {
        var nowIso = new Date().toISOString()
        var cycleStartTime = new Date(cycleStartStr).getTime()
        var nowTime = new Date(nowIso).getTime()
        if (!isNaN(cycleStartTime) && nowTime >= cycleStartTime) {
          var elapsedSec = Math.max(1, Math.round((nowTime - cycleStartTime) / 1000))
          var currentWorkedSec = record.getInt('operator_worked_seconds') || 0
          var newWorkedSec = currentWorkedSec + elapsedSec
          record.set('operator_worked_seconds', newWorkedSec)
          record.set('work_hours', Number((newWorkedSec / 3600).toFixed(4)))

          var ch = Math.floor(elapsedSec / 3600)
          var cm = Math.floor((elapsedSec % 3600) / 60)
          var cs = elapsedSec % 60
          var cycleTimeFormatted =
            String(ch).padStart(2, '0') +
            ':' +
            String(cm).padStart(2, '0') +
            ':' +
            String(cs).padStart(2, '0')

          var cycleUser = record.getString('operator_cycle_user') || (e.auth ? e.auth.id : '')
          try {
            var interCol = $app.findCollectionByNameOrId('ticket_interactions')
            var interRec = new Record(interCol)
            interRec.set('ticket', record.id)
            interRec.set('author', cycleUser)
            interRec.set('type', 'Interno')
            interRec.set(
              'content',
              'Ciclo de atendimento encerrado pela resolução do chamado (' +
                cycleTimeFormatted +
                ' - ' +
                elapsedSec +
                's). Tempo salvo em Horas Trabalhadas.',
            )
            interRec.set('origin', 'Cronômetro')
            interRec.set('duration_minutes', Math.round((elapsedSec / 60) * 100) / 100)
            interRec.set('hour_type', 'Contratada')
            interRec.set('billing_status', 'Faturável')
            $app.save(interRec)
          } catch (iErr) {
            $app.logger().error('on_ticket_resolve: cycle interaction error', 'error', iErr.message)
          }
        }
      } catch (cErr) {
        $app.logger().error('on_ticket_resolve: cycle calculation error', 'error', cErr.message)
      }
      record.set('operator_cycle_start', '')
      record.set('operator_cycle_user', '')
    }
  }

  // Se passou para Resolvido OU Encerrado e ainda não tem sla_solution_at,
  // carimba o timestamp e encerra o SLA Solução (chamado pode ir direto para
  // Encerrado sem passar por Resolvido — nada continua contando depois).
  if (
    (newStatus === 'Resolvido' || newStatus === 'Encerrado') &&
    !record.getString('sla_solution_at')
  ) {
    try {
      var nowIso = new Date().toISOString()
      record.set('sla_solution_at', nowIso)
      if (!record.getString('resolution_date')) {
        record.set('resolution_date', nowIso)
      }
      // SLA Solução concluído definitivamente: calcula sla_status final
      var solDeadline = record.getString('sla_solution_deadline')
      if (solDeadline) {
        var dlTime = new Date(solDeadline).getTime()
        var finishTime = new Date(nowIso).getTime()
        if (finishTime <= dlTime) {
          record.set('sla_status', 'Dentro do Prazo')
        } else {
          record.set('sla_status', 'Violado')
        }
      }
      $app.save(record)
    } catch (_) {}
  }

  // Encerramento do SLA RESPOSTA sem captura: se o chamado vai para Resolvido/
  // Encerrado sem nenhuma captura (sla_response_at vazio), a captura nunca vai
  // acontecer — carimba o fim do SLA Resposta AGORA, senão o cronômetro de
  // resposta continua contando para sempre na exibição e os alertas disparam.
  if (
    (newStatus === 'Resolvido' || newStatus === 'Encerrado') &&
    !record.getString('sla_response_at')
  ) {
    try {
      var nowRespIso = new Date().toISOString()
      var nowRespTime = new Date(nowRespIso).getTime()
      var createdRespStr = record.getString('created').trim().replace(' ', 'T')
      if (createdRespStr && !/[Zz]|[+-]\d{2}:?\d{2}$/.test(createdRespStr)) createdRespStr += 'Z'
      var createdRespTime = new Date(createdRespStr).getTime()
      var elapsedRespSec =
        !isNaN(createdRespTime) && nowRespTime >= createdRespTime
          ? Math.max(0, Math.round((nowRespTime - createdRespTime) / 1000))
          : 0
      var respMet = true
      var respDeadline = record.getString('sla_response_deadline')
      if (respDeadline) {
        var respDlTime = new Date(respDeadline).getTime()
        if (!isNaN(respDlTime)) respMet = nowRespTime <= respDlTime
      }
      if (!record.getString('sla_response_start')) {
        record.set('sla_response_start', nowRespIso)
      }
      record.set('sla_response_at', nowRespIso)
      record.set('sla_response_time_seconds', elapsedRespSec)
      record.set('sla_response_compliance', respMet ? 'Em conformidade' : 'Fora de conformidade')
      $app.save(record)
    } catch (rErr) {
      $app.logger().error('on_ticket_resolve: stamp response SLA failed', 'error', rErr.message)
    }
  }

  // Se o ticket foi REABERTO a partir de Resolvido/Encerrado:
  // limpa timestamps de encerramento de solução para retomar a contagem de SLA Solução
  if (newStatus === 'Reaberto' && (oldStatus === 'Resolvido' || oldStatus === 'Encerrado')) {
    try {
      record.set('sla_solution_at', '')
      record.set('resolution_date', '')
      record.set('closure_date', '')
      record.set('sla_paused', false)
      var currentReopen = record.getInt('reopen_count') || 0
      record.set('reopen_count', currentReopen + 1)

      // Recalcula o status do SLA com base no deadline de solução
      var reopenSolDeadline = record.getString('sla_solution_deadline')
      if (reopenSolDeadline) {
        var dlReopen = new Date(reopenSolDeadline).getTime()
        if (Date.now() > dlReopen) {
          record.set('sla_status', 'Violado')
        } else {
          record.set('sla_status', 'Dentro do Prazo')
        }
      } else {
        record.set('sla_status', 'Dentro do Prazo')
      }
      $app.save(record)

      // Registra no histórico do ticket a reabertura e retomada da contagem do SLA
      try {
        var reopenHistCol = $app.findCollectionByNameOrId('ticket_history')
        var reopenHist = new Record(reopenHistCol)
        reopenHist.set('ticket', record.id)
        reopenHist.set('user', e.auth ? e.auth.id : '')
        reopenHist.set('action', 'Reabertura de Chamado')
        reopenHist.set('field', 'status')
        reopenHist.set('old_value', oldStatus)
        reopenHist.set('new_value', 'Reaberto — SLA Solução retomou a contagem')
        $app.save(reopenHist)
      } catch (_) {}
    } catch (_) {}
  }

  // Regra de horas ITSM:
  // - Horas de acompanhamento já foram debitadas da franquia no ato da criação/edição do log (on_interaction_consume).
  // - Horas trabalhadas (play/pause, acumuladas em operator_worked_seconds e work_hours) pertencem aos operadores e NÃO debitam da franquia.
  // Portanto, ao resolver o chamado, NÃO subtraímos work_hours de monthly_hours do contrato, evitando dupla contagem e violação da regra de negócio.

  return e.next()
}, 'tickets')
