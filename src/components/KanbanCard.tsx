import { Link } from 'react-router-dom'
import { User, Building2, Calendar, CalendarCheck, Hand } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { TicketRecord } from '@/services/tickets'
import { PriorityBadge } from '@/components/PriorityBadge'
import { SLA_DOT_COLORS, getKanbanStatusColor } from '@/lib/kanban-constants'
import { cn } from '@/lib/utils'
import { formatRemainingTime } from '@/lib/sla-status'
import { formatDateTime } from '@/lib/date-format'
import { SlaQueueIndicator } from '@/components/tickets/SlaQueueIndicator'

interface KanbanCardProps {
  ticket: TicketRecord
  canEdit: boolean
  isDragging: boolean
  onDragStart: (e: React.DragEvent, ticket: TicketRecord) => void
  onDragEnd: () => void
  onTouchStart: (e: React.TouchEvent, ticket: TicketRecord) => void
  isSelected?: boolean
  onSelect?: (ticketId: string) => void
}

/**
 * Card do Kanban (v0.0.705): maior e mais legível, com a cor do STATUS em
 * destaque (faixa vertical à esquerda + fundo sutil) — variante clara e
 * escura por status em KANBAN_STATUS_COLORS. A cor nunca cobre o card
 * inteiro, preservando a legibilidade do texto nos dois temas.
 */
export function KanbanCard({
  ticket,
  canEdit,
  isDragging,
  onDragStart,
  onDragEnd,
  onTouchStart,
  isSelected,
  onSelect,
}: KanbanCardProps) {
  const slaColor = SLA_DOT_COLORS[ticket.sla_status || ''] || 'bg-slate-400'
  const statusColor = getKanbanStatusColor(ticket.status)
  const operatorName = ticket.expand?.assigned_to?.name || 'Não atribuído'
  const companyName = ticket.expand?.company?.trade_name || ticket.expand?.company?.name || ''
  const resolvedAt =
    ticket.status === 'Resolvido' || ticket.status === 'Encerrado'
      ? ticket.resolution_date || ticket.sla_solution_at
      : undefined

  return (
    <div
      draggable={canEdit}
      onDragStart={(e) => canEdit && onDragStart(e, ticket)}
      onDragEnd={onDragEnd}
      onTouchStart={(e) => canEdit && onTouchStart(e, ticket)}
      onClick={(e) => {
        if (onSelect && !(e.target as HTMLElement).closest('a')) onSelect(ticket.id)
      }}
      title={!canEdit ? 'Você não tem permissão para mover chamados' : undefined}
      className={cn(
        'relative overflow-hidden rounded-xl border p-3.5 pl-5 shadow-sm transition-all',
        statusColor.cardBg,
        statusColor.cardBorder,
        'hover:shadow-md',
        canEdit && 'cursor-grab active:cursor-grabbing',
        isDragging && 'opacity-40',
        isSelected && 'ring-2 ring-primary',
      )}
    >
      {/* Faixa de cor do status (elemento de destaque, texto permanece legível) */}
      <span
        aria-hidden="true"
        className={cn('absolute inset-y-0 left-0 w-2', statusColor.stripe)}
      />

      <div className="mb-2 flex items-start justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <Link
            to={`/tickets/${ticket.id}`}
            className="text-sm font-bold text-primary hover:underline"
          >
            {ticket.number}
          </Link>
          {ticket.is_internal && (
            <Badge
              variant="outline"
              className="h-5 border-amber-300 bg-amber-100 px-1.5 py-0 text-[10px] font-semibold text-amber-800 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
            >
              Interno
            </Badge>
          )}
          {ticket.captured_at && (
            <Badge
              variant="outline"
              className="h-5 whitespace-nowrap border-emerald-300 bg-emerald-100 px-1.5 py-0 text-[10px] font-semibold text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
              title={`Capturado por ${ticket.captured_by_name || '—'} em ${formatDateTime(ticket.captured_at)} (SLA Resposta finalizado)`}
            >
              <Hand className="mr-0.5 h-3 w-3" />
              Capturado
            </Badge>
          )}
        </div>

        <PriorityBadge priority={ticket.priority} />
      </div>

      {ticket.approval_hold && (
        <Badge
          variant="outline"
          className="mb-1.5 h-5 whitespace-nowrap border-orange-300 bg-orange-100 px-1.5 py-0 text-[10px] font-semibold text-orange-800 dark:border-orange-800 dark:bg-orange-950/60 dark:text-orange-300"
        >
          ⏳ Aguardando Aprovação
        </Badge>
      )}

      <p className="mb-2.5 line-clamp-3 text-[0.9375rem] font-semibold leading-snug text-slate-900 dark:text-slate-100">
        {ticket.title}
      </p>

      <div className="space-y-1.5 text-[0.8125rem] text-slate-600 dark:text-slate-300">
        <div className="flex items-center gap-1.5 truncate">
          <User className="h-3.5 w-3.5 flex-shrink-0" />
          <span className="truncate">{operatorName}</span>
        </div>
        {companyName && (
          <div
            className="flex items-center gap-1.5 truncate font-semibold text-primary"
            title={`Empresa: ${companyName}`}
          >
            <Building2 className="h-3.5 w-3.5 flex-shrink-0" />
            <span className="truncate">{companyName}</span>
          </div>
        )}
        <div className="flex items-center gap-1.5 truncate">
          <Calendar className="h-3.5 w-3.5 flex-shrink-0" />
          <span className="truncate">Abertura: {formatDateTime(ticket.created)}</span>
        </div>
        {resolvedAt && (
          <div className="flex items-center gap-1.5 truncate">
            <CalendarCheck className="h-3.5 w-3.5 flex-shrink-0" />
            <span className="truncate">Resolução: {formatDateTime(resolvedAt)}</span>
          </div>
        )}
      </div>

      <div className="mt-2.5 space-y-1.5">
        <SlaQueueIndicator ticket={ticket} type="response" />
        <SlaQueueIndicator ticket={ticket} type="solution" />
      </div>

      <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-slate-200/70 pt-2 dark:border-slate-700/60">
        {(ticket.expand?.subcategory?.name || ticket.expand?.category?.name) && (
          <p className="truncate text-xs text-slate-500 dark:text-slate-400">
            {ticket.expand?.subcategory?.name || ticket.expand?.category?.name}
          </p>
        )}
        <span
          className={cn('h-3 w-3 flex-shrink-0 rounded-full', slaColor)}
          title={`SLA: ${ticket.sla_status || 'N/A'}${
            ticket.sla_solution_deadline
              ? ` • ${formatRemainingTime(ticket.sla_solution_deadline)}`
              : ''
          }`}
        />
      </div>
    </div>
  )
}
