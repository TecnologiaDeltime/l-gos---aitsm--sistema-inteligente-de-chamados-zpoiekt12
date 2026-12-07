import { useCallback, useState } from 'react'
import { toast } from 'sonner'
import { updateTicket, deleteTicket, batchDelegateTickets } from '@/services/tickets'

type BulkField = 'priority' | 'status'

export interface BulkActionResult {
  success: number
  failed: number
  /** IDs que efetivamente foram aplicados (na ordem da chamada). */
  okIds: string[]
  /** IDs que falharam — a Fila os mantém selecionados para nova tentativa. */
  failedIds: string[]
}

interface UseBulkTicketActionsResult {
  applying: boolean
  /** Aplica o mesmo valor a todos os selecionados. */
  applyFieldUpdate: (ids: string[], field: BulkField, value: string) => Promise<BulkActionResult>
  /** Exclui todos os selecionados pelo hook A0_ticket_delete (rota individual). */
  applyBulkDelete: (ids: string[]) => Promise<BulkActionResult>
  /** Atribui o mesmo operador a todos os selecionados (rota em lote do backend). */
  applyBulkAssign: (ids: string[], operatorId: string) => Promise<BulkActionResult>
}

/**
 * Ações em massa da fila — alterar STATUS/PRIORIDADE e EXCLUIR.
 * Atribuição usa o fluxo próprio de delegação (BatchDelegateDialog);
 * exclusão segue a rota do hook A0_ticket_delete (backup + auditoria).
 * Chamadas sequenciais de propósito: evita rajada no PocketBase e permite
 * reportar exatamente quantos falharam (falha parcial).
 */
export function useBulkTicketActions(): UseBulkTicketActionsResult {
  const [applying, setApplying] = useState(false)

  const runSequential = useCallback(
    async (
      ids: string[],
      fn: (id: string) => Promise<unknown>,
      messages: {
        successAll: string
        successPartial: (ok: number, failed: number) => string
      },
    ): Promise<BulkActionResult> => {
      const okIds: string[] = []
      const failedIds: string[] = []
      /** Motivo legível por chamado que falhou (ex.: 'CH-0012: motivo do backend'). */
      const failureReasons: string[] = []
      if (ids.length === 0) return { success: 0, failed: 0, okIds, failedIds }
      setApplying(true)
      try {
        for (const id of ids) {
          try {
            await fn(id)
            okIds.push(id)
          } catch (err) {
            failedIds.push(id)
            // O motivo devolvido pelo backend (deleteTicket já rejeita com a
            // mensagem do hook) é exibido por chamado — nunca só o ID cru.
            const reason = err instanceof Error && err.message ? err.message : 'motivo desconhecido'
            failureReasons.push(`${id}: ${reason}`)
          }
        }
        if (failedIds.length === 0) {
          toast.success(messages.successAll)
        } else {
          toast.warning(
            `${messages.successPartial(okIds.length, failedIds.length)} Motivo — ${failureReasons.join('; ')}`,
            { duration: 10000 },
          )
        }
        return { success: okIds.length, failed: failedIds.length, okIds, failedIds }
      } finally {
        setApplying(false)
      }
    },
    [],
  )

  const applyFieldUpdate = useCallback(
    async (ids: string[], field: BulkField, value: string) => {
      const label = field === 'priority' ? 'Prioridade alterada' : 'Status alterado'
      return runSequential(ids, (id) => updateTicket(id, { [field]: value }), {
        successAll: `${label} em todos os ${ids.length} chamado(s) selecionado(s).`,
        successPartial: (ok, failed) => `${label} em ${ok} chamado(s); ${failed} falharam.`,
      })
    },
    [runSequential],
  )

  const applyBulkDelete = useCallback(
    async (ids: string[]) => {
      return runSequential(ids, (id) => deleteTicket(id), {
        successAll: `${ids.length} chamado(s) excluído(s) com sucesso. Backup e registro no Log de Auditoria gerados para cada um.`,
        successPartial: (ok, failed) =>
          `${ok} chamado(s) excluído(s); ${failed} não puderam ser excluídos.`,
      })
    },
    [runSequential],
  )

  const applyBulkAssign = useCallback(async (ids: string[], operatorId: string) => {
    if (!operatorId || ids.length === 0) return { success: 0, failed: 0, okIds: [], failedIds: [] }
    setApplying(true)
    try {
      // Rota EM LOTE do backend (mesma do "Delegar"): valida permissão de
      // atribuição, atualiza SLA/histórico por chamado e devolve falhas.
      const result = (await batchDelegateTickets(ids, 'technician', operatorId)) as {
        success?: number
        errors?: number
        error_details?: { ticket_number?: string }[]
      }
      const ok = result?.success ?? 0
      const failed = result?.errors ?? 0
      const failedNumbers = (result?.error_details || [])
        .map((d) => d.ticket_number)
        .filter(Boolean)
      if (failed === 0) {
        toast.success(`${ok} chamado(s) atribuído(s) ao operador com sucesso.`)
      } else {
        toast.warning(
          `${ok} chamado(s) atribuído(s); ${failed} falharam.` +
            (failedNumbers.length ? ` Chamados: ${failedNumbers.join(', ')}` : ''),
        )
      }
      return { success: ok, failed, okIds: [], failedIds: [] }
    } catch {
      toast.error('Erro ao atribuir os chamados em lote. Tente novamente.')
      return { success: 0, failed: ids.length, okIds: [], failedIds: ids }
    } finally {
      setApplying(false)
    }
  }, [])

  return { applying, applyFieldUpdate, applyBulkDelete, applyBulkAssign }
}
