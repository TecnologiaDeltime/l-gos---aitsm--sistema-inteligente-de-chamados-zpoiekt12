import pb from '@/lib/pocketbase/client'
import { readCollaboratorToken } from '@/services/collaborator-portal'

// ============================================================================
// Fechamento de Período — serviço frontend
// Rotas expostas por pocketbase/hooks/A9_period_closing.js
// ============================================================================

export interface OperatorCurrentMetrics {
  worked_hours: number
  log_hours: number
  project_hours: number
  project_count: number
  corrected_hours: number
  deleted_hours: number
  /** Chamados atendidos pelo operador no período (resolution_date dentro do período). */
  tickets_attended: number
}

export interface OperatorMetrics {
  operator: string
  operator_name: string
  current: OperatorCurrentMetrics
  previous: OperatorCurrentMetrics
}

export interface ClosingApproval {
  id: string
  operator: string
  approved: boolean
  approved_by: string
  approved_by_name?: string
  approved_at: string
  notes: string
}

export interface PeriodClosing {
  id: string
  cutoff_date: string
  status: 'Aberto' | 'Reaberto' | 'Aceito' | string
  period_ym: string
  required_operators?: string | string[]
  started_by: string
  started_by_name?: string
  started_at: string
  accepted_by?: string
  accepted_by_name?: string
  accepted_at?: string
  reopened_by?: string
  reopened_at?: string
}

export interface CurrentClosingResponse {
  closing: PeriodClosing | null
  operator_metrics: OperatorMetrics[]
  approvals: ClosingApproval[]
}

export const getGuard = () =>
  pb.send<{ blocked_before: string | null }>('/backend/v1/period-closing/guard', { method: 'GET' })

export const getCurrentClosing = () =>
  pb.send<CurrentClosingResponse>('/backend/v1/period-closing/current', { method: 'GET' })

export const listClosings = () =>
  pb.send<{
    closings: Array<{
      id: string
      cutoff_date: string
      status: string
      period_ym: string
      started_at: string
      accepted_at: string
    }>
  }>('/backend/v1/period-closing/list', { method: 'GET' })

export const startClosing = (cutoffDate: string) =>
  pb.send<{ success: boolean; closing: PeriodClosing }>('/backend/v1/period-closing/start', {
    method: 'POST',
    body: { cutoff_date: cutoffDate },
  })

export const reopenClosing = (id: string) =>
  pb.send<{ success: boolean; closing: PeriodClosing }>(`/backend/v1/period-closing/${id}/reopen`, {
    method: 'POST',
    body: {},
  })

export const approveOperator = (id: string, operatorId: string, approved: boolean, notes = '') =>
  pb.send<{ success: boolean; approval: ClosingApproval; closing_status: string }>(
    `/backend/v1/period-closing/${id}/approve-operator`,
    { method: 'POST', body: { operator: operatorId, approved, notes } },
  )

// --------- Portal Colaborador: relatório individual pós-aceite ----------

export interface CollaboratorClosingReport {
  operator: string
  operator_name: string
  cutoff_date: string
  accepted_at: string
  accepted_by_name?: string
  period_ym: string
  metrics: OperatorCurrentMetrics
  previous: OperatorCurrentMetrics
}

// Backend devolve { report: CollaboratorClosingReport | null } — desembrulhar .report.
export const getMyClosingReport = async (): Promise<CollaboratorClosingReport | null> => {
  const res = await pb.send<{ report: CollaboratorClosingReport | null }>(
    '/backend/v1/period-closing/my-report',
    { method: 'GET' },
  )
  return res?.report ?? null
}

// Sessão do Portal Colaborador: rota dedicada no padrão A2 que valida o token
// do portal do colaborador — não $apis.requireAuth (usuário PocketBase, que o
// portal não tem). O backend resolve o operador DELE a partir do token.
export const getMyPortalClosingReport = (): Promise<CollaboratorClosingReport | null> => {
  const token = readCollaboratorToken()
  if (!token) return Promise.resolve(null)
  return pb
    .send<{ report: CollaboratorClosingReport | null }>(
      `/backend/v1/period-closing/my-portal-report?token=${encodeURIComponent(token)}`,
      { method: 'GET' },
    )
    .then((res) => res?.report ?? null)
    .catch(() => null)
}
