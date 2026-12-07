import pb from '@/lib/pocketbase/client'
import { getErrorMessage, getServerValidationMessage } from '@/lib/pocketbase/errors'

export interface TicketRecord {
  id: string
  number: string
  company?: string
  unit?: string
  department?: string
  requester_name: string
  requester_email?: string
  requester_phone?: string
  contract?: string
  type: string
  category?: string
  subcategory?: string
  service?: string
  equipment?: string
  configuration_item?: string
  title: string
  description: string
  source?: string
  impact: string
  urgency: string
  priority: string
  status: string
  queue?: string
  assigned_to?: string
  sla_response_deadline?: string
  sla_solution_deadline?: string
  sla_response_at?: string
  sla_response_start?: string
  sla_solution_at?: string
  resolution_date?: string
  closure_date?: string
  sla_status?: string
  sla_paused?: boolean
  sla_pause_total_minutes?: number
  sla_source?: string
  work_hours?: number
  billable_hours?: number
  operator_cycle_start?: string
  operator_cycle_user?: string
  operator_worked_seconds?: number
  accompaniment_seconds?: number
  sla_response_time_seconds?: number
  sla_response_compliance?: 'Em conformidade' | 'Fora de conformidade'
  solution?: string
  parent_ticket_id?: string
  association_group_id?: string
  email_html?: string
  is_internal?: boolean
  internal_sector?: string
  /** Fluxo de aprovação: chamado travado aguardando decisão do aprovador. */
  approval_hold?: boolean
  /** Captura do chamado (botão "Capturar"): quem capturou e quando — finaliza o SLA Resposta. */
  captured_by?: string
  captured_by_name?: string
  captured_at?: string
  created: string
  updated: string
  /** Pesquisa de satisfação do cliente (nota 1 a 5, comentário e data de resposta). */
  satisfaction_score?: number
  satisfaction_comment?: string
  satisfaction_responded_at?: string
  /** Última interação do chamado (expand via getTicketsWithLastInteraction). */
  last_interaction_at?: string
  triage_suggestions?: {
    type?: string
    category?: string
    category_name?: string
    service?: string
    confidence?: number
    reason?: string
    source?: string
  }
  tags?: string
  expand?: any
}

// Status considerados "encerrados" — não bloqueiam o fechamento do ticket pai.
export const CHILD_CLOSED_STATUSES = ['Resolvido', 'Cancelado', 'Encerrado']

/** Busca todos os tickets filhos de um ticket pai. */
export const getChildTickets = (parentId: string) =>
  pb.collection('tickets').getFullList<TicketRecord>({
    filter: `parent_ticket_id = '${parentId}'`,
    sort: 'created',
    expand: 'company,contract,assigned_to',
  })

/** Busca um único ticket filho (pai) já com expand do pai. */
export const getParentTicket = (parentId: string) =>
  pb.collection('tickets').getOne<TicketRecord>(parentId, {
    expand: 'company,contract,assigned_to',
  })

export const getTickets = (filter?: string, sort: string = '-created') =>
  pb.collection('tickets').getFullList<TicketRecord>({
    filter,
    sort,
  })

/**
 * Fila de tickets com a data da ÚLTIMA INTERAÇÃO de cada chamado (usada pela
 * coluna "Última atividade" e pelo cálculo de chamado parado). Busca as
 * interações em blocos de ids para não estourar o limite do filtro.
 */
export const getTicketsWithLastInteraction = async (
  filter?: string,
  sort: string = '-created',
): Promise<TicketRecord[]> => {
  const tickets = await pb.collection('tickets').getFullList<TicketRecord>({ filter, sort })
  if (!tickets.length) return tickets

  const lastMap = new Map<string, string>()
  const chunkSize = 20
  for (let i = 0; i < tickets.length; i += chunkSize) {
    const chunk = tickets.slice(i, i + chunkSize)
    const flt = chunk.map((t) => `ticket = '${t.id}'`).join(' || ')
    try {
      const list = await pb
        .collection('ticket_interactions')
        .getList<TicketInteractionRecord>(1, 500, { filter: flt, sort: '-created' })
      for (const it of list.items) {
        if (!lastMap.has(it.ticket)) lastMap.set(it.ticket, it.created)
      }
    } catch (err) {
      // Bloco de interações falhou (ex.: filtro longo demais → 400 do backend):
      // não derruba o carregamento da fila — os chamados seguem sem
      // last_interaction_at e o bloco será reconsultado na próxima atualização.
      console.warn('[getTicketsWithLastInteraction] bloco de interações falhou', err)
    }
  }
  return tickets.map((t) => ({ ...t, last_interaction_at: lastMap.get(t.id) }))
}

