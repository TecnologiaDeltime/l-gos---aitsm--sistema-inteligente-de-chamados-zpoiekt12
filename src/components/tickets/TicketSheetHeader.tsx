import { ArrowLeft, Hand, Loader2, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { StatusBadge } from '@/components/StatusBadge'
import { PriorityBadge } from '@/components/PriorityBadge'
import { DeleteTicketDialog } from '@/components/tickets/DeleteTicketDialog'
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
  /** EXCLUIR — botão gated pela permissão 'ticket_delete' (admin/qualidade). */
  canDelete?: boolean
  onDelete?: () => void
  deleteLoading?: boolean
}

/**
 * Cabeçalho da Ficha do Chamado: Voltar (só página) + nº/título + badges +
 * botão CAPTURAR e EXCLUIR no canto superior direito. O Excluir fica gated
 * pela permissão 'ticket_delete' (só administrador e qualidade o veem).
 */
export function TicketSheetHeader({
  ticket,
  variant,
  onBack,
  actionLoading,
  canCapture,
  onCapture,
  capturedLabel,
  canDelete,
  onDelete,
  deleteLoading,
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

      {/* Ações do canto superior direito: Capturar + Excluir */}
      <div className="flex shrink-0 items-center gap-2">
        {canCapture && onCapture && (
          <Button
            size="sm"
            className="h-11 lg:h-8"
            onClick={onCapture}
            disabled={actionLoading || deleteLoading}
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
        {canDelete && onDelete && (
          <Button
            size="sm"
            variant="outline"
            className="h-11 border-red-300 text-red-600 hover:bg-red-50 hover:text-red-700 dark:border-red-900/60 dark:text-red-400 dark:hover:bg-red-950/40 lg:h-8"
            onClick={onDelete}
            disabled={actionLoading || deleteLoading}
            aria-label={`Excluir o chamado ${ticket.number || ''}`}
            title="Excluir permanentemente o chamado (com backup prévio e registro no Log de Auditoria)"
          >
            {deleteLoading ? (
              <Loader2 className="mr-1 h-4 w-4 animate-spin" />
            ) : (
              <Trash2 className="mr-1 h-4 w-4" />
            )}
            Excluir
          </Button>
        )}
      </div>
    </div>
  )
}

// Reexportado para quem monta o fluxo completo de exclusão junto ao header.
export { DeleteTicketDialog }
