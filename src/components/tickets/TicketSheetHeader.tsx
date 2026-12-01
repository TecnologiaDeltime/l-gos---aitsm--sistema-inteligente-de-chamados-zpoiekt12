import { ArrowLeft, Hand, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { StatusBadge } from '@/components/StatusBadge'
import { PriorityBadge } from '@/components/PriorityBadge'
import type { TicketRecord } from '@/services/tickets'
import { cn } from '@/lib/utils'

interface TicketSheetHeaderProps {
  ticket: TicketRecord
  variant: 'page' | 'panel'
  onBack?: () => void
  actionLoading: boolean
  /** CAPTURA — botão no canto superior direito, onde ficava o Play do ciclo. */
  canCapture?: boolean
  onCapture?: () => void
  /** Texto "Capturado por {nome} em {data/hora}" após a captura. */
  capturedLabel?: string
}

/**
 * Cabeçalho da Ficha do Chamado: Voltar (só página) + nº/título + badges +
 * botão CAPTURAR no canto superior direito (antes aqui ficava o Play do ciclo,
 * duplicado dos botões de Ciclo de Trabalho da coluna direita — removido).
 */
export function TicketSheetHeader({
  ticket,
  variant,
  onBack,
  actionLoading,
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
    </div>
  )
}
