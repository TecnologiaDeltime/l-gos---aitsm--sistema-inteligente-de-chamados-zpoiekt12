/**
 * Corrige o bug "chamado novo não aparece no Kanban" (0.0.706) — parte 2.
 *
 * A parte 1 (0679) usava `assigned_to = ""` no filtro, que no JSVM não casa
 * com relação vazia e abortou sem corrigir nada — e ficou marcada como
 * aplicada. Esta migração refaz o backfill sem essa condição: devolve ao
 * fluxo normal os chamados escalonados indevidamente (sem responsável),
 * que voltam a "Aguardando Atribuição" — status que a coluna "Novo" do
 * Kanban agora exibe (alias em kanban-columns.ts).
 */
migrate(
  (app) => {
    let tickets = []
    try {
      tickets = app.findRecordsByFilter('tickets', 'status = "Escalonado"', '-created', 0, 0)
    } catch (err) {
      console.log('0680_fix_wrongly_escalated_v2: query failed: ' + (err && err.message))
      return
    }
    let fixed = 0
    for (const ticket of tickets) {
      const assigned = ticket.getString('assigned_to')
      if (assigned !== '') continue
      ticket.set('status', 'Aguardando Atribuição')
      app.save(ticket)
      fixed++
      console.log(
        '0680_fix_wrongly_escalated_v2: ticket ' +
          ticket.getString('number') +
          ' devolvido para Aguardando Atribuição',
      )
    }
    console.log('0680_fix_wrongly_escalated_v2: ' + fixed + ' chamado(s) corrigido(s)')
  },
  (app) => {
    // Revert: nada a fazer (o status escalonado indevido não é recriável).
  },
)
