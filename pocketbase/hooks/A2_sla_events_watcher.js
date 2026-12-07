/// <reference path="../pb_data/types.d.ts" />
/**
 * A2_sla_events_watcher.js — Histórico Visual do SLA (linha do tempo na ficha).
 *
 * Observador ÚNICO: em vez de editar cada hook que toca SLA (ticket_on_create,
 * A0_ticket_capture, ticket_sla_from_activity, Z95_sla_recalc_cron,
 * A0_sla_recompute_oneshot, SlaPauseDialog→tickets.update), um par de hooks
 * onRecordAfterCreate/onRecordAfterUpdate na coleção tickets registra QUALQUER
 * mudança relevante de SLA na coleção ticket_sla_events.
 *
 * Vantagens (decisão de projeto):
 *  - NÃO altera nenhum cálculo de SLA (requisito 6 — o recálculo com expediente
 *    acaba de ser corrigido; aqui só LEMOS o resultado e registramos);
 *  - cobre automaticamente TODO caminho que grava prazo/pausa (cron de recompute,
 *    one-shot, captura, criação, pausa manual, retomada) — inclusive os que
 *    aparecerem no futuro;
 *  - JSVM: TODA a lógica fica INLINE nos callbacks (declarações top-level de
 *    outro arquivo não são visíveis dentro do callback — regra do projeto).
 *
 * Dedupe: o onRecordAfterUpdate roda em TODO save do chamado; só gravamos
 * quando o campo relevante REALMENTE mudou em relação ao snapshot anterior.
 */

onRecordAfterCreate('tickets', function (e) {
  try {
    var EVENT_COL = 'ticket_sla_events'
    var ev = new Record($app.findCollectionByNameOrId(EVENT_COL))
    ev.set('ticket', e.record.id)
    ev.set('event_type', 'created')
    var respDl = e.record.getString('sla_response_deadline') || ''
    var solDl = e.record.getString('sla_solution_deadline') || ''
    var noteParts = []
    if (respDl) noteParts.push('Prazo inicial de resposta: ' + respDl)
    if (solDl) noteParts.push('prazo inicial de solução: ' + solDl)
    ev.set('note', noteParts.join(' — '))
    ev.set('new_deadline', solDl || respDl || '')
    ev.set('sla_type', '')
    ev.set('old_deadline', '')
    $app.save(ev)
  } catch (err) {
    // Nunca derruba a criação do chamado por causa do histórico.
    console.error('[A2_sla_events] falha ao gravar evento de criação: ' + err)
  }
})

onRecordAfterUpdate('tickets', function (e) {
  try {
    var EVENT_COL = 'ticket_sla_events'
    var rec = e.record
    var orig = e.record.original() // snapshot ANTES do save

    var respOld = orig.getString('sla_response_deadline') || ''
    var respNew = rec.getString('sla_response_deadline') || ''
    var solOld = orig.getString('sla_solution_deadline') || ''
    var solNew = rec.getString('sla_solution_deadline') || ''

    var statusOld = orig.getString('sla_status') || ''
    var statusNew = rec.getString('sla_status') || ''
    var pausedOld = orig.getBool('sla_paused')
    var pausedNew = rec.getBool('sla_paused')

    /**
     * writeEvent — grava 1 evento; falha aqui NUNCA derruba o save do chamado.
     * (inline: JSVM não expõe declarações top-level aos callbacks)
     */
    var writeEvent = function (type, slaType, oldDl, newDl, note) {
      try {
        var col = $app.findCollectionByNameOrId(EVENT_COL)
        var ev = new Record(col)
        ev.set('ticket', rec.id)
        ev.set('event_type', type)
        ev.set('sla_type', slaType)
        ev.set('old_deadline', oldDl)
        ev.set('new_deadline', newDl)
        ev.set('note', note)
        $app.save(ev)
      } catch (err) {
        console.error('[A2_sla_events] falha ao gravar evento SLA: ' + err)
      }
    }

    // --- 1) Mudança de prazo de RESPOSTA (recálculo, one-shot, carga retroativa)
    if (respNew && respOld && respNew !== respOld) {
      writeEvent(
        'response_deadline_changed',
        'response',
        respOld,
        respNew,
        'Prazo de resposta movido (recálculo por expediente)',
      )
    } else if (!respOld && respNew) {
      // Prazo nasceu depois da criação (ex.: calculado na captura).
      writeEvent('response_deadline_changed', 'response', '', respNew, 'Prazo de resposta definido')
    }

    // --- 2) Mudança de prazo de SOLUÇÃO (cron de recompute, one-shot...)
    if (solNew && solOld && solNew !== solOld) {
      writeEvent(
        'solution_deadline_changed',
        'solution',
        solOld,
        solNew,
        'Prazo de solução movido (recálculo por expediente)',
      )
    } else if (!solOld && solNew) {
      writeEvent('solution_deadline_changed', 'solution', '', solNew, 'Prazo de solução definido')
    }

    // --- 3) Captura (SLA Resposta finalizado)
    var capturedOld = orig.getString('captured_at') || ''
    var capturedNew = rec.getString('captured_at') || ''
    if (capturedNew && capturedNew !== capturedOld) {
      var met = (rec.getString('sla_response_compliance') || '') === 'Em conformidade'
      writeEvent(
        'captured',
        'response',
        '',
        capturedNew,
        met
          ? 'Chamado capturado — SLA Resposta cumprido em tempo'
          : 'Chamado capturado — SLA Resposta estourado',
      )
    }

    // --- 4) Pausa manual / retomada (campo sla_paused — botão "Pausar SLA")
    if (pausedNew && !pausedOld) {
      writeEvent('sla_paused', '', '', '', 'SLA pausado manualmente — prazo congelado')
    } else if (!pausedNew && pausedOld) {
      writeEvent('sla_resumed', '', '', '', 'SLA retomado — contagem retomada')
    }

    // --- 5) Pausa/retomada por FORA DO EXPEDIENTE (Z95_sla_recalc_cron)
    if (statusNew === 'Pausado (Expediente)' && statusOld !== 'Pausado (Expediente)') {
      writeEvent('paused_out_of_hours', '', '', '', 'Fora do expediente — contagem do SLA pausada')
    }
    if (statusOld === 'Pausado (Expediente)' && statusNew !== 'Pausado (Expediente)') {
      writeEvent(
        'resumed_from_out_of_hours',
        '',
        '',
        '',
        'Expediente iniciado — contagem do SLA retomada',
      )
    }

    // --- 6) Violação de prazo (status passa a "Violado")
    if (statusNew === 'Violado' && statusOld !== 'Violado') {
      writeEvent('sla_violated', '', '', '', 'Prazo de SLA vencido')
    }

    // --- 7) Resolução (fecha a linha do tempo)
    var resolvedOld = orig.getString('sla_solution_at') || ''
    var resolvedNew = rec.getString('sla_solution_at') || ''
    if (resolvedNew && resolvedNew !== resolvedOld) {
      writeEvent('resolved', 'solution', '', resolvedNew, 'Chamado resolvido')
    }
  } catch (err) {
    console.error('[A2_sla_events] falha no observador: ' + err)
  }
})