/** Alias de getTicketById (compatibilidade com chamadas existentes). */
export const getTicket = (id: string) => getTicketById(id)

export const getTicketById = (id: string) =>
  pb.collection('tickets').getOne<TicketRecord>(id, {
    expand:
      'company,unit,department,contract,contract.company,category,subcategory,equipment,configuration_item,queue,assigned_to,closed_by,parent_ticket_id,association_group_id',
  })

export const createTicket = (data: Partial<TicketRecord>) =>
  pb.collection('tickets').create<TicketRecord>(data)

export const updateTicket = (id: string, data: Partial<TicketRecord>) =>
  pb.collection('tickets').update<TicketRecord>(id, data)

export const delegateTicket = (
  ticketId: string,
  type: 'technician' | 'queue',
  targetId: string,
  reason?: string,
) =>
  pb.send(`/backend/v1/tickets/${ticketId}/delegate`, {
    method: 'POST',
    body: JSON.stringify({ type, target_id: targetId, reason: reason || '' }),
    headers: { 'Content-Type': 'application/json' },
  })

export const batchDelegateTickets = (
  ticketIds: string[],
  type: 'technician' | 'queue',
  targetId: string,
  reason?: string,
) =>
  pb.send(`/backend/v1/tickets/batch-delegate`, {
    method: 'POST',
    body: JSON.stringify({
      ticket_ids: ticketIds,
      type,
      target_id: targetId,
      reason: reason || '',
    }),
    headers: { 'Content-Type': 'application/json' },
  })

export const startService = (id: string) =>
  pb.send(`/backend/v1/tickets/${id}/start`, { method: 'POST' })

export const pauseTicketSla = (id: string, reason: string, justification: string) =>
  pb.send(`/backend/v1/tickets/${id}/pause-sla`, {
    method: 'POST',
    body: JSON.stringify({ reason, justification }),
    headers: { 'Content-Type': 'application/json' },
  })

export const resumeTicketSla = (id: string) =>
  pb.send(`/backend/v1/tickets/${id}/resume-sla`, { method: 'POST' })

export const startOperatorWorkCycle = (id: string) =>
  pb.send<{
    success: boolean
    operator_cycle_start: string
    operator_cycle_user: string
    operator_worked_seconds: number
    work_hours: number
    status?: string
    message?: string
    sla_response_at?: string
    sla_response_start?: string
    sla_response_deadline?: string
    sla_response_time_seconds?: number
    sla_response_compliance?: 'Em conformidade' | 'Fora de conformidade'
    sla_status?: string
    response_met?: boolean
  }>(`/backend/v1/tickets/${id}/start-work-cycle`, { method: 'POST' })

export const stopOperatorWorkCycle = (id: string) =>
  pb.send<{
    success: boolean
    elapsed_seconds?: number
    operator_worked_seconds: number
    work_hours: number
    message?: string
  }>(`/backend/v1/tickets/${id}/stop-work-cycle`, { method: 'POST' })

// Pausa do CICLO DE TRABALHO: motivo próprio (lista de WorkCyclePauseDialog).
// NÃO interfere no SLA — só contabilização das horas do operador.
export const pauseOperatorWorkCycle = (id: string, reason: string, description = '') =>
  pb.send<{
    success: boolean
    paused: boolean
    reason: string
    elapsed_seconds: number
    operator_worked_seconds: number
    work_hours: number
  }>(`/backend/v1/tickets/${id}/pause-work-cycle`, {
    method: 'POST',
    body: JSON.stringify({ reason, description }),
    headers: { 'Content-Type': 'application/json' },
  })

/**
 * CAPTURA do chamado (rota do hook A0_ticket_capture): finaliza o SLA Resposta,
 * registra quem capturou e quando, move para "Em Atendimento" e grava a
 * rastreabilidade em histórico/interações. Vale inclusive para chamados
 * direcionados pelo Agente de IA. Não afeta o prazo de Solução.
 */
export const captureTicket = (id: string) =>
  pb.send<{
    success: boolean
    already_captured?: boolean
    captured_by: string
    captured_by_name: string
    captured_at: string
    sla_response_at?: string
    sla_response_time_seconds?: number
    sla_response_compliance?: 'Em conformidade' | 'Fora de conformidade'
    sla_status?: string
    status?: string
    response_met?: boolean
    message?: string
    error?: string
  }>(`/backend/v1/tickets/${id}/capture`, { method: 'POST' })

