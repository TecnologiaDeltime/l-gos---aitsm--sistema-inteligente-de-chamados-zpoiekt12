/**
 * Corrige o bug "chamado novo não aparece no Kanban" (0.0.706) — parte 3.
 *
 * Um chamado escapou às partes 1 e 2: foi escalado APÓS a execução da
 * migração 0680_v2 e ANTES do deploy do hook ticket_escalation.js corrigido
 * (cutoff comparava datas com "T" contra autodate do PocketBase, que grava
 * com espaço). Registro afetado conhecido: CLI-001 - 00002.
 *
 * Mesmo tratamento da 0680_v2: devolve ao fluxo normal os chamados com
 * status='Escalonado' e sem responsável, que voltam a "Aguardando Atribuição"
 * (coluna "Novo" do Kanban). Idempotente: chamados já corrigidos não casam
 * mais com o filtro; no-op em banco vazio. `assigned_to = ""` não casa com
 * relação vazia no JSVM — o filtro traz todos os escalonados e a checagem do
 * responsável é feita em memória.
 */
migrate(
  (app) => {
    let tickets = []
    try {
      tickets = app.findRecordsByFilter('tickets', 'status = "Escalonado"', '-created', 0, 0)
    } catch (err) {
      console.log('0682_fix_wrongly_escalated_v3: query failed: ' + (err && err.message))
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
        '0682_fix_wrongly_escalated_v3: ticket ' +
          ticket.getString('number') +
          ' devolvido para Aguardando Atribuição',
      )
    }
    console.log('0682_fix_wrongly_escalated_v3: ' + fixed + ' chamado(s) corrigido(s)')
  },
  (app) => {
    // Revert: nada a fazer (o status escalonado indevido não é recriável).
  },
)
