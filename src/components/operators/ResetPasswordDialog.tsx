import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { KeyRound, MailCheck, MailX } from 'lucide-react'

interface ResetPasswordDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  operatorName: string
  operatorEmail: string
  emailSent: boolean
  emailError?: string | null
}

// v0.0.605 — a senha nova é gerada no BACKEND e enviada por e-mail ao operador.
// Este diálogo NUNCA exibe a senha: apenas confirma o resultado do envio.
export function ResetPasswordDialog({
  open,
  onOpenChange,
  operatorName,
  operatorEmail,
  emailSent,
  emailError,
}: ResetPasswordDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <div
            className={`flex items-center gap-2.5 ${
              emailSent
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-amber-600 dark:text-amber-400'
            }`}
          >
            {emailSent ? <MailCheck className="h-6 w-6" /> : <MailX className="h-6 w-6" />}
            <DialogTitle className="text-lg font-bold">
              {emailSent ? 'Senha Redefinida e Enviada por E-mail' : 'Senha Redefinida'}
            </DialogTitle>
          </div>
          <DialogDescription className="text-xs text-muted-foreground pt-1">
            Uma nova senha temporária foi gerada para o operador <strong>{operatorName}</strong> (
            {operatorEmail}).
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-3">
          {emailSent ? (
            <div className="p-3 rounded-lg bg-emerald-50 text-emerald-900 border border-emerald-200 text-xs dark:bg-emerald-950/40 dark:border-emerald-900 dark:text-emerald-200 flex items-start gap-2">
              <KeyRound className="h-4 w-4 shrink-0 mt-0.5" />
              <span>
                O e-mail com o login, a nova senha e o link do portal foi enviado para{' '}
                <strong>{operatorEmail}</strong>. A senha não é exibida em tela por segurança.
              </span>
            </div>
          ) : (
            <div className="p-3 rounded-lg bg-amber-50 text-amber-900 border border-amber-200 text-xs dark:bg-amber-950/40 dark:border-amber-900 dark:text-amber-200 flex items-start gap-2">
              <KeyRound className="h-4 w-4 shrink-0 mt-0.5" />
              <span>
                A senha foi redefinida, mas o e-mail não pôde ser enviado
                {emailError ? ` (${emailError})` : ''}. Verifique o endereço{' '}
                <strong>{operatorEmail}</strong> ou configure o servidor SMTP e utilize a opção de
                redefinição novamente.
              </span>
            </div>
          )}
        </div>

        <DialogFooter>
          <Button onClick={() => onOpenChange(false)} className="w-full">
            Entendido e Concluir
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
