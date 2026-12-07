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
import { deleteTicket } from '@/services/tickets'
import { useToast } from '@/hooks/use-toast'
import { getErrorMessage, getServerValidationMessage } from '@/lib/pocketbase/errors'
import { Loader2 } from 'lucide-react'

interface DeleteTicketDialogProps {
  open: boolean
  /** Chamado a excluir — `null` mantém o diálogo fechado/limpo. */
  ticket: { id: string; number?: string; title?: string } | null
  onOpenChange: (open: boolean) => void
  /** Chamado após a exclusão confirmada (remover da lista/estado, navegar etc.). */
  onDeleted: (ticketId: string) => void
}

/**
 * Confirmação de EXCLUSÃO PERMANENTE do chamado — rota do hook A0_ticket_delete
 * (POST /backend/v1/tickets/{id}/delete). O backend gera backup prévio em
 * production_reset_backups e grava a entrada no Log de Auditoria; este diálogo
 * só confirma a intenção e chama o serviço.
 */
export function DeleteTicketDialog({
  open,
  ticket,
  onOpenChange,
  onDeleted,
}: DeleteTicketDialogProps) {
  const { toast } = useToast()
  const [deleting, setDeleting] = useState(false)

  const handleDelete = async () => {
    if (!ticket) return
    setDeleting(true)
    try {
      await deleteTicket(ticket.id)
      toast({
        title: 'Chamado excluído',
        description: `O chamado ${ticket.number || ticket.id} foi removido permanentemente e a ação foi registrada no Log de Auditoria.`,
      })
      onOpenChange(false)
      onDeleted(ticket.id)
    } catch (err) {
      toast({
        title: 'Erro ao excluir chamado',
        // Motivo legível devolvido pelo hook A0_ticket_delete ({ error: "..." })
        // — deleteTicket já o extrai e rejeita com Error(message).
        description:
          err instanceof Error && err.message
            ? err.message
            : getServerValidationMessage(err) || getErrorMessage(err),
        variant: 'destructive',
      })
    } finally {
      setDeleting(false)
    }
  }

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle className="text-base font-semibold text-red-600 dark:text-red-400">
            Excluir chamado permanentemente?
          </AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="text-xs text-slate-500 space-y-2">
              <p>
                Tem certeza de que deseja excluir o chamado{' '}
                <strong className="text-slate-800 dark:text-slate-200">
                  {ticket?.number || ticket?.id}
                </strong>
                {ticket?.title ? (
                  <>
                    {' '}
                    — <strong>{ticket.title}</strong>
                  </>
                ) : null}
                ?
              </p>
              <p className="rounded border border-red-200 bg-red-50 p-2 text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-400">
                Esta ação é irreversível: o chamado e seus registros vinculados serão apagados. Um
                backup prévio é gerado automaticamente e a exclusão será gravada no Log de Auditoria
                com seu usuário, data e horário.
              </p>
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={deleting}>Cancelar</AlertDialogCancel>
          <AlertDialogAction
            disabled={deleting}
            onClick={(e) => {
              // Evita fechar o diálogo antes da chamada concluir (o fechamento é
              // controlado por onOpenChange após o sucesso/falha).
              e.preventDefault()
              handleDelete()
            }}
            className="bg-red-600 text-white hover:bg-red-700"
          >
            {deleting ? (
              <>
                <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                Excluindo...
              </>
            ) : (
              'Confirmar Exclusão'
            )}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
