import pb from '@/lib/pocketbase/client'

// v0.0.690 — vínculo operador ↔ equipes (muitos-para-muitos).
// A coleção operator_team_links já existe no backend (migração 0672);
// users.team continua sendo a equipe PRINCIPAL (fallback) para não quebrar
// os hooks de auto-atribuição e leitores existentes.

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

export const createOperatorTeamLink = (data: Partial<OperatorTeamLink>) =>
  pb.collection(COLL).create<OperatorTeamLink>(data)

export const updateOperatorTeamLink = (id: string, data: Partial<OperatorTeamLink>) =>
  pb.collection(COLL).update<OperatorTeamLink>(id, data)

export const deleteOperatorTeamLink = (id: string) => pb.collection(COLL).delete(id)

/**
 * Sincroniza as equipes de um operador com a lista de NOMES desejada.
 * Resolve nomes → ids na coleção queues, desativa vínculos removidos e cria
 * os novos. Idempotente: nomes desconhecidos (sem fila correspondente) são
 * ignorados e o vínculo com users.team (equipe principal) continua intocado.
 */
export const syncOperatorTeams = async (operatorId: string, teamNames: string[]) => {
  const wanted = Array.from(new Set(teamNames.map((n) => n.trim()).filter(Boolean)))
  if (!operatorId) return

  const queues = await pb.collection('queues').getFullList<{ id: string; name: string }>({})
  const idByName = new Map(queues.map((q) => [q.name, q.id]))

  const existing = await pb.collection(COLL).getFullList<OperatorTeamLink>({
    filter: `operator = "${operatorId}"`,
  })

  const existingNames = new Set<string>()
  for (const link of existing) {
    const name = idByName.get(link.team)
    if (name) existingNames.add(name)
    // Remove (desativa) vínculos que saíram da lista desejada
    if (!name || !wanted.includes(name)) {
      await pb.collection(COLL).update(link.id, { active: false, is_primary: false })
    }
  }

  // Cria os vínculos que faltam
  let primarySet = false
  for (const name of wanted) {
    const teamId = idByName.get(name)
    if (!teamId) continue
    if (existingNames.has(name)) {
      // Reativa vínculo desativado anteriormente, se houver
      const dormant = existing.find((l) => l.team === teamId)
      if (dormant && dormant.active === false) {
        await pb.collection(COLL).update(dormant.id, { active: true })
      }
      continue
    }
    await pb.collection(COLL).create({
      operator: operatorId,
      team: teamId,
      active: true,
      is_primary: !primarySet,
    })
    primarySet = true
  }
}
