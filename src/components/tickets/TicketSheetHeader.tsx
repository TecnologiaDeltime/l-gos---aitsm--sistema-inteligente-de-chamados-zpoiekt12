import { ArrowLeft, Hand, Loader2, Trash2, Building2 } from 'lucide-react'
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
/**
 * Resolução do nome da empresa (padrão do sistema: trade_name || name).
 */
function getCompanyName(ticket: TicketRecord): string {
  return ticket.expand?.company?.trade_name || ticket.expand?.company?.name || ''
}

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
  const companyName = getCompanyName(ticket)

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
        {/* EMPRESA DO CHAMADO — bloco de destaque: o operador precisa saber
            imediatamente de qual empresa o chamado é (pedido do usuário).
            Tema claro "Marrom & Branco": âmbar sobre fundo âmbar sutil;
            tema escuro "Amber Alert": âmbar sobre fundo âmbar escuro. */}
        {companyName && (
          <div
            className={cn(
              'mt-2 flex items-center gap-2 rounded-lg border px-3 py-2',
              'border-amber-300 bg-amber-50 dark:border-amber-800 dark:bg-amber-950/40',
            )}
            title={`Este chamado pertence à empresa ${companyName}`}
          >
            <Building2
              aria-hidden="true"
              className="h-4 w-4 shrink-0 text-amber-700 dark:text-amber-300"
            />
            <span className="text-[10px] font-semibold uppercase tracking-wide text-amber-700/80 dark:text-amber-300/80">
              Empresa
            </span>
            <span className="truncate text-sm font-bold text-amber-900 dark:text-amber-200">
              {companyName}
            </span>
          </div>
        )}
        <div className="mt-1.5 flex flex-wrap items-center gap-2">
          <StatusBadge status={ticket.status} />
          <PriorityBadge priority={ticket.priority} />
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
