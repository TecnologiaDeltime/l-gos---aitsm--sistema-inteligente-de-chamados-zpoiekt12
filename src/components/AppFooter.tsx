import { cn } from '@/lib/utils'
import { APP_VERSION } from '@/lib/app-version'

export const APP_FOOTER_TEXT = 'Desenvolvido por Luiz Barros de Souza Jr.'

/**
 * Rodapé institucional discreto exibido em TODAS as telas do sistema
 * (autenticadas e públicas). Deve ser o último elemento de um container
 * `min-h-dvh flex flex-col` — assim, com pouco conteúdo, ele gruda no fim
 * da viewport; com muito conteúdo, aparece após o conteúdo, sem criar
 * barra de rolagem dupla.
 */
export function AppFooter({ className }: { className?: string }) {
  return (
    <footer
      className={cn(
        'w-full py-2.5 px-4 text-center text-[11px] leading-4 text-muted-foreground/80 select-none',
        'motion-safe:animate-in motion-safe:fade-in',
        className,
      )}
    >
      {APP_FOOTER_TEXT} · v{APP_VERSION}
    </footer>
  )
}

export default AppFooter
