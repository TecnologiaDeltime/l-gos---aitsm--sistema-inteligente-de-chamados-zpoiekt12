import { Hand, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

interface PendingCaptureAlertProps {
  /** true quando o chamado está aberto e sem captura (`captured_by` vazio). */
  pending: boolean
  /** Quem tem permissão 'tickets_capture' vê o botão; quem só vê, vê o alerta sem botão. */
  canCapture: boolean
  /** true enquanto a captura está em andamento (desabilita o botão). */
  loading?: boolean
  onCapture?: () => void
  className?: string
}

const TEXT =
  'Captura pendente — este chamado precisa ser capturado antes de ser resolvido ou receber horas.'

/**
 * ALERTA DE CAPTURA PENDENTE na ficha do chamado (v0.0.687): faixa âmbar de
 * aviso no topo da ficha quando o chamado está aberto e NÃO capturado
 * (`captured_by` vazio), com botão "Capturar" direto no alerta para quem tem
 * a permissão. Some imediatamente após a captura (o TicketDetail refresca o
 * chamado e `captured_by` passa a existir). Chamados já capturados nunca o
 * exibem — quem só vê, vê o badge "Não capturado" do header sem ação.
 */
export function PendingCaptureAlert({
  pending,
  canCapture,
  loading,
  onCapture,
  className,
}: PendingCaptureAlertProps) {
  if (!pending) return null

  return (
    <div
      role="alert"
      className={cn(
        'flex flex-col gap-3 rounded-xl border border-amber-500/40 bg-amber-500/[0.08] px-4 py-3 sm:flex-row sm:items-center sm:justify-between',
        className,
      )}
    >
      <div className="flex min-w-0 items-start gap-2.5">
        <Hand
          className="mt-0.5 h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400"
          aria-hidden="true"
        />
        <p className="text-sm font-medium text-amber-800 dark:text-amber-300">{TEXT}</p>
      </div>
      {canCapture && onCapture && (
        <Button
          size="sm"
          className="h-11 shrink-0 bg-amber-600 text-white hover:bg-amber-700 sm:h-8"
          onClick={onCapture}
          disabled={loading}
          title="Capturar o chamado: finaliza o SLA Resposta e o coloca na sua fila de atendimento"
        >
          {loading ? (
            <Loader2 className="mr-1 h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <Hand className="mr-1 h-4 w-4" aria-hidden="true" />
          )}
          Capturar agora
        </Button>
      )}
    </div>
  )
}
