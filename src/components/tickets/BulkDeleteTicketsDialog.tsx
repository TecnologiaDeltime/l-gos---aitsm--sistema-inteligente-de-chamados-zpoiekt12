import { useState } from 'react'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Loader2 } from 'lucide-react'
import { useBulkTicketActions } from '@/hooks/use-bulk-ticket-actions'

interface BulkDeleteTicketsDialogProps {
  open: boolean
  /** Chamados selecionados a excluir em massa. */
  tickets: { id: string; number?: string; title?: string }[]
  onOpenChange: (open: boolean) => void
  /** IDs realmente excluídos (a Fila os remove do estado/da lista). */
  onDeleted: (deletedIds: string[]) => void
}

/**
 * Confirmação de EXCLUSÃO EM MASSA dos chamados selecionados — mesma rota do
 * hook A0_ticket_delete (POST /backend/v1/tickets/{id}/delete), mesma exigência
 * de digitar "EXCLUIR" do diálogo unitário, agora para o lote inteiro.
 * O backend gera backup prévio por chamado e grava cada entrada no Log de
 * Auditoria; este diálogo só confirma a intenção e chama o serviço.
 */
export function BulkDeleteTicketsDialog({
  open,
  tickets,
  onOpenChange,
  onDeleted,
}: BulkDeleteTicketsDialogProps) {
  const { applyBulkDelete, applying } = useBulkTicketActions()
  const [confirmText, setConfirmText] = useState('')
  const canConfirm = confirmText.trim().toUpperCase() === 'EXCLUIR' && tickets.length > 0

  const handleDelete = async () => {
    if (!canConfirm) return
    const result = await applyBulkDelete(tickets.map((t) => t.id))
    // Devolve à Fila somente os que realmente saíram do banco (okIds — os que
    // falharam permanecem na lista para nova tentativa).
    if (result.okIds.length > 0) {
      onDeleted(result.okIds)
    }
    if (result.failed === 0) {
      onOpenChange(false)
      setConfirmText('')
    }
  }

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle className="text-base font-semibold text-red-600 dark:text-red-400">
            Excluir {tickets.length} chamado(s) permanentemente?
          </AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="text-xs text-slate-500 space-y-2">
              <p>
                Você selecionou{' '}
                <strong className="text-slate-800 dark:text-slate-200">
                  {tickets.length} chamado(s)
                </strong>{' '}
                para exclusão permanente:
              </p>
              <ul className="max-h-32 list-inside list-disc overflow-y-auto rounded border border-slate-200 bg-slate-50 p-2 text-xs dark:border-slate-700 dark:bg-slate-900/40">
                {tickets.map((t) => (
                  <li key={t.id}>
                    <strong>{t.number || t.id}</strong>
                    {t.title ? ` — ${t.title}` : ''}
                  </li>
                ))}
              </ul>
              <p className="rounded border border-red-200 bg-red-50 p-2 text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-400">
                Esta ação é irreversível: os chamados e seus registros vinculados serão apagados. Um
                backup prévio de cada um é gerado automaticamente e cada exclusão será gravada no
                Log de Auditoria com seu usuário, data e horário.
              </p>
              <div className="space-y-1.5">
                <Label htmlFor="bulk-delete-confirm" className="text-xs font-medium">
                  Para confirmar, digite <strong>EXCLUIR</strong> no campo abaixo:
                </Label>
                <Input
                  id="bulk-delete-confirm"
                  value={confirmText}
                  onChange={(e) => setConfirmText(e.target.value)}
                  placeholder="EXCLUIR"
                  autoComplete="off"
                  disabled={applying}
                />
              </div>
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={applying}>Cancelar</AlertDialogCancel>
          <AlertDialogAction
            disabled={!canConfirm || applying}
            onClick={(e) => {
              // Evita fechar antes da chamada concluir (fechamento controlado
              // por onOpenChange após o sucesso).
              e.preventDefault()
              handleDelete()
            }}
            className="bg-red-600 text-white hover:bg-red-700"
          >
            {applying ? (
              <>
                <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                Excluindo...
              </>
            ) : (
              `Excluir ${tickets.length} chamado(s)`
            )}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
