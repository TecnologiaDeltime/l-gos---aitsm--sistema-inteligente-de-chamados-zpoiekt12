import { ArrowLeft, Play, Square, Pause, Hand } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Loader2 } from 'lucide-react'
import { ContextTip } from '@/components/ContextTip'
import { StatusBadge } from '@/components/StatusBadge'
import { PriorityBadge } from '@/components/PriorityBadge'
import type { TicketRecord } from '@/services/tickets'
import { cn } from '@/lib/utils'

interface TicketSheetHeaderProps {
  ticket: TicketRecord
  variant: 'page' | 'panel'
  onBack?: () => void
  /** Ciclo de trabalho — ações no topo direito (Play/Pause/Stop). */
  cycleStarted: boolean
  cyclePaused: boolean
  actionLoading: boolean
  onStartWorkCycle?: () => void
  onPauseWorkCycle?: () => void
  onResumeWorkCycle?: () => void
  onStopWorkCycle?: () => void
  /** CAPTURA — botão visível só quando não capturado e não fechado. */
  canCapture?: boolean
  onCapture?: () => void
  /** Texto "Capturado por {nome} em {data/hora}" após a captura. */
  capturedLabel?: string
}

/**
 * Cabeçalho da Ficha do Chamado: Voltar (só página) + nº/título + badges +
 * ciclo de trabalho (Play/Pause/Stop) no topo direito.
 */
export function TicketSheetHeader({
  ticket,
  variant,
  onBack,
  cycleStarted,
  cyclePaused,
  actionLoading,
  onStartWorkCycle,
  onPauseWorkCycle,
  onResumeWorkCycle,
  onStopWorkCycle,
  canCapture,
  onCapture,
  capturedLabel,
}: TicketSheetHeaderProps) {
  const isPanel = variant === 'panel'

  return (
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0">
        {!isPanel && (
          <Button variant="ghost" size="sm" className="-ml-2 mb-1" onClick={onBack}>
            <ArrowLeft className="mr-1 h-4 w-4" /> Voltar
          </Button>
        )}
        <h1
          className={cn(
            'font-serif tracking-tight',
            isPanel ? 'text-base font-semibold' : 'text-2xl font-bold',
          )}
        >
          <span className="font-mono text-primary">{ticket.number}</span>
          <span className="mx-1.5 text-muted-foreground">·</span>
          {ticket.title}
          {ticket.sla_paused && (
            <Badge variant="outline" className="ml-2 align-middle text-[10px]">
              SLA pausado
            </Badge>
          )}
        </h1>
        <div className="mt-1.5 flex flex-wrap items-center gap-2">
          <StatusBadge status={ticket.status} />
          <PriorityBadge priority={ticket.priority} />
          {ticket.expand?.company?.trade_name && (
            <Badge variant="outline">{ticket.expand.company.trade_name}</Badge>
          )}
          {ticket.expand?.queue?.name && (
            <Badge variant="outline">{ticket.expand.queue.name}</Badge>
          )}
          {capturedLabel ? (
            <Badge
              variant="outline"
              className="border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
              title="O chamado foi capturado por um operador (SLA Resposta finalizado)"
            >
              <Hand className="mr-1 h-3 w-3" />
              {capturedLabel}
            </Badge>
          ) : (
            <Badge
              variant="outline"
              className="border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-400"
            >
              Não capturado
            </Badge>
          )}
        </div>
      </div>

      {/* CAPTURA — finaliza o SLA Resposta e marca quem capturou */}
      {canCapture && onCapture && (
        <Button
          size="sm"
          className="h-11 lg:h-8 shrink-0"
          onClick={onCapture}
          disabled={actionLoading}
          title="Capturar o chamado: finaliza o SLA Resposta e o coloca na sua fila de atendimento (vale também para chamados do Agente IA)"
        >
          {actionLoading ? (
            <Loader2 className="mr-1 h-4 w-4 animate-spin" />
          ) : (
            <Hand className="mr-1 h-4 w-4" />
          )}
          Capturar
        </Button>
      )}

      {/* CICLO DE TRABALHO — Play/Pause/Stop no topo direito */}
      <div className="flex shrink-0 items-center gap-1 rounded-lg border bg-card p-1 shadow-sm">
        <ContextTip
          label="Como funciona o ciclo de trabalho"
          text="O cronômetro do ciclo conta suas HORAS TRABALHADAS no chamado — e NÃO toca no SLA. Play inicia, Pause interrompe só o cronômetro e o quadrado encerra o ciclo e congela o tempo trabalhado. O SLA Resposta é finalizado pelo botão CAPTURAR (ou Pausar SLA é outra coisa: congela o prazo do cliente e é feito no cartão de SLA)."
          align="end"
        />
        {!cycleStarted && onStartWorkCycle && (
          <Button
            size="icon"
            variant="ghost"
            title="Iniciar ciclo de trabalho"
            onClick={onStartWorkCycle}
            disabled={actionLoading}
            className="h-8 w-8 text-emerald-600 hover:text-emerald-700"
          >
            <Play className="h-4 w-4" />
          </Button>
        )}
        {cycleStarted && !cyclePaused && onPauseWorkCycle && (
          <Button
            size="icon"
            variant="ghost"
            title="Pausar ciclo de trabalho (o SLA continua)"
            onClick={onPauseWorkCycle}
            disabled={actionLoading}
            className="h-8 w-8 text-amber-600 hover:text-amber-700"
          >
            <Pause className="h-4 w-4" />
          </Button>
        )}
        {cyclePaused && onResumeWorkCycle && (
          <Button
            size="icon"
            variant="ghost"
            title="Retomar ciclo de trabalho"
            onClick={onResumeWorkCycle}
            disabled={actionLoading}
            className="h-8 w-8 text-emerald-600 hover:text-emerald-700"
          >
            <Play className="h-4 w-4" />
          </Button>
        )}
        {cycleStarted && onStopWorkCycle && (
          <Button
            size="icon"
            variant="ghost"
            title="Encerrar ciclo de trabalho"
            onClick={onStopWorkCycle}
            disabled={actionLoading}
            className="h-8 w-8 text-red-500 hover:text-red-600"
          >
            <Square className="h-4 w-4" />
          </Button>
        )}
      </div>
    </div>
  )
}
