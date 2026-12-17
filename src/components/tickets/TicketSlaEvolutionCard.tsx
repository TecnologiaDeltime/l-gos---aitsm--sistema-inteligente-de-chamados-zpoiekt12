import { useMemo } from 'react'
import { Clock } from 'lucide-react'
import { SlaDetailBlock } from '@/components/SlaDetailBlock'
import { ContextTip } from '@/components/ContextTip'
import { TicketSheetCard } from '@/components/tickets/TicketSheetCard'
import { TicketSlaTimeline } from '@/components/tickets/TicketSlaTimeline'
import { computeSlaResponseStatus, computeSlaSolutionStatus } from '@/lib/sla-status'
import type { TicketRecord } from '@/services/tickets'

interface TicketSlaEvolutionCardProps {
  ticket: TicketRecord
  /** Catálogo de permissões: item 'tickets_sla_historico' (Administrador/Qualidade). */
  canViewHistory?: boolean
}

/**
 * Card "Evolução do SLA" da ficha do chamado: restaura a visão histórica com
 * a barra de progresso (decorrido vs. meta), prazo, tempo restante e pausas
 * do SLA Resposta e do SLA Solução — reintroduzida via SlaDetailBlock.
 * Usa apenas tokens do tema + acentos semânticos já usados na ficha.
 */
export function TicketSlaEvolutionCard({
  ticket,
  canViewHistory = false,
}: TicketSlaEvolutionCardProps) {
  const isClosed = ticket.status === 'Resolvido' || ticket.status === 'Encerrado'
  const showTimeline = useMemo(() => canViewHistory, [canViewHistory])

  return (
    <TicketSheetCard
      title={
        <span className="flex items-center gap-1.5">
          Evolução do SLA
          <ContextTip
            label="Como ler o SLA"
            text="A barra mostra o tempo DECORRIDO contra a META acordada com o cliente: verde dentro do prazo, âmbar/vermelho perto ou estourado. Quando o SLA está pausado, o prazo congela e o tempo pausado não conta — diferentemente do ciclo de trabalho, que é o seu cronômetro pessoal."
            align="end"
          />
        </span>
      }
      icon={<Clock className="h-3.5 w-3.5" />}
      contentClassName="space-y-3"
    >
      <SlaDetailBlock
        type="response"
        status={computeSlaResponseStatus(ticket)}
        deadline={ticket.sla_response_deadline}
        // Captura encerra o SLA Resposta: completedAt/frozen somente em
        // sla_response_at — sla_response_start é só o início do atendimento
        // (antes da captura o tempo restante continua contando).
        // Resolvido/Encerrado sem captura: congela no encerramento, igual ao
        // indicador da Fila e à regra do backend.
        completedAt={ticket.sla_response_at || (isClosed ? ticket.resolution_date : undefined)}
        responseFrozenAt={ticket.sla_response_at || (isClosed ? ticket.resolution_date : undefined)}
        createdAt={ticket.created}
        responseTimeSeconds={ticket.sla_response_time_seconds}
        compliance={ticket.sla_response_compliance}
      />
      <SlaDetailBlock
        type="solution"
        status={computeSlaSolutionStatus(ticket)}
        deadline={ticket.sla_solution_deadline}
        completedAt={ticket.sla_solution_at}
        createdAt={ticket.created}
        totalPauseMinutes={ticket.sla_pause_total_minutes || 0}
      />
      {showTimeline && (
        <div className="border-t pt-3">
          <p className="mb-2.5 text-xs font-medium uppercase tracking-wide text-muted-foreground">
            Histórico do SLA
          </p>
          <TicketSlaTimeline ticketId={ticket.id} />
        </div>
      )}
    </TicketSheetCard>
  )
}
