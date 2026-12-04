import { PauseCircle } from 'lucide-react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { STATUS_CONFIG } from '@/components/SlaStatusBadge'
import {
  computeSlaResponseStatus,
  computeSlaSolutionStatus,
  formatRemainingTime,
  formatDeadline,
} from '@/lib/sla-status'
import { cn } from '@/lib/utils'
import type { TicketRecord } from '@/services/tickets'

interface SlaQueueIndicatorProps {
  ticket: TicketRecord
  type?: 'response' | 'solution'
}

/**
 * Indicador de SLA por linha da Fila (tabela, Tela Dividida e Kanban).
 * Reaproveita os mesmos cálculos e helpers da ficha do chamado
 * (computeSlaResponseStatus/SolutionStatus, formatRemainingTime,
 * formatDeadline) e a MESMA paleta do SlaStatusBadge (STATUS_CONFIG
 * exportado). Mostra o tempo restante/prazo VISÍVEL (não só no tooltip)
 * com destaque coerente com a ficha para Atenção/Risco/Crítico/Violado
 * e um marcador próprio para SLA Pausado.
 */
export function SlaQueueIndicator({ ticket, type = 'solution' }: SlaQueueIndicatorProps) {
  const isResponse = type === 'response'
  const status = isResponse ? computeSlaResponseStatus(ticket) : computeSlaSolutionStatus(ticket)
  const deadline = isResponse ? ticket.sla_response_deadline : ticket.sla_solution_deadline
  const completedAt = isResponse
    ? ticket.sla_response_at || ticket.sla_response_start
    : ticket.sla_solution_at

  const config = STATUS_CONFIG[status] || STATUS_CONFIG['Não definido']
  const { Icon } = config
  const label = isResponse ? 'SLA Resposta' : 'SLA Solução'

  // A pausa congela o relógio: mostra o marcador "SLA pausado" em vez do tempo
  // restante (mesma regra da ficha — SlaDetailBlock), sem recalcular nada.
  const paused = status === 'Pausado'
  const concluded = Boolean(completedAt)

  // Texto principal da célula: tempo restante quando está correndo; data/hora
  // do prazo quando pausado; data/hora da conclusão quando já finalizado.
  let mainText = 'Não definido'
  if (concluded) {
    mainText = formatDeadline(completedAt)
  } else if (paused) {
    mainText = formatDeadline(deadline)
  } else if (deadline) {
    mainText = formatRemainingTime(deadline)
  }

  const isBreached = status === 'Violado'
  const isNear = status === 'Atenção' || status === 'Risco' || status === 'Crítico'

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          className={cn(
            'inline-flex max-w-full items-center gap-1 rounded-full border px-1.5 py-0.5 text-[11px] font-medium',
            config.bg,
            config.border,
            config.text,
            isBreached && 'font-bold',
            isNear && 'font-semibold',
          )}
        >
          <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
          <span className="truncate">{mainText}</span>
          {paused && (
            <PauseCircle className="h-3 w-3 shrink-0 text-amber-600 dark:text-amber-400" />
          )}
        </span>
      </TooltipTrigger>
      <TooltipContent>
        <div className="space-y-0.5 text-xs">
          <p className="font-semibold">{label}</p>
          <p>Status: {status}</p>
          {deadline && <p>Prazo: {formatDeadline(deadline)}</p>}
          {concluded ? (
            <p>Concluído: {formatDeadline(completedAt)}</p>
          ) : paused ? (
            <p className="text-amber-600 dark:text-amber-400">SLA pausado — prazo congelado</p>
          ) : (
            <p>{formatRemainingTime(deadline)}</p>
          )}
        </div>
      </TooltipContent>
    </Tooltip>
  )
}
