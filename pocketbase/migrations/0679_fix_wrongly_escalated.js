/**
 * Corrige o bug "chamado novo não aparece no Kanban" (0.0.706).
 *
 * O cron ticket_escalation comparava o autodate `created` (gravado com ESPAÇO,
 * ex.: "2026-12-10 20:50:08.372Z") com um cutoff em toISOString() (com "T").
 * A comparação do filtro é lexicográfica e " " < "T", então TODO chamado
 * "Aguardando Atribuição" casava com `created <= cutoff` imediatamente e era
 * escalonado segundos após a criação. O hook foi corrigido nesta versão; esta
 * migração devolve ao fluxo normal os chamados escalonados indevidamente
 * (sem responsável atribuído), que voltam a "Aguardando Atribuição" — status
 * que a coluna "Novo" do Kanban agora exibe (alias em kanban-columns.ts).
 */
migrate(
  (app) => {
    const cutoff = new Date(Date.now() - 31 * 60000).toISOString().replace('T', ' ')
    let tickets = []
    try {
      tickets = app.findRecordsByFilter(
        'tickets',
        'status = "Escalonado" && created <= "' + cutoff + '"',
        'created',
        0,
        0,
      )
    } catch (err) {
      console.log('0679_fix_wrongly_escalated: query failed: ' + (err && err.message))
      return
    }
    for (const ticket of tickets) {
      ticket.set('status', 'Aguardando Atribuição')
      app.save(ticket)
      console.log(
        '0679_fix_wrongly_escalated: ticket ' +
          ticket.getString('number') +
          ' devolvido para Aguardando Atribuição',
      )
    }
  },
  (app) => {
    // Revert: nada a fazer (o status escalonado indevido não é recriável).
  },
)
