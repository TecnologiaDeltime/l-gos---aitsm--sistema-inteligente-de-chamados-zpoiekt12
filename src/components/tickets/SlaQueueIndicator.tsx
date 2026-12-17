import { PauseCircle } from 'lucide-react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { SlaProgressBar } from '@/components/SlaProgressBar'
import { STATUS_CONFIG } from '@/components/SlaStatusBadge'
import {
  formatDeadline,
  computeRemainingUsefulTime,
  computeSlaResponseStatus,
  computeSlaSolutionStatus,
  usefulSlaPercent,
  type SlaBusinessHours,
} from '@/lib/sla-status'
import { parseDatetime } from '@/lib/business-hours'
import { useCompanyBusinessHours } from '@/hooks/use-company-business-hours'
import { useMinuteTick } from '@/hooks/use-minute-tick'
import type { TicketRecord } from '@/services/tickets'

interface SlaQueueIndicatorProps {
  ticket: TicketRecord
  type: 'response' | 'solution'
}

/**
 * Indicador compacto de SLA usado na Fila (colunas "SLA Resposta"/"SLA
 * Solução"), na Tela Dividida e no KanbanCard. MESMA mecânica da ficha
 * (SlaDetailBlock, v0.0.771):
 * - tempo restante conta só minutos ÚTEIS (business_hours de company_settings);
 * - captura encerra o SLA Resposta (sla_response_at) e Resolvido/Encerrado
 *   encerra o SLA Solução (sla_solution_at/resolution_date): a barra congela
 *   no instante do fim — nunca continua correndo nem fica em branco;
 * - fora do expediente o status é "Pausado" (nunca "Vencido"), com ícone de
 *   pausa e texto "SLA pausado — retoma ...";
 * - "Vencido" só quando o prazo REAL passou.
 */
export function SlaQueueIndicator({ ticket, type }: SlaQueueIndicatorProps) {
  const { week, holidays } = useCompanyBusinessHours()
  const nowMs = useMinuteTick()
  const bh: SlaBusinessHours = { week, holidays }

  const status =
    type === 'response'
      ? computeSlaResponseStatus(ticket, bh, nowMs)
      : computeSlaSolutionStatus(ticket, bh, nowMs)
  // Captura ENCERRA o SLA Resposta (sla_response_at); sla_response_start é só
  // a marca de início — antes da captura o tempo restante continua contando.
  // Resolvido/Encerrado sem captura: o relógio congela no encerramento —
  // espelho da regra do backend (on_ticket_resolve) e de sla-status.ts.
  const isClosed = ticket.status === 'Resolvido' || ticket.status === 'Encerrado'
  const completedAt =
    type === 'response'
      ? ticket.sla_response_at || (isClosed ? ticket.resolution_date : undefined)
      : isClosed
        ? ticket.sla_solution_at || ticket.resolution_date
        : ticket.sla_solution_at
  const deadline = type === 'response' ? ticket.sla_response_deadline : ticket.sla_solution_deadline
  // Instante de congelamento da barra: o fim do SLA (captura/resolução) —
  // now efetivo = min(agora, frozenAt) dentro da SlaProgressBar.
  const frozenAt = completedAt

  const config = STATUS_CONFIG[status] || STATUS_CONFIG['Não definido']
  const { Icon } = config
  const label = type === 'response' ? 'SLA Resposta' : 'SLA Solução'

  const remaining =
    status !== 'Pausado' && status !== 'Não definido' && !completedAt
      ? computeRemainingUsefulTime(deadline, week, holidays, nowMs)
      : null
  // Fora da janela (expediente carregado): relógio pausado, não vencido.
  const pausedOutsideWindow = Boolean(remaining?.outsideWindow && week)
  const paused = pausedOutsideWindow || status === 'Pausado'
  const resumeText = pausedOutsideWindow
    ? `SLA pausado — retoma ${remaining!.resumesAt || 'no próximo horário de expediente'}`
    : null

  // SLA encerrado: o que DECORREU até o encerramento (percentual útil consumido
  // nesse instante) — mesmo resumo congelado da ficha, nunca em branco.
  const frozenMs = frozenAt ? parseDatetime(frozenAt) : null
  const percentConsumed =
    completedAt && frozenMs !== null
      ? usefulSlaPercent(deadline, ticket.created, week ? { week, holidays } : undefined, frozenMs)
      : null

  return (
    <div className="min-w-0 space-y-1">
      <Tooltip>
        <TooltipTrigger asChild>
          <span
            className={`inline-flex max-w-full cursor-help items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium ${config.bg} ${config.border}`}
          >
            <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${config.dot}`} />
            <Icon className={`h-3 w-3 shrink-0 ${config.text}`} />
            {pausedOutsideWindow && (
              <PauseCircle className={`h-3 w-3 shrink-0 ${config.text}`} aria-hidden="true" />
            )}
            <span className={`truncate ${config.text}`}>
              {pausedOutsideWindow
                ? 'Pausado'
                : (remaining?.text ?? (status === 'Pausado' ? 'Pausado' : status))}
            </span>
          </span>
        </TooltipTrigger>
        <TooltipContent side="top">
          <div className="space-y-0.5 text-xs">
            <p className="font-semibold">{label}</p>
            <p>Status: {status}</p>
            {deadline && <p>Prazo: {formatDeadline(deadline)}</p>}
            {pausedOutsideWindow ? (
              <p className="text-amber-600 dark:text-amber-400">
                SLA pausado — retoma {remaining!.resumesAt || 'no próximo horário de expediente'}
              </p>
            ) : completedAt ? (
              <p>
                Concluído: {formatDeadline(completedAt)}
                {percentConsumed !== null
                  ? ` · ${Math.round(percentConsumed)}% do tempo útil consumido`
                  : ''}
              </p>
            ) : (
              status !== 'Pausado' &&
              status !== 'Não definido' &&
              remaining?.text && <p>{remaining.text}</p>
            )}
            {status === 'Pausado' && !pausedOutsideWindow && (
              <p className="text-slate-400">SLA pausado — prazo congelado</p>
            )}
          </div>
        </TooltipContent>
      </Tooltip>
      {/* Barra compacta — mesma SlaProgressBar da ficha: congela no fim do SLA
          (frozenAt) e não avança fora do expediente. Sem prazo, não desenha. */}
      {deadline && (
        <SlaProgressBar
          deadline={deadline}
          createdAt={ticket.created}
          status={status}
          frozenAt={frozenAt}
          paused={paused}
          pausedResumeText={resumeText}
          businessHours={week}
          holidays={holidays}
        />
      )}
    </div>
  )
}
