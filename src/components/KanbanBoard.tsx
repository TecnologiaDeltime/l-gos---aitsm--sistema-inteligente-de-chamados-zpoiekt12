import { useState, useRef, useEffect } from 'react'
import { useIsMobile } from '@/hooks/use-mobile'
import { useAuth } from '@/hooks/use-auth'
import { TicketRecord } from '@/services/tickets'
import { KANBAN_COLUMNS, getKanbanStatusColor } from '@/lib/kanban-constants'
import { getColumnSourceStatuses } from '@/lib/kanban-columns'
import { KanbanCard } from '@/components/KanbanCard'
import { cn } from '@/lib/utils'

interface KanbanBoardProps {
  tickets: TicketRecord[]
  canEdit: boolean
  onStatusChange: (ticketId: string, newStatus: string, oldStatus: string) => Promise<void>
  hiddenColumns?: string[]
  selectedTicketId?: string | null
  onSelectTicket?: (ticketId: string) => void
}

function getStatusDisplayName(status: string): string {
  if (status === 'Atribuído') return 'Em aberto'
  return status
}

export function KanbanBoard({
  tickets,
  canEdit = true,
  onStatusChange,
  hiddenColumns = [],
  selectedTicketId,
  onSelectTicket,
}: KanbanBoardProps) {
  const isMobile = useIsMobile()
  const { user } = useAuth()
  const userId = user?.id
  const [draggingId, setDraggingId] = useState<string | null>(null)
  const [dragOverColumn, setDragOverColumn] = useState<string | null>(null)
  const touchDragRef = useRef<{
    id: string
    oldStatus: string
    ghost: HTMLElement | null
    cardEl: HTMLElement
    startX: number
    startY: number
    started: boolean
  } | null>(null)
  const onStatusChangeRef = useRef(onStatusChange)
  onStatusChangeRef.current = onStatusChange

  const handleDragStart = (e: React.DragEvent, ticket: TicketRecord) => {
    setDraggingId(ticket.id)
    e.dataTransfer.setData('text/plain', JSON.stringify({ id: ticket.id, status: ticket.status }))
    e.dataTransfer.effectAllowed = 'move'
  }

  const handleDrop = (e: React.DragEvent, newStatus: string) => {
    e.preventDefault()
    setDragOverColumn(null)
    setDraggingId(null)
    // "Pausado" é uma coluna derivada do SLA e "Pendente Captura" é uma coluna
    // DERIVADA da captura — nenhum dos dois é um status válido do chamado,
    // então não são destino de arrastar-e-soltar.
    if (newStatus === 'Pausado' || newStatus === 'Pendente Captura') return
    try {
      const { id, status } = JSON.parse(e.dataTransfer.getData('text/plain'))
      if (status !== newStatus) onStatusChangeRef.current(id, newStatus, status)
    } catch {
      /* noop */
    }
  }

  const handleTouchStart = (e: React.TouchEvent, ticket: TicketRecord) => {
    const touch = e.touches[0]
    touchDragRef.current = {
      id: ticket.id,
      oldStatus: ticket.status,
      ghost: null,
      cardEl: e.currentTarget as HTMLElement,
      startX: touch.clientX,
      startY: touch.clientY,
      started: false,
    }
  }

  useEffect(() => {
    const handleTouchMove = (e: TouchEvent) => {
      const drag = touchDragRef.current
      if (!drag) return
      const touch = e.touches[0]
      if (!drag.started) {
        if (Math.abs(touch.clientX - drag.startX) < 5 && Math.abs(touch.clientY - drag.startY) < 5)
          return
        drag.started = true
        const ghost = drag.cardEl.cloneNode(true) as HTMLElement
        ghost.style.cssText = `position:fixed;pointer-events:none;z-index:9999;opacity:0.85;width:${drag.cardEl.offsetWidth}px;left:${touch.clientX - drag.cardEl.offsetWidth / 2}px;top:${touch.clientY - 20}px;transform:rotate(2deg);`
        document.body.appendChild(ghost)
        drag.ghost = ghost
        setDraggingId(drag.id)
      }
      e.preventDefault()
      if (drag.ghost) {
        drag.ghost.style.left = `${touch.clientX - drag.ghost.offsetWidth / 2}px`
        drag.ghost.style.top = `${touch.clientY - 20}px`
        drag.ghost.style.display = 'none'
        const el = document.elementFromPoint(touch.clientX, touch.clientY)
        drag.ghost.style.display = ''
        const col = el?.closest('[data-column]')
        setDragOverColumn(col?.getAttribute('data-column') || null)
      }
    }

    const handleTouchEnd = (e: TouchEvent) => {
      const drag = touchDragRef.current
      if (!drag) return
      let newStatus: string | null = null
      if (drag.started && drag.ghost) {
        const touch = e.changedTouches[0]
        drag.ghost.style.display = 'none'
        const el = document.elementFromPoint(touch.clientX, touch.clientY)
        newStatus = el?.closest('[data-column]')?.getAttribute('data-column') || null
        drag.ghost.remove()
      }
      touchDragRef.current = null
      setDraggingId(null)
      setDragOverColumn(null)
      // "Pausado" é coluna derivada do SLA e "Pendente Captura" é derivada da
      // captura — nenhum dos dois é destino de arrastar-e-soltar.
      if (newStatus === 'Pausado' || newStatus === 'Pendente Captura') return
      if (newStatus && newStatus !== drag.oldStatus) {
        onStatusChangeRef.current(drag.id, newStatus, drag.oldStatus)
      }
    }

    document.addEventListener('touchmove', handleTouchMove, { passive: false })
    document.addEventListener('touchend', handleTouchEnd)
    document.addEventListener('touchcancel', handleTouchEnd)
    return () => {
      document.removeEventListener('touchmove', handleTouchMove)
      document.removeEventListener('touchend', handleTouchEnd)
      document.removeEventListener('touchcancel', handleTouchEnd)
    }
  }, [])

  // Coluna DERIVADA "Pausado" (SLA pausado): não existe no select de status do
  // chamado — o chamado pausado mantém seu status real (ex.: "Aguardando
  // Cliente"). Com a coluna visível, o card aparece NELA (nunca também na
  // coluna do status — evita card duplicado); com ela oculta, o card volta
  // para a coluna do status real.
  const hasPausedColumn = !hiddenColumns.includes('Pausado')
  const boardColumns = (KANBAN_COLUMNS as readonly string[]).filter(
    (status) => !hiddenColumns.includes(status),
  )
  // Fonte de cards de cada coluna: o status real + os alias (ex.: "Novo"
  // também recebe "Aguardando Atribuição"/"Atribuído") — o alias só vale
  // quando a coluna do status real NÃO está visível, para não duplicar.
  // (Computado direto: hiddenColumns chega como array novo a cada render,
  // então um useMemo aqui nunca efetivaria e só enganaria o leitor.)
  const columnSourceStatuses: Record<string, string[]> = {}
  for (const status of boardColumns) {
    columnSourceStatuses[status] = getColumnSourceStatuses(status, boardColumns)
  }

  return (
    <div
      className={cn('flex gap-3 overflow-x-auto pb-4', isMobile && 'flex-col overflow-x-visible')}
    >
      {boardColumns.map((status) => {
        const isDerivedPaused = status === 'Pausado'
        const isPendingCapture = status === 'Pendente Captura'
        const sourceStatuses = columnSourceStatuses[status] || [status]
        // Coluna "Pendente Captura": além dos status alias, mostra TODO
        // chamado atribuído ao operador logado que ainda não foi capturado
        // (status, captured_at e expand.assigned_to), independentemente de
        // em qual coluna o chamado esteja.
        const pendingCapturePredicate = (t: TicketRecord) =>
          t.captured_at ? false : t.expand?.assigned_to?.id === userId
        const columnTickets = hasPausedColumn
          ? tickets.filter((t) =>
              isDerivedPaused
                ? t.sla_paused === true
                : (isPendingCapture
                    ? sourceStatuses.includes(t.status) || pendingCapturePredicate(t)
                    : sourceStatuses.includes(t.status) && t.sla_paused !== true) &&
                  t.sla_paused !== true,
            )
          : tickets.filter((t) =>
              isPendingCapture
                ? sourceStatuses.includes(t.status) || pendingCapturePredicate(t)
                : sourceStatuses.includes(t.status),
            )
        const isOver = dragOverColumn === status
        const colColor = getKanbanStatusColor(status)
        return (
          <div
            key={status}
            data-column={status}
            onDragOver={(e) => {
              e.preventDefault()
              setDragOverColumn(status)
            }}
            onDrop={(e) => handleDrop(e, status)}
            onDragLeave={() => setDragOverColumn((p) => (p === status ? null : p))}
            className={cn(
              'flex flex-shrink-0 flex-col w-80 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/60',
              isMobile && 'w-full',
              isOver && 'ring-2 ring-primary bg-primary/5',
            )}
          >
            <div className="flex items-center justify-between gap-2 px-3.5 py-3 border-b bg-slate-100/60 dark:bg-slate-800/40 rounded-t-xl">
              <div className="flex items-center gap-2 min-w-0">
                <span
                  aria-hidden="true"
                  className={cn('h-3 w-3 rounded-full flex-shrink-0', colColor.dot)}
                />
                <span className="text-sm font-bold text-slate-800 dark:text-slate-100 truncate">
                  {getStatusDisplayName(status)}
                </span>
              </div>
              <span className="text-xs font-bold text-slate-500 dark:text-slate-300 bg-slate-200/80 dark:bg-slate-700/80 rounded-full px-2.5 py-0.5">
                {columnTickets.length}
              </span>
            </div>
            <div className="flex flex-col gap-3 p-2.5 min-h-[80px] max-h-[calc(100vh-200px)] overflow-y-auto">
              {columnTickets.length === 0 ? (
                <p className="text-xs text-slate-400 dark:text-slate-500 text-center py-4">
                  Nenhum chamado nesta coluna
                </p>
              ) : (
                columnTickets.map((t) => (
                  <KanbanCard
                    key={t.id}
                    ticket={t}
                    canEdit={canEdit}
                    isSelected={selectedTicketId === t.id}
                    onSelect={onSelectTicket}
                    isDragging={draggingId === t.id}
                    onDragStart={handleDragStart}
                    onDragEnd={() => {
                      setDraggingId(null)
                      setDragOverColumn(null)
                    }}
                    onTouchStart={handleTouchStart}
                  />
                ))
              )}
            </div>
          </div>
        )
      })}
    </div>
  )
}
