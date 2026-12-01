import { usePermissions } from '@/hooks/use-permissions'

/**
 * Permissões do Modo TV.
 *
 * O catálogo de permissões só é consultado quando o usuário não é admin
 * (o check de admin é local, sem requisição). Sem o item `tickets_capture`
 * do módulo `tickets`, o painel "Captura de Chamados" não aparece na rotação
 * e os dados de captura (captured_by/at/name + SLA Resposta) não são buscados.
 */
export function useTvPermissions() {
  const { canAccessItem } = usePermissions()

  const canViewCapture = !!canAccessItem('tickets', 'tickets_capture')

  return { canViewCapture }
}
