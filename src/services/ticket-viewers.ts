import pb from '@/lib/pocketbase/client'

/**
 * "Quem viu o chamado" — registro e consulta de visualizações da ficha.
 *
 * - trackTicketView: chamado ao abrir a ficha (endpoint do hook
 *   A0_ticket_view.js). O servidor faz upsert (um registro por chamado+usuário)
 *   e trata "mesma visita" (reabrir em sequência dentro da janela não conta).
 * - getTicketViewers: lista de quem visualizou (gated pela permissão
 *   'ticket_viewers' — o backend devolve 403 para quem não tem).
 */

export interface TicketViewer {
  user_id: string
  name: string
  email: string
  role: string
  avatar?: string
  first_viewed_at?: string
  last_viewed_at?: string
}

export interface TrackViewResult {
  success: boolean
  same_visit?: boolean
  first_viewed_at?: string
  last_viewed_at?: string
  error?: string
}

export const trackTicketView = (ticketId: string) =>
  pb.send<TrackViewResult>(`/backend/v1/tickets/${ticketId}/view`, { method: 'POST' })

export const getTicketViewers = (ticketId: string) =>
  pb
    .send<{ success: boolean; viewers: TicketViewer[] }>(
      `/backend/v1/tickets/${ticketId}/viewers`,
      { method: 'GET' },
    )
    .then((r) => r.viewers ?? [])
