import pb from '@/lib/pocketbase/client'

// v0.0.692 — vínculo operador ↔ equipes (muitos-para-muitos).
// A coleção operator_team_links existe no backend (migração 0672) e é
// SOMENTE LEITURA pela API (createRule/updateRule/deleteRule = null): a escrita
// acontece pela rota dedicada POST /backend/v1/operators/{id}/teams
// (hook operator_team_links.js), que valida a permissão admin_operator_teams,
// faz o upsert (is_primary na primeira) e sincroniza users.team com a equipe
// principal. users.team continua sendo a equipe principal (fallback) para não
// quebrar os hooks de auto-atribuição e leitores existentes.

export interface OperatorTeamLink {
  id: string
  operator: string
  team: string
  is_primary?: boolean
  active?: boolean
  created?: string
  updated?: string
  expand?: {
    team?: { id: string; name: string; level?: string }
    operator?: { id: string; name: string }
  }
}

const COLL = 'operator_team_links'

export const getOperatorTeamLinks = (filter?: string) =>
  pb
    .collection(COLL)
    .getFullList<OperatorTeamLink>({ filter, sort: '-created', expand: 'operator,team' })

export const getOperatorTeamLinksByOperator = (operatorId: string) =>
  pb.collection(COLL).getFullList<OperatorTeamLink>({
    filter: `operator = "${operatorId}"`,
    expand: 'team',
  })

export interface OperatorTeamsSyncResult {
  success: boolean
  operator: string
  primary_team: string
  links: Array<{
    id: string
    team: string
    team_name: string
    is_primary: boolean
    active: boolean
  }>
}

/**
 * Sincroniza as equipes de um operador com a lista de NOMES desejada, via rota
 * dedicada do backend. Nomes desconhecidos (sem fila correspondente) são
 * ignorados no servidor; se nenhum nome casar com uma fila existente, a chamada
 * nem acontece (o users.team/equipe principal continua intocado, como antes).
 */
export const syncOperatorTeams = async (
  operatorId: string,
  teamNames: string[],
): Promise<OperatorTeamsSyncResult | null> => {
  if (!operatorId) return null

  const wanted = Array.from(new Set(teamNames.map((n) => n.trim()).filter(Boolean)))
  if (wanted.length === 0) return null

  // Filtra para nomes que correspondem a filas existentes: evita um 400 do
  // backend quando o gestor digitou uma equipe "custom" fora do catálogo.
  const queues = await pb.collection('queues').getFullList<{ id: string; name: string }>({})
  const nameSet = new Set(queues.map((q) => q.name))
  const valid = wanted.filter((n) => nameSet.has(n))
  if (valid.length === 0) return null

  return await pb.send<OperatorTeamsSyncResult>(
    `/backend/v1/operators/${encodeURIComponent(operatorId)}/teams`,
    {
      method: 'POST',
      body: { teams: valid },
    },
  )
}
