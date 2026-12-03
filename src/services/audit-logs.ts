import pb from '@/lib/pocketbase/client'

// ============================================================================
// Log de Auditoria — leitura e configuração (coleções audit_logs/audit_settings)
// Regras ao vivo: list/view exigem role admin ou auditor; audit_settings
// (list/view/update) exige role admin — o gate da aba é settings_audit_log.
// ============================================================================

export type AuditOrigin = 'operador' | 'automacao' | 'agente' | 'sistema'

export interface AuditLogRecord {
  id: string
  user?: string
  action: string
  entity_type: string
  entity_id?: string
  description?: string
  old_values?: string | Record<string, unknown> | null
  new_values?: string | Record<string, unknown> | null
  ip_address?: string
  user_agent?: string
  created: string
  updated: string
  origin?: AuditOrigin | ''
  action_type?: string
  entity_collection?: string
  entity_label?: string
  actor_name?: string
  actor_role?: string
}

export interface AuditTrackedCollection {
  collection: string
  enabled: boolean
}

export interface AuditSettings {
  id: string
  key: string
  enabled: boolean
  log_operador: boolean
  log_automacao: boolean
  log_agente: boolean
  log_sistema: boolean
  tracked_collections: AuditTrackedCollection[] | null
  retention_days: number
  created?: string
  updated?: string
}

export interface GetAuditLogsFilters {
  startDate?: string
  endDate?: string
  actionType?: string // criacao | atualizacao | exclusao | '' = todos
  origin?: AuditOrigin | ''
  author?: string // busca livre por autor
  search?: string // busca livre em descrição/entidade/rótulo
  page?: number
  perPage?: number
}

function parseJsonField(value: AuditLogRecord['old_values']): Record<string, unknown> | null {
  if (!value) return null
  if (typeof value === 'object') return value as Record<string, unknown>
  try {
    const parsed = JSON.parse(value)
    return parsed && typeof parsed === 'object' ? parsed : null
  } catch {
    return null
  }
}

export function parseAuditValues(rec: AuditLogRecord): {
  oldValues: Record<string, unknown> | null
  newValues: Record<string, unknown> | null
} {
  return {
    oldValues: parseJsonField(rec.old_values),
    newValues: parseJsonField(rec.new_values),
  }
}

