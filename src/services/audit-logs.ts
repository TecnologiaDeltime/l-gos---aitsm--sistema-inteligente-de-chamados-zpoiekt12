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
