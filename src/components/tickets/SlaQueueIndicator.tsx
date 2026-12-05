import { PauseCircle } from 'lucide-react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { STATUS_CONFIG } from '@/components/SlaStatusBadge'
import {
  formatDeadline,
  computeRemainingUsefulTime,
  computeSlaResponseStatus,
  computeSlaSolutionStatus,
} from '@/lib/sla-status'
import { useCompanyBusinessHours } from '@/hooks/use-company-business-hours'
import { useMinuteTick } from '@/hooks/use-minute-tick'
import type { TicketRecord } from '@/services/tickets'

interface SlaQueueIndicatorProps {
  ticket: TicketRecord
  type: 'response' | 'solution'
}

/**
 * Indicador compacto de SLA usado na Fila (colunas "SLA Resposta"/"SLA
 * Solução"), na Tela Dividida e no KanbanCard. O tempo restante conta apenas
 * minutos ÚTEIS (janela business_hours de company_settings, mesma regra do
 * backend); fora do expediente o cronômetro aparece parado, com ícone de pausa
 * e texto "contagem retoma ...".
 */
export function SlaQueueIndicator({ ticket, type }: SlaQueueIndicatorProps) {
  const status =
    type === 'response' ? computeSlaResponseStatus(ticket) : computeSlaSolutionStatus(ticket)
  const completedAt =
    type === 'response'
      ? ticket.sla_response_at || ticket.sla_response_start
      : ticket.sla_solution_at || ticket.resolution_date
  const deadline = type === 'response' ? ticket.sla_response_deadline : ticket.sla_solution_deadline

  const config = STATUS_CONFIG[status] || STATUS_CONFIG['Não definido']
  const { Icon } = config
  const label = type === 'response' ? 'SLA Resposta' : 'SLA Solução'

  const { week, holidays } = useCompanyBusinessHours()
  const nowMs = useMinuteTick()
  const remaining =
    status !== 'Pausado' && status !== 'Não definido' && !completedAt
      ? computeRemainingUsefulTime(deadline, week, holidays, nowMs)
      : null

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          className={`inline-flex max-w-full items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium ${config.bg} ${config.border}`}
        >
          <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${config.dot}`} />
          <Icon className={`h-3 w-3 shrink-0 ${config.text}`} />
          {remaining?.outsideWindow && (
            <PauseCircle className={`h-3 w-3 shrink-0 ${config.text}`} aria-hidden="true" />
          )}
          <span className={`truncate ${config.text}`}>
            {remaining?.text ?? (status === 'Pausado' ? 'Pausado' : status)}
          </span>
        </span>
      </TooltipTrigger>
      <TooltipContent side="top">
        <div className="space-y-0.5 text-xs">
          <p className="font-semibold">{label}</p>
          <p>Status: {status}</p>
          {deadline && <p>Prazo: {formatDeadline(deadline)}</p>}
          {!completedAt && status !== 'Pausado' && status !== 'Não definido' && remaining?.text && (
            <>
              <p>{remaining.text}</p>
              {remaining.outsideWindow && remaining.resumesAt && (
                <p className="text-amber-600 dark:text-amber-400">
                  Fora do expediente — contagem retoma {remaining.resumesAt}
                </p>
              )}
            </>
          )}
          {status === 'Pausado' && <p className="text-slate-400">SLA pausado — prazo congelado</p>}
        </div>
      </TooltipContent>
    </Tooltip>
  )
}
