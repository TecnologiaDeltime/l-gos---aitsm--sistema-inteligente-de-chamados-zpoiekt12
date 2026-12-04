import { useEffect, useState } from 'react'
import { Loader2, Users, Trash2, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { getUsers, UserItem } from '@/services/users'
import { useBulkTicketActions } from '@/hooks/use-bulk-ticket-actions'

const PRIORITY_OPTIONS = ['Crítica', 'Alta', 'Média', 'Baixa']

const STATUS_OPTIONS = [
  'Novo',
  'Atribuído',
  'Em Atendimento',
  'Pendente',
  'Aguardando Cliente',
  'Aguardando Aprovação',
  'Agendado',
  'Resolvido',
  'Encerrado',
  'Cancelado',
  'Reaberto',
  'Reprovado',
]

const OPERATORS_FILTER = "(role = 'tecnico' || role = 'gestor' || role = 'admin') && active = true"

interface BulkActionsBarProps {
  selectedIds: string[]
  canAssign: boolean
  canEditFields: boolean
  canDelete: boolean
  /** Desabilita os controles enquanto outra operação (delegação) roda na Fila. */
  disabled?: boolean
  /** Requisição concluída: a Fila recarrega a lista e limpa a seleção. */
  onApplied: () => void
  /** "Limpar" — zera a seleção sem recarregar nada. */
  onClearSelection: () => void
  /** "Excluir selecionados" — a Fila abre o BulkDeleteTicketsDialog. */
  onRequestDelete: () => void
}

/**
 * Barra de AÇÕES EM MASSA da Fila de Tickets — aparece quando há chamados
 * selecionados, com a contagem. Atribuir operador vai pela rota EM LOTE do
 * backend (batch-delegate); status e prioridade aplicam o mesmo valor a todos
 * os selecionados; Excluir segue a permissão 'ticket_delete' e a confirmação
 * digitando "EXCLUIR".
 */
export function BulkActionsBar({
  selectedIds,
  canAssign,
  canEditFields,
  canDelete,
  disabled,
  onApplied,
  onClearSelection,
  onRequestDelete,
}: BulkActionsBarProps) {
  const { applying, applyFieldUpdate, applyBulkAssign } = useBulkTicketActions()
  const [analysts, setAnalysts] = useState<UserItem[]>([])
  const busy = applying || !!disabled

  // Operadores para o select de atribuição em massa (mesma base da delegação).
  useEffect(() => {
    if (!canAssign) return
    let alive = true
    getUsers(OPERATORS_FILTER)
      .then((list) => {
        if (alive) setAnalysts(list)
      })
      .catch(() => {
        if (alive) setAnalysts([])
      })
    return () => {
      alive = false
    }
  }, [canAssign])

  const handleFieldUpdate = async (field: 'priority' | 'status', value: string) => {
    const result = await applyFieldUpdate(selectedIds, field, value)
    if (result.success > 0) onApplied()
  }

  const handleAssign = async (operatorId: string) => {
    const result = await applyBulkAssign(selectedIds, operatorId)
    if (result.success > 0) onApplied()
  }

  if (selectedIds.length === 0) return null

  return (
    <div
      role="toolbar"
      aria-label="Ações em massa para os chamados selecionados"
      className="mb-3 flex flex-wrap items-center gap-2 rounded-lg border bg-muted/40 px-3 py-2"
    >
      <span className="text-sm font-medium">{selectedIds.length} chamado(s) selecionado(s)</span>

      {canAssign && (
        <Select onValueChange={handleAssign} disabled={busy} value="">
          <SelectTrigger className="h-8 w-[190px]" aria-label="Atribuir operador em massa">
            <Users className="mr-1.5 h-3.5 w-3.5 text-muted-foreground" />
            <SelectValue placeholder="Atribuir operador" />
          </SelectTrigger>
          <SelectContent>
            {analysts.length === 0 ? (
              <div className="px-2 py-1.5 text-xs text-muted-foreground">
                Nenhum operador disponível.
              </div>
            ) : (
              analysts.map((a) => (
                <SelectItem key={a.id} value={a.id}>
                  {a.name || a.email}
                </SelectItem>
              ))
            )}
          </SelectContent>
        </Select>
      )}

      {canEditFields && (
        <>
          <Select onValueChange={(v) => handleFieldUpdate('status', v)} disabled={busy}>
            <SelectTrigger className="h-8 w-[160px]" aria-label="Alterar status em massa">
              <SelectValue placeholder="Alterar status" />
            </SelectTrigger>
            <SelectContent>
              {STATUS_OPTIONS.map((s) => (
                <SelectItem key={s} value={s}>
                  {s}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select onValueChange={(v) => handleFieldUpdate('priority', v)} disabled={busy}>
            <SelectTrigger className="h-8 w-[170px]" aria-label="Alterar prioridade em massa">
              <SelectValue placeholder="Alterar prioridade" />
            </SelectTrigger>
            <SelectContent>
              {PRIORITY_OPTIONS.map((p) => (
                <SelectItem key={p} value={p}>
                  {p}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </>
      )}

      {canDelete && (
        <Button
          size="sm"
          variant="outline"
          className="h-8 border-red-300 text-red-600 hover:bg-red-50 hover:text-red-700 dark:border-red-900/60 dark:text-red-400 dark:hover:bg-red-950/40"
          disabled={busy}
          onClick={onRequestDelete}
        >
          <Trash2 className="mr-1.5 h-3.5 w-3.5" />
          Excluir selecionados
        </Button>
      )}

      {applying && (
        <span className="flex items-center gap-1 text-xs text-muted-foreground">
          <Loader2 className="h-3 w-3 animate-spin" /> Aplicando...
        </span>
      )}

      <Button
        size="sm"
        variant="ghost"
        className="ml-auto h-8"
        aria-label="Limpar seleção"
        disabled={busy}
        onClick={onClearSelection}
      >
        <X className="mr-1 h-3.5 w-3.5" />
        Limpar
      </Button>
    </div>
  )
}
