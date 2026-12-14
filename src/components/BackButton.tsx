import { ArrowLeft } from 'lucide-react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'

/**
 * Botão de voltar global, exibido no cabeçalho do Layout em todas as páginas
 * internas do sistema. A fila principal (/tickets), o destino pós-login, não o
 * exibe — é o "começo" do app para quem já está logado.
 */
export const ROOT_ROUTES = new Set<string>(['/', '/tickets'])

export function BackButton() {
  const location = useLocation()
  const navigate = useNavigate()

  if (ROOT_ROUTES.has(location.pathname)) return null

  const handleBack = () => {
    // O react-router mantém history.state.idx: > 0 significa que existe uma
    // entrada anterior do próprio app no histórico (navegação interna).
    const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0
    if (idx > 0) {
      navigate(-1)
    } else {
      // Usuário caiu direto na URL (sem histórico interno): volta para a fila principal.
      navigate('/tickets')
    }
  }

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          onClick={handleBack}
          className="shrink-0 text-muted-foreground transition-colors duration-200 hover:text-foreground hover:bg-secondary"
          aria-label="Voltar"
        >
          <ArrowLeft className="h-5 w-5" />
        </Button>
      </TooltipTrigger>
      <TooltipContent side="bottom">
        <p className="text-xs">Voltar</p>
      </TooltipContent>
    </Tooltip>
  )
}
