import { useCallback, useEffect, useMemo, useState } from 'react'
import { Search, UserCheck, UserX } from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'
import { listChatTransferOperators, type ChatTransferOperator } from '@/services/chat-central'
import { getUserAvatarUrl } from '@/lib/avatar'

interface TransferDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  visitorLabel: string
  /** id do operador atual (excluído da lista — não transfere para si mesmo) */
  currentOperatorId: string
  onConfirm: (targetId: string, targetName: string, note: string) => Promise<void>
}

/**
 * Dialog de transferência de conversa entre operadores da Central de
 * Atendimento via Chat. Lista apenas operadores elegíveis (a permissão
 * chat_attendance_operate é validada no backend, que também recusa destino
 * igual ao remetente).
 */
export function ChatTransferDialog({
  open,
  onOpenChange,
  visitorLabel,
  currentOperatorId,
  onConfirm,
}: TransferDialogProps) {
  const [operators, setOperators] = useState<ChatTransferOperator[]>([])
  const [loading, setLoading] = useState(false)
  const [search, setSearch] = useState('')
  const [selected, setSelected] = useState<ChatTransferOperator | null>(null)
  const [note, setNote] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')

  const loadOperators = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const list = await listChatTransferOperators()
      setOperators(list)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao carregar operadores.')
      setOperators([])
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!open) return
    setSearch('')
    setSelected(null)
    setNote('')
    setError('')
    loadOperators()
  }, [open, loadOperators])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return operators
    return operators.filter(
      (o) => o.name.toLowerCase().includes(q) || o.email.toLowerCase().includes(q),
    )
  }, [operators, search])

  const handleConfirm = async () => {
    if (!selected || submitting) return
    setSubmitting(true)
    setError('')
    try {
      await onConfirm(selected.id, selected.name, note.trim())
      onOpenChange(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao transferir a conversa.')
    } finally {
      setSubmitting(false)
    }
  }

  const getInitials = (name: string) =>
    name
      .split(' ')
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase())
      .join('')

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Transferir conversa</DialogTitle>
          <DialogDescription>
            Escolha o operador que vai continuar o atendimento de {visitorLabel || 'visitante'}.
            Ele(a) recebe uma notificação e a conversa passa a ser dele(a).
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="relative">
            <Search
              className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden
            />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar operador por nome ou e-mail…"
              aria-label="Buscar operador"
              className="pl-8"
            />
          </div>

          <div
            className="max-h-64 min-h-32 space-y-1 overflow-y-auto rounded-lg border p-1"
            role="listbox"
            aria-label="Operadores disponíveis"
          >
            {loading ? (
              <p className="p-3 text-sm text-muted-foreground">Carregando operadores…</p>
            ) : filtered.length === 0 ? (
              <p className="flex items-center gap-2 p-3 text-sm text-muted-foreground">
                <UserX className="size-4" aria-hidden />
                Nenhum outro operador com permissão de atendimento via chat.
              </p>
            ) : (
              filtered.map((op) => (
                <button
                  key={op.id}
                  type="button"
                  role="option"
                  aria-selected={selected?.id === op.id}
                  onClick={() => setSelected(op)}
                  className={cn(
                    'flex w-full items-center gap-3 rounded-md px-2 py-2 text-left transition-colors hover:bg-accent/50',
                    'focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
                    selected?.id === op.id && 'bg-accent',
                  )}
                >
                  <Avatar className="size-8">
                    {op.avatar ? (
                      <AvatarImage
                        src={getUserAvatarUrl({ id: op.id, avatar: op.avatar })}
                        alt=""
                      />
                    ) : null}
                    <AvatarFallback>{getInitials(op.name)}</AvatarFallback>
                  </Avatar>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{op.name}</span>
                    <span className="block truncate text-xs text-muted-foreground">{op.email}</span>
                  </span>
                  {op.online ? (
                    <Badge
                      className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30"
                      variant="outline"
                    >
                      Online
                    </Badge>
                  ) : (
                    <span className="text-xs text-muted-foreground">Offline</span>
                  )}
                  {selected?.id === op.id && (
                    <UserCheck className="size-4 text-amber-500" aria-hidden />
                  )}
                </button>
              ))
            )}
          </div>

          <div className="space-y-1.5">
            <label htmlFor="transfer-note" className="text-sm font-medium">
              Observação para o colega <span className="text-muted-foreground">(opcional)</span>
            </label>
            <textarea
              id="transfer-note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={2}
              placeholder="Ex.: cliente aguardando retorno sobre o chamado 1042…"
              className="flex w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-xs placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            />
          </div>

          {error && (
            <p role="alert" className="text-sm text-red-600 dark:text-red-400">
              {error}
            </p>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={submitting}>
            Cancelar
          </Button>
          <Button onClick={handleConfirm} disabled={!selected || submitting}>
            {submitting ? 'Transferindo…' : 'Transferir conversa'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
