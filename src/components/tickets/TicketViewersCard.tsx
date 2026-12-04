import { useEffect, useState } from 'react'
import { Eye, Loader2 } from 'lucide-react'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { TicketSheetCard } from '@/components/tickets/TicketSheetCard'
import { getTicketViewers, type TicketViewer } from '@/services/ticket-viewers'
import { formatDateTime } from '@/lib/date-format'

/** Iniciais para o AvatarFallback (mesma regra de TicketParticipantsViewer). */
function getInitials(name: string): string {
  if (!name) return 'U'
  const parts = name.trim().split(/\s+/)
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
}

/** Idade relativa em pt-BR ("há 5 min", "há 2 horas"…), dd/mm/aa hh:mm depois de 7 dias. */
function formatViewedRelative(dateIso?: string): string {
  if (!dateIso) return '—'
  const date = new Date(dateIso)
  if (isNaN(date.getTime())) return '—'
  const diffMs = Date.now() - date.getTime()
  if (diffMs < 0) return 'agora'
  const diffMinutes = Math.floor(diffMs / 60000)
  if (diffMinutes < 1) return 'agora mesmo'
  if (diffMinutes < 60) return `há ${diffMinutes} min`
  const diffHours = Math.floor(diffMinutes / 60)
  if (diffHours < 24) return diffHours === 1 ? 'há 1 hora' : `há ${diffHours} horas`
  const diffDays = Math.floor(diffHours / 24)
  if (diffDays < 7) return diffDays === 1 ? 'há 1 dia' : `há ${diffDays} dias`
  return formatDateTime(dateIso)
}

/** URL da foto de perfil (padrão de src/lib/avatar.ts, sem depender do objeto user). */
function viewerAvatarUrl(v: TicketViewer): string {
  if (!v.avatar) return ''
  const base = (import.meta.env.VITE_POCKETBASE_URL || '').replace(/\/$/, '')
  return `${base}/api/files/users/${v.user_id}/${v.avatar}`
}

/**
 * Seção "Quem viu" da ficha do chamado (coluna direita). Lista, por pessoa,
 * avatar, nome e "viu há X" da última visualização; tooltip com primeira e
 * última visualização de cada usuário. Gated pela permissão 'ticket_viewers' —
 * o hook A0_ticket_view.js também devolve 403 sem a permissão (dupla barreira).
 */
export function TicketViewersCard({ ticketId }: { ticketId: string }) {
  const [viewers, setViewers] = useState<TicketViewer[]>([])
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let alive = true
    setLoading(true)
    setFailed(false)
    getTicketViewers(ticketId)
      .then((list) => {
        if (alive) {
          setViewers(list)
          setLoading(false)
        }
      })
      .catch(() => {
        if (alive) {
          setFailed(true)
          setLoading(false)
        }
      })
    return () => {
      alive = false
    }
  }, [ticketId])

  return (
    <TicketSheetCard
      title="Quem viu"
      icon={<Eye className="h-3.5 w-3.5" />}
      contentClassName="space-y-2"
    >
      {loading ? (
        <div className="flex items-center gap-2 py-1 text-xs text-muted-foreground">
          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          Carregando visualizações…
        </div>
      ) : failed ? (
        <p className="py-1 text-xs text-muted-foreground">Não foi possível carregar.</p>
      ) : viewers.length === 0 ? (
        <p className="py-1 text-xs text-muted-foreground">Ninguém visualizou ainda.</p>
      ) : (
        <TooltipProvider delayDuration={200}>
          <ul className="space-y-2">
            {viewers.map((v) => (
              <li key={v.user_id} className="flex items-center gap-2.5">
                <Avatar className="h-7 w-7 shrink-0">
                  {v.avatar && <AvatarImage src={viewerAvatarUrl(v)} alt={`Foto de ${v.name}`} />}
                  <AvatarFallback className="text-[10px] font-semibold">
                    {getInitials(v.name)}
                  </AvatarFallback>
                </Avatar>
                <div className="min-w-0 flex-1 leading-tight">
                  <p className="truncate text-sm font-medium">{v.name}</p>
                  <p className="truncate text-xs text-muted-foreground">
                    {v.last_viewed_at
                      ? `viu ${formatViewedRelative(v.last_viewed_at)}`
                      : 'Sem registro'}
                  </p>
                </div>
                {(v.first_viewed_at || v.last_viewed_at) && (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <span
                        className="shrink-0 cursor-help text-[11px] text-muted-foreground"
                        tabIndex={0}
                        aria-label={`Primeira visualização ${formatDateTime(v.first_viewed_at)}, última ${formatDateTime(v.last_viewed_at)}`}
                      >
                        {formatViewedRelative(v.last_viewed_at || v.first_viewed_at)}
                      </span>
                    </TooltipTrigger>
                    <TooltipContent side="left" className="text-xs">
                      <p>1ª visualização: {formatDateTime(v.first_viewed_at)}</p>
                      <p>Última: {formatDateTime(v.last_viewed_at)}</p>
                    </TooltipContent>
                  </Tooltip>
                )}
              </li>
            ))}
          </ul>
        </TooltipProvider>
      )}
    </TicketSheetCard>
  )
}
