import pb from '@/lib/pocketbase/client'

/**
 * Histórico Visual do SLA — eventos gravados pelo hook observador
 * A2_sla_events_watcher.js na coleção ticket_sla_events.
 */

export type SlaEventType =
  | 'created'
  | 'response_deadline_changed'
  | 'solution_deadline_changed'
  | 'captured'
  | 'sla_paused'
  | 'sla_resumed'
  | 'paused_out_of_hours'
  | 'resumed_from_out_of_hours'
  | 'sla_violated'
  | 'resolved'

export interface TicketSlaEvent {
  id: string
  ticket: string
  event_type: SlaEventType
  sla_type: '' | 'response' | 'solution'
  old_deadline: string
  new_deadline: string
  note: string
  created: string
}

/** Busca os eventos de SLA de um chamado (ordem cronológica). */
export async function getTicketSlaEvents(ticketId: string): Promise<TicketSlaEvent[]> {
  try {
    const list = await pb.collection('ticket_sla_events').getList(1, 100, {
      filter: `ticket = "${ticketId}"`,
      sort: 'created',
    })
    return list.items as unknown as TicketSlaEvent[]
  } catch {
    // Chamados antigos / coleção ausente: timeline vazia, sem erro na ficha.
    return []
  }
}
