import pb from '@/lib/pocketbase/client'

// Serviço dos relatórios de integridade de horas:
// - Total de Horas Excluídas: horas vinculadas a chamados EXCLUÍDOS (a ficha e os
//   filhos são apagados de verdade pelo A0_ticket_delete; o valor preservado vem
//   do Log de Auditoria — old_values do chamado — e do backup em
//   production_reset_backups, lote "ticket_delete_<id>").
// - Total de Horas Alteradas (retrabalho): horas lançadas que foram editadas
//   depois do lançamento — registrado no Log de Auditoria ("Edição de horas ...")
//   com old_values/new_values.

export interface DeletedHoursRow {
  date: string
  ticketId: string
  ticketLabel: string
  deletedBy: string
  actorRole: string
  workedSeconds: number
  workHours: number
  logSeconds: number
}

export interface DeletedHoursGroup {
  key: string
  seconds: number
  tickets: number
}

export interface DeletedHoursReport {
  rows: DeletedHoursRow[]
  totalWorkedSeconds: number
  totalLogSeconds: number
  ticketCount: number
  byMonth: DeletedHoursGroup[]
  byDeleter: DeletedHoursGroup[]
  backupsAccessible: boolean
}

export interface ChangedHoursRow {
  date: string
  action: string
  ticketId: string
  ticketLabel: string
  editedBy: string
  oldSeconds: number
  newSeconds: number
  deltaSeconds: number
  description: string
}

export interface ChangedHoursReport {
  rows: ChangedHoursRow[]
  editCount: number
  totalOldSeconds: number
  totalNewSeconds: number
  totalDeltaSeconds: number
  byMonth: DeletedHoursGroup[]
  byEditor: DeletedHoursGroup[]
}

// ---------- helpers ----------

export function formatHours(seconds: number): string {
  const h = (seconds || 0) / 3600
  return h.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + 'h'
}

function extractSeconds(obj: Record<string, unknown> | null | undefined): number {
  if (!obj) return 0
  const candidates = [
    'operator_worked_seconds',
    'worked_seconds',
    'time_spent_seconds',
    'duration_seconds',
    'spent_seconds',
  ]
  for (const key of candidates) {
    const v = Number(obj[key])
    if (Number.isFinite(v) && v > 0) return v
  }
  const minutes = Number(obj['time_spent_minutes'] ?? obj['minutes'])
  if (Number.isFinite(minutes) && minutes > 0) return minutes * 60
  const hours = Number(obj['work_hours'] ?? obj['hours'])
  if (Number.isFinite(hours) && hours > 0) return Math.round(hours * 3600)
  return 0
}

function parseJson(raw: unknown): Record<string, unknown> | null {
  if (!raw || typeof raw !== 'string') return null
  try {
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' ? parsed : null
  } catch (_) {
    return null
  }
}

function buildDateFilter(start?: string, end?: string): string[] {
  const parts: string[] = []
  if (start) parts.push(`created >= "${start} 00:00:00.000Z"`)
  if (end) parts.push(`created <= "${end} 23:59:59.999Z"`)
  return parts
}

function monthKey(iso: string): string {
  return (iso || '').slice(0, 7)
}

function groupBy(rows: Array<{ key: string; seconds: number }>): DeletedHoursGroup[] {
  const map = new Map<string, DeletedHoursGroup>()
  for (const row of rows) {
    const current = map.get(row.key) || { key: row.key, seconds: 0, tickets: 0 }
    current.seconds += row.seconds
    current.tickets += 1
    map.set(row.key, current)
  }
  return Array.from(map.values()).sort((a, b) => b.seconds - a.seconds)
}

// ---------- Total de Horas Excluídas ----------