export function buildAuditLogFilter(filters: GetAuditLogsFilters): string {
  const parts: string[] = []
  if (filters.startDate) parts.push(`created >= "${filters.startDate} 00:00:00.000Z"`)
  if (filters.endDate) parts.push(`created <= "${filters.endDate} 23:59:59.999Z"`)
  if (filters.actionType) parts.push(`action_type = "${filters.actionType}"`)
  if (filters.origin) parts.push(`origin = "${filters.origin}"`)
  if (filters.author) {
    const esc = filters.author.replace(/"/g, '\\"')
    parts.push(`(actor_name ~ "${esc}" || actor_role ~ "${esc}")`)
  }
  if (filters.search) {
    const esc = filters.search.replace(/"/g, '\\"')
    parts.push(
      `(description ~ "${esc}" || entity_label ~ "${esc}" || entity_collection ~ "${esc}" || entity_id = "${esc}")`,
    )
  }
  return parts.join(' && ')
}

export async function getAuditLogs(
  filters: GetAuditLogsFilters = {},
): Promise<{ items: AuditLogRecord[]; totalItems: number; totalPages: number }> {
  const res = await pb
    .collection('audit_logs')
    .getList<AuditLogRecord>(filters.page ?? 1, filters.perPage ?? 50, {
      filter: buildAuditLogFilter(filters),
      sort: '-created',
    })
  return { items: res.items, totalItems: res.totalItems, totalPages: res.totalPages }
}

/** Distinct de autores para o filtro — client-side sobre até 500 registros recentes. */
export async function getAuditLogAuthors(): Promise<string[]> {
  const res = await pb.collection('audit_logs').getList<AuditLogRecord>(1, 500, {
    sort: '-created',
    fields: 'actor_name',
  })
  const set = new Set<string>()
  for (const it of res.items) {
    if (it.actor_name) set.add(it.actor_name)
  }
  return Array.from(set).sort((a, b) => a.localeCompare(b, 'pt-BR'))
}

export async function getAuditSettings(): Promise<AuditSettings | null> {
  const res = await pb.collection('audit_settings').getList<AuditSettings>(1, 1, {
    filter: 'key = "global"',
  })
  return res.items[0] ?? null
}

export async function saveAuditSettings(
  settings: Partial<Omit<AuditSettings, 'id' | 'key' | 'created' | 'updated'>>,
): Promise<AuditSettings> {
  const current = await getAuditSettings()
  if (!current) throw new Error('Configuração de auditoria não encontrada')
  return pb.collection('audit_settings').update<AuditSettings>(current.id, settings)
}

// ============================================================================
// Painel de Agentes — agregação de audit_logs por autor com origin agente
// ou automacao. Os agentes são DERIVADOS dos registros (não há coleção de
// agentes): cada actor_name distinto vira um "agente", "Automação" agrupa as
// automações quando o autor é genérico.
// ============================================================================

export const AGENT_ORIGINS: AuditOrigin[] = ['agente', 'automacao']

/** Janela (horas) na qual uma edição humana corrige a ação do agente. */
export const ACCURACY_WINDOW_HOURS = 48

export interface AgentStats {
  /** Nome do autor nos logs (identidade do agente). */
  name: string
  /** Origin predominante: 'agente' | 'automacao' */
  origin: 'agente' | 'automacao'
  /** Total de ações do agente no período. */
  totalActions: number
  /** Participação no total de ações de agentes no período (0–100). */
  performancePct: number
  /** % de ações não corrigidas por humano em até 48h (0–100). */
  accuracyPct: number
  /** Data/hora da última ação (ISO). */
  lastActionAt: string | null
  /** "Ligado" se a última ação ocorreu dentro da janela de atividade. */
  online: boolean
  /** Ações por tipo no período (para o tooltip). */
  byActionType: Record<string, number>
}

export interface AgentsDashboardData {
  agents: AgentStats[]
  totalActions: number
  onlineCount: number
  /** Ações humanas (origin operador) usadas no cálculo de acurácia. */
  humanActions: AuditLogRecord[]
}

export interface AgentTimelineEntry {
  id: string
  created: string
  action: string
  actionType: string
  entityLabel: string
  entityCollection: string
  entityId: string
  description: string
}

const MAX_FETCH = 5000

/**
 * Busca todas as ações de agentes/automações no período (até MAX_FETCH,
 * mais novas primeiro) e todas as ações humanas do mesmo período estendido
 * (+ACCURACY_WINDOW_HOURS) para o cálculo de acurácia.
 */
export async function fetchAgentDashboardData(
  startIso: string,
  endIso: string,
  onlineWindowHours = 24,
): Promise<AgentsDashboardData> {
  const esc = (s: string) => s.replace(/"/g, '\\"')
  const agentFilter =
    `created >= "${esc(startIso)}" && created <= "${esc(endIso)}" && ` +
    `(origin = "agente" || origin = "automacao")`
  const accuracyHorizon = new Date(
    new Date(endIso).getTime() + ACCURACY_WINDOW_HOURS * 3600_000,
  ).toISOString()
  const humanFilter = `created >= "${esc(startIso)}" && created <= "${esc(accuracyHorizon)}" && origin = "operador"`

  const [agentLogs, humanLogs] = await Promise.all([
    pb.collection('audit_logs').getFullList<AuditLogRecord>({
      filter: agentFilter,
      sort: '-created',
      fields:
        'id,created,action,action_type,entity_type,entity_id,entity_collection,entity_label,actor_name,origin,description',
    }),
    pb.collection('audit_logs').getFullList<AuditLogRecord>({
      filter: humanFilter,
      sort: '-created',
      fields: 'id,created,entity_collection,entity_id,origin',
    }),
  ])

  return buildAgentsDashboard(agentLogs, humanLogs, onlineWindowHours)
}

/** Página do agente: linha do tempo paginada das ações de UM agente. */
export async function fetchAgentTimeline(
  agentName: string,
  startIso: string,
  endIso: string,
  page = 1,
  perPage = 30,
): Promise<{ items: AgentTimelineEntry[]; totalItems: number }> {
  const esc = (s: string) => s.replace(/"/g, '\\"')
  const filter =
    `created >= "${esc(startIso)}" && created <= "${esc(endIso)}" && ` +
    `(origin = "agente" || origin = "automacao") && actor_name = "${esc(agentName)}"`
  const res = await pb.collection('audit_logs').getList<AuditLogRecord>(page, perPage, {
    filter,
    sort: '-created',
  })
  return {
    items: res.items.map((r) => ({
      id: r.id,
      created: r.created,
      action: r.action,
      actionType: r.action_type || '',
      entityLabel: r.entity_label || '',
      entityCollection: r.entity_collection || r.entity_type || '',
      entityId: r.entity_id || '',
      description: r.description || '',
    })),
    totalItems: res.totalItems,
  }
}

/** Pureza testável: monta as estatísticas a partir de listas já carregadas. */
export function buildAgentsDashboard(
  agentLogs: AuditLogRecord[],
  humanLogs: AuditLogRecord[],
  onlineWindowHours = 24,
  nowMs = Date.now(),
): AgentsDashboardData {
  const now = nowMs
  const onlineCutoff = now - onlineWindowHours * 3600_000
  const total = agentLogs.length

  const byName = new Map<string, AuditLogRecord[]>()
  for (const log of agentLogs) {
    const name = (log.actor_name || '').trim() || 'Agente sem nome'
    const list = byName.get(name)
    if (list) list.push(log)
    else byName.set(name, [log])
  }

  // Índice humano: chave entidade -> lista de timestamps de edições humanas.
  const humanByEntity = new Map<string, number[]>()
  for (const h of humanLogs) {
    const key = `${h.entity_collection || h.entity_type || ''}::${h.entity_id || ''}`
    const ts = new Date(h.created).getTime()
    if (!Number.isFinite(ts)) continue
    const list = humanByEntity.get(key)
    if (list) list.push(ts)
    else humanByEntity.set(key, [ts])
  }

  const agents: AgentStats[] = []
  for (const [name, logs] of byName) {
    const sorted = [...logs].sort(
      (a, b) => new Date(b.created).getTime() - new Date(a.created).getTime(),
    )
    const lastActionAt = sorted[0]?.created ?? null
    const lastMs = lastActionAt ? new Date(lastActionAt).getTime() : NaN
    const originCounts: Record<string, number> = {}
    const byActionType: Record<string, number> = {}
    for (const l of logs) {
      const o = l.origin || 'agente'
      originCounts[o] = (originCounts[o] || 0) + 1
      const at = l.action_type || l.action || 'outros'
      byActionType[at] = (byActionType[at] || 0) + 1
    }
    const dominantOrigin = Object.entries(originCounts).sort((a, b) => b[1] - a[1])[0]?.[0]

    let hits = 0
    let judged = 0
    for (const l of logs) {
      if (!l.entity_id) continue // sem registro vinculado, não é julgável
      judged++
      const key = `${l.entity_collection || l.entity_type || ''}::${l.entity_id}`
      const createdMs = new Date(l.created).getTime()
      const corrections = humanByEntity.get(key) || []
      const corrected = corrections.some(
        (ts) =>
          ts >= createdMs &&
          ts <= createdMs + ACCURACY_WINDOW_HOURS * 3600_000 &&
          // a edição humana precisa ser POSTERIOR à ação do agente (não é a
          // mesma gravação regravada) — tolerância de 2s para diferenças de clock
          ts >= createdMs - 2000,
      )
      if (!corrected) hits++
    }
    const accuracyPct = judged > 0 ? (hits / judged) * 100 : 100

    agents.push({
      name,
      origin: (dominantOrigin === 'automacao' ? 'automacao' : 'agente') as AgentStats['origin'],
      totalActions: logs.length,
      performancePct: total > 0 ? (logs.length / total) * 100 : 0,
      accuracyPct: Math.round(accuracyPct * 10) / 10,
      lastActionAt,
      online: Number.isFinite(lastMs) && lastMs >= onlineCutoff,
      byActionType,
    })
  }

  agents.sort((a, b) => b.totalActions - a.totalActions)
  return {
    agents,
    totalActions: total,
    onlineCount: agents.filter((a) => a.online).length,
    humanActions: humanLogs,
  }
}

/** Rótulo relativo em pt-BR ("há 5 min", "há 2 h", "ontem", data absoluta). */
export function formatRelativeTime(iso: string, nowMs = Date.now()): string {
  const then = new Date(iso).getTime()
  if (!Number.isFinite(then)) return '—'
  const diffMs = nowMs - then
  const min = Math.floor(diffMs / 60_000)
  if (min < 1) return 'agora mesmo'
  if (min < 60) return `há ${min} min`
  const hours = Math.floor(min / 60)
  if (hours < 24) return `há ${hours} h`
  const days = Math.floor(hours / 24)
  if (days === 1) return 'ontem'
  if (days < 30) return `há ${days} dias`
  return new Date(iso).toLocaleDateString('pt-BR')
}
