import { Check, CheckCheck } from 'lucide-react'
import { cn } from '@/lib/utils'

/**
 * Ticks de estado da mensagem (confirmação de leitura):
 * - um check: enviada (ainda não lida);
 * - dois checks: lida (timestamp de leitura do destinatário >= mensagem).
 * Cores do tema: muted-foreground não lida, emerald lida — legíveis nos dois
 * temas (shim dark de main.css cuida do slate/gray; aqui usamos tokens direto).
 */
export function ChatReadTicks({ read, className }: { read: boolean; className?: string }) {
  const Icon = read ? CheckCheck : Check
  return (
    <Icon
      aria-hidden
      className={cn('size-3.5', read ? 'text-emerald-500' : 'opacity-60', className)}
    />
  )
}

/** Texto acessível do estado, para o título/aria do indicador. */
export function chatReadTicksLabel(read: boolean): string {
  return read ? 'Lida' : 'Enviada'
}