export async function getDeletedHoursReport(
  start?: string,
  end?: string,
): Promise<DeletedHoursReport> {
  const filter = [
    'action_type = "delete" && entity_collection = "tickets"',
    ...buildDateFilter(start, end),
  ].join(' && ')

  const audits = await pb.collection('audit_logs').getFullList<{
    id: string
    created: string
    actor_name: string
    actor_role: string
    entity_id: string
    entity_label: string
    old_values: string
  }>({ filter, sort: '-created' })

  // Horas de LOG (acompanhamento) preservadas no backup da exclusão em cascata.
  let logSecondsByTicket = new Map<string, number>()
  let backupsAccessible = false
  try {
    const backups = await pb.collection('production_reset_backups').getFullList<{
      id: string
      batch_id: string
      payload: string
    }>({
      filter:
        'batch_id ~ "ticket_delete_" && collection = "ticket_interactions"' +
        (start ? ` && created >= "${start} 00:00:00.000Z"` : '') +
        (end ? ` && created <= "${end} 23:59:59.999Z"` : ''),
      sort: '-created',
    })
    const acc = new Map<string, number>()
    for (const chunk of backups) {
      const rows = parseJson(chunk.payload)
      if (!rows || !Array.isArray(rows)) continue
      for (const row of rows as Array<Record<string, unknown>>) {
        const ticket = String(row['ticket'] || '')
        if (!ticket) continue
        acc.set(ticket, (acc.get(ticket) || 0) + extractSeconds(row))
      }
    }
    logSecondsByTicket = acc
    backupsAccessible = true
  } catch (_) {
    // Sem acesso ao backup: o relatório segue só com as horas do chamado (auditoria).
  }

  const rows: DeletedHoursRow[] = []
  for (const a of audits) {
    const old = parseJson(a.old_values)
    const ticketId = a.entity_id || String(old?.['id'] || '')
    const workedSeconds = extractSeconds(old)
    rows.push({
      date: a.created,
      ticketId,
      ticketLabel: a.entity_label || ticketId,
      deletedBy: a.actor_name || '—',
      actorRole: a.actor_role || '',
      workedSeconds,
      workHours: Number(old?.['work_hours'] ?? 0) || 0,
      logSeconds: logSecondsByTicket.get(ticketId) || 0,
    })
  }

  const byMonth = groupBy(
    rows.map((r) => ({ key: monthKey(r.date), seconds: r.workedSeconds + r.logSeconds })),
  )
  const byDeleter = groupBy(
    rows.map((r) => ({ key: r.deletedBy, seconds: r.workedSeconds + r.logSeconds })),
  )

  return {
    rows,
    totalWorkedSeconds: rows.reduce((s, r) => s + r.workedSeconds, 0),
    totalLogSeconds: rows.reduce((s, r) => s + r.logSeconds, 0),
    ticketCount: rows.length,
    byMonth,
    byDeleter,
    backupsAccessible,
  }
}

// ---------- Total de Horas Alteradas (retrabalho) ----------

export async function getChangedHoursReport(
  start?: string,
  end?: string,
): Promise<ChangedHoursReport> {
  const filter = [
    'action ~ "hora"',
    'action_type != "delete"',
    ...buildDateFilter(start, end),
  ].join(' && ')

  const audits = await pb.collection('audit_logs').getFullList<{
    id: string
    created: string
    action: string
    actor_name: string
    entity_id: string
    entity_label: string
    description: string
    old_values: string
    new_values: string
  }>({ filter, sort: '-created' })

  const rows: ChangedHoursRow[] = []
  for (const a of audits) {
    const old = parseJson(a.old_values)
    const nw = parseJson(a.new_values)
    const oldSeconds = extractSeconds(old)
    const newSeconds = extractSeconds(nw)
    if (oldSeconds === 0 && newSeconds === 0) continue
    rows.push({
      date: a.created,
      action: a.action || '',
      ticketId: a.entity_id || '',
      ticketLabel: a.entity_label || a.entity_id || '—',
      editedBy: a.actor_name || '—',
      oldSeconds,
      newSeconds,
      deltaSeconds: newSeconds - oldSeconds,
      description: a.description || '',
    })
  }

  const byMonth = groupBy(
    rows.map((r) => ({ key: monthKey(r.date), seconds: Math.abs(r.deltaSeconds) })),
  )
  const byEditor = groupBy(
    rows.map((r) => ({ key: r.editedBy, seconds: Math.abs(r.deltaSeconds) })),
  )

  return {
    rows,
    editCount: rows.length,
    totalOldSeconds: rows.reduce((s, r) => s + r.oldSeconds, 0),
    totalNewSeconds: rows.reduce((s, r) => s + r.newSeconds, 0),
    totalDeltaSeconds: rows.reduce((s, r) => s + r.deltaSeconds, 0),
    byMonth,
    byEditor,
  }
}

// ---------- Exportação CSV (abre no Excel, padrão pt-BR) ----------

export function downloadCsv(
  filename: string,
  headers: string[],
  rows: Array<Array<string | number>>,
): void {
  const escape = (v: string | number) => {
    const s = String(v ?? '')
    return /[";\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s
  }
  const csv = '\uFEFF' + [headers, ...rows].map((r) => r.map(escape).join(';')).join('\r\n')
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
}
