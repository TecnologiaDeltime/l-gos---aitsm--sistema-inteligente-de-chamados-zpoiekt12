import { useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Clock,
  History,
  PauseCircle,
  PlayCircle,
  Sunrise,
} from 'lucide-react'
import {
  getTicketSlaEvents,
  type SlaEventType,
  type TicketSlaEvent,
} from '@/services/ticket-sla-events'
import { formatDateTime } from '@/lib/date-format'
import { cn } from '@/lib/utils'
import { Skeleton } from '@/components/ui/skeleton'

/**
 * HISTÓRICO VISUAL DO SLA — linha do tempo dos prazos na ficha do chamado.
 *
 * Fonte: coleção ticket_sla_events, alimentada pelo hook observador
 * A2_sla_events_watcher.js. Chamados antigos (sem eventos retroativos) mostram
 * apenas o que houver — a UI não inventa dados.
 */

const EVENT_CONFIG: Record<
  SlaEventType,
  { label: string; icon: typeof Clock; dot: string; iconColor: string }
> = {
  created: {
    label: 'Chamado criado — SLA iniciado',
    icon: Clock,
    dot: 'bg-blue-500',
    iconColor: 'text-blue-600',
  },
  response_deadline_changed: {
    label: 'Prazo de resposta movido',
    icon: CalendarClock,
    dot: 'bg-amber-500',
    iconColor: 'text-amber-600',
  },
  solution_deadline_changed: {
    label: 'Prazo de solução movido',
    icon: CalendarClock,
    dot: 'bg-amber-500',
    iconColor: 'text-amber-600',
  },
  captured: {
    label: 'Captura',
    icon: CheckCircle2,
    dot: 'bg-emerald-500',
    iconColor: 'text-emerald-600',
  },
  sla_paused: {
    label: 'SLA pausado',
    icon: PauseCircle,
    dot: 'bg-orange-500',
    iconColor: 'text-orange-600',
  },
  sla_resumed: {
    label: 'SLA retomado',
    icon: PlayCircle,
    dot: 'bg-blue-500',
    iconColor: 'text-blue-600',
  },
  paused_out_of_hours: {
    label: 'Contagem pausada (fora do expediente)',
    icon: Sunrise,
    dot: 'bg-slate-400',
    iconColor: 'text-slate-500',
  },
  resumed_from_out_of_hours: {
    label: 'Contagem retomada (expediente)',
    icon: Sunrise,
    dot: 'bg-slate-400',
    iconColor: 'text-slate-500',
  },
  sla_violated: {
    label: 'SLA violado',
    icon: AlertTriangle,
    dot: 'bg-red-500',
    iconColor: 'text-red-600',
  },
  resolved: {
    label: 'Chamado resolvido',
    icon: CheckCircle2,
    dot: 'bg-emerald-500',
    iconColor: 'text-emerald-600',
  },
}

function eventTitle(ev: TicketSlaEvent): string {
  const cfg = EVENT_CONFIG[ev.event_type] ?? EVENT_CONFIG.created
  if (ev.event_type === 'captured') {
    // note é opcional no schema — ausente/vazio = captura dentro do prazo.
    return (ev.note || '').includes('estourado')
      ? 'Captura — SLA Resposta estourado'
      : 'Captura — SLA Resposta cumprido'
  }
  return cfg.label
}

/** Normaliza um datetime do PocketBase ("2026-12-07 09:00:00.000Z") para ISO. */
function toIso(v: string): string {
  if (!v) return ''
  try {
    const d = new Date(v.replace(' ', 'T'))
    return isNaN(d.getTime()) ? '' : d.toISOString()
  } catch {
    return ''
  }
}

interface TicketSlaTimelineProps {
  ticketId: string
  className?: string
}

export function TicketSlaTimeline({ ticketId, className }: TicketSlaTimelineProps) {
  // Carregamento local (useEffect + estado) — o app não tem QueryClientProvider,
  // e um useQuery aqui derrubava a ficha inteira com "No QueryClient set".
  const [events, setEvents] = useState<TicketSlaEvent[] | null>(null)

  useEffect(() => {
    let cancelled = false
    setEvents(null)
    getTicketSlaEvents(ticketId)
      .then((list) => {
        if (!cancelled) setEvents(list)
      })
      .catch(() => {
        if (!cancelled) setEvents([])
      })
    return () => {
      cancelled = true
    }
  }, [ticketId])

  const isLoading = events === null

  const ordered = useMemo(
    () =>
      [...(events ?? [])].sort(
        (a, b) => new Date(toIso(a.created)).getTime() - new Date(toIso(b.created)).getTime(),
      ),
    [events],
  )

  if (isLoading) {
    return (
      <div className={cn('space-y-3', className)} aria-busy="true">
        <Skeleton className="h-4 w-40" />
        <Skeleton className="h-16 w-full" />
        <Skeleton className="h-16 w-full" />
      </div>
    )
  }

  if (!ordered.length) {
    return (
      <div
        className={cn(
          'flex items-center gap-2 rounded-md border border-dashed p-3 text-sm text-muted-foreground',
          className,
        )}
      >
        <History className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span>
          Sem histórico de SLA registrado. Eventos passam a ser gravados a partir da próxima mudança
          de prazo, pausa ou violação neste chamado.
        </span>
      </div>
    )
  }

  return (
    <ol className={cn('relative space-y-4 border-l-2 border-muted pl-5', className)}>
      {ordered.map((ev) => {
        const cfg = EVENT_CONFIG[ev.event_type] ?? EVENT_CONFIG.created
        const Icon = cfg.icon
        const oldIso = toIso(ev.old_deadline)
        const newIso = toIso(ev.new_deadline)
        const isMove = !!oldIso && !!newIso && oldIso !== newIso
        return (
          <li key={ev.id} className="relative">
            {/* Marcador do evento sobre a linha do tempo */}
            <span
              className={cn(
                'absolute -left-[27px] top-0.5 flex h-4 w-4 items-center justify-center rounded-full ring-2 ring-background',
                cfg.dot,
              )}
              aria-hidden="true"
            >
              <Icon className="h-2.5 w-2.5 text-white" />
            </span>

            <p className="text-sm font-medium leading-tight">{eventTitle(ev)}</p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {formatDateTime(toIso(ev.created))}
              {ev.sla_type === 'response' ? ' · SLA Resposta' : ''}
              {ev.sla_type === 'solution' ? ' · SLA Solução' : ''}
            </p>

            {isMove && (
              <p className="mt-1 text-xs">
                <span className="text-muted-foreground line-through">{formatDateTime(oldIso)}</span>
                <span className="mx-1 text-muted-foreground">→</span>
                <span className="font-medium">{formatDateTime(newIso)}</span>
              </p>
            )}
            {!isMove && newIso && ev.event_type !== 'created' && (
              <p className="mt-1 text-xs">
                <span className="text-muted-foreground">Prazo: </span>
                <span className="font-medium">{formatDateTime(newIso)}</span>
              </p>
            )}

            {ev.note && !isMove && <p className="mt-1 text-xs text-muted-foreground">{ev.note}</p>}
          </li>
        )
      })}
    </ol>
  )
}