/**
 * EXCLUSÃO do chamado (rota do hook A0_ticket_delete): apaga o chamado e seus
 * filhos em cascata, com backup prévio em production_reset_backups e entrada
 * no Log de Auditoria. Requer a permissão 'ticket_delete' (Administrador ou
 * Qualidade) — validada também no backend (dupla barreira).
 * Em caso de falha, extrai o MOTIVO legível devolvido pelo hook
 * ({ error: "..." }) e rejeita com Error contendo essa mensagem — sem ela, o
 * aviso da fila só conseguia mostrar o ID cru do chamado.
 */
export const deleteTicket = async (id: string) => {
  try {
    return await pb.send<{
      success: boolean
      deleted_id: string
      ticket_number: string
      deleted_children: number
      backup_batch: string
      error?: string
    }>(`/backend/v1/tickets/${id}/delete`, { method: 'POST' })
  } catch (err) {
    const serverMsg = getServerValidationMessage(err) || getErrorMessage(err)
    throw new Error(serverMsg || `Falha ao excluir o chamado ${id}.`)
  }
}

export const resumeOperatorWorkCycle = (id: string) =>
  pb.send<{
    success: boolean
    paused: boolean
    operator_cycle_start: string
    operator_cycle_user: string
    operator_worked_seconds: number
    work_hours: number
  }>(`/backend/v1/tickets/${id}/resume-work-cycle`, { method: 'POST' })

export interface WorkCyclePauseRecord {
  id: string
  ticket: string
  operator: string
  reason: string
  description?: string
  paused_at?: string
  resumed_at?: string
  worked_seconds_in_cycle?: number
  paused_minutes?: number
  created: string
  updated: string
  expand?: any
}

/** Pausa de ciclo de trabalho EM ABERTO (resumed_at vazio) — indica ciclo pausado. */
export const getOpenWorkCyclePause = (ticketId: string) =>
  pb
    .collection('operator_work_cycle_pauses')
    .getFullList<WorkCyclePauseRecord>({
      // Aspas SIMPLES: filtro com aspas duplas (resumed_at = "") retorna 400 em produção.
      filter: `ticket = '${ticketId}' && resumed_at = ''`,
      sort: '-created',
    })
    .then((list) => (list.length > 0 ? list[0] : null))

export const addAccompanimentHours = (
  id: string,
  data: {
    content: string
    duration_minutes?: number
    duration_seconds?: number
    hour_type?: string
    billing_status?: string
    is_internal?: boolean
    /** Data de competência retroativa (AAAA-MM-DD), p/ perfis com admin_accompaniment_hours_edit. */
    competency_date?: string
  },
) =>
  pb.send<{
    success: boolean
    accompaniment_seconds: number
    operator_worked_seconds: number
    work_hours: number
    interaction_id: string
  }>(`/backend/v1/tickets/${id}/accompaniment`, {
    method: 'POST',
    body: JSON.stringify(data),
    headers: { 'Content-Type': 'application/json' },
  })

export interface TicketInteractionRecord {
  id: string
  ticket: string
  author: string
  type: string
  content: string
  email_html?: string
  duration_minutes?: number
  hour_type?: string
  billing_status?: string
  origin?: string
  template?: string
  created: string
  updated: string
  expand?: any
}

/** Interações (logs de acompanhamento) de um chamado, mais recentes primeiro. */
export const getTicketInteractions = (ticketId: string, sort: string = '-created') =>
  pb.collection('ticket_interactions').getFullList<TicketInteractionRecord>({
    filter: `ticket = '${ticketId}'`,
    sort,
    expand: 'author',
  })

/** Cria uma interação (log de acompanhamento) no chamado. */
export const createInteraction = (data: Partial<TicketInteractionRecord> & { ticket: string }) =>
  pb.collection('ticket_interactions').create<TicketInteractionRecord>(data)

export interface TicketHistoryRecord {
  id: string
  ticket: string
  user: string
  action: string
  field?: string
  old_value?: string
  new_value?: string
  ip_address?: string
  created: string
  updated: string
  expand?: any
}

/** Histórico de rastreabilidade de um chamado (ticket_history), mais recente primeiro. */
export const getTicketHistory = (ticketId: string, sort: string = '-created') =>
  pb.collection('ticket_history').getFullList<TicketHistoryRecord>({
    filter: `ticket = '${ticketId}'`,
    sort,
    expand: 'user',
  })
