/**
 * Serviço do Relatório de Chamados Zabbix.
 *
 * Apura chamados com source = 'Zabbix' num período, cruzando com a
 * zabbix_ingest_log (eventos recebidos → chamados gerados, dedupe, resolved).
 * Leitura direta das coleções pelo PocketBase — não há rota nova no backend.
 *
 * A zabbix_ingest_log tem rules null (somente superuser pela API de coleções);
 * a leitura é protegida com fallback silencioso: sem acesso, o relatório
 * segue só com os chamados (totais de eventos ficam zerados).
 */
import pb from '@/lib/pocketbase/client'

export interface ZabbixReportPeriod {
  start: Date
  end: Date
}

export interface ZabbixTicketRow {
  id: string
  number: string
  title: string
  status: string
  priority: string
  device: string
  createdAt: string
}

export interface CountItem {
  label: string
  count: number
}

export interface ZabbixReportData {
  period: ZabbixReportPeriod
  tickets: ZabbixTicketRow[]
  summary: {
    totalTickets: number
    totalEvents: number
    autoOpened: number
    dedupedEvents: number
    resolvedEvents: number
    errors: number
    /** % de eventos relevantes (criados + dedupe) que foram agrupados. */
    dedupeRatePct: number
    /** true quando o log de ingestão não pôde ser lido (rules null). */
    logUnavailable: boolean
  }
  byPriorityRows: CountItem[]
  byQueueRows: CountItem[]
  byCategoryRows: CountItem[]
  topHosts: CountItem[]
  topTriggers: CountItem[]
}

interface RawTicket {
  id: string
  number: string
  title: string
  status: string
  priority: string
  monitoring_device?: string
  monitoring_sensor_id?: string
  created: string
  expand?: {
    queue?: { name?: string }
    category?: { name?: string }
  }
}

interface RawLog {
  id: string
  result?: string
}

const pad = (n: number) => String(n).padStart(2, '0')
const dateOnly = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

/** Valores de `result` gravados pelo hook zabbix_webhook.js. */
const RESULT_TICKET_CREATED = 'ticket_created'
const RESULT_DEDUPE_PREFIX = 'deduplicated'
const RESULT_RESOLVED_PREFIX = 'resolved'

function queueOrCategoryName(value: unknown): string {
  if (value && typeof value === 'object' && 'name' in (value as object)) {
    return String((value as { name?: unknown }).name || '')
  }
  return ''
}

function ticketDevice(r: RawTicket): string {
  const device = String(r.monitoring_device || '').trim()
  if (device) return device
  // fallback: monitoring_sensor_id guarda o dedupeKey do Zabbix ("host|trigger")
  return String(r.monitoring_sensor_id || '')
    .split('|')[0]
    .trim()
}

function ticketTrigger(r: RawTicket): string {
  const parts = String(r.monitoring_sensor_id || '').split('|')
  return parts.slice(1).join('|').trim()
}

function countBy(rows: RawTicket[], pick: (r: RawTicket) => string, limit: number): CountItem[] {
  const map = new Map<string, number>()
  for (const r of rows) {
    const key = pick(r) || '—'
    map.set(key, (map.get(key) || 0) + 1)
  }
  return Array.from(map.entries())
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, limit)
}

export async function fetchZabbixReportData(
  period: ZabbixReportPeriod,
  companyId?: string,
): Promise<ZabbixReportData> {
  const sd = dateOnly(period.start)
  const ed = dateOnly(period.end)
  const parts = [
    "source = 'Zabbix'",
    `created >= '${sd} 00:00:00.000Z'`,
    `created <= '${ed} 23:59:59.999Z'`,
  ]
  if (companyId && companyId !== 'all') parts.push(`company = '${companyId}'`)

  const rawTickets = await pb.collection('tickets').getFullList<RawTicket>({
    filter: parts.join(' && '),
    expand: 'queue,category',
    sort: '-created',
  })

  // Log de ingestão: rules null — sem permissão de superuser a leitura falha;
  // cai em silêncio para não derrubar o relatório (eventos = 0).
  let logs: RawLog[] = []
  let logUnavailable = false
  try {
    logs = await pb.collection('zabbix_ingest_log').getFullList<RawLog>({
      filter: `created >= '${sd} 00:00:00.000Z' && created <= '${ed} 23:59:59.999Z'`,
    })
  } catch {
    logs = []
    logUnavailable = true
  }

  const createdFromEvents = logs.filter((l) => (l.result || '') === RESULT_TICKET_CREATED).length
  const dedupedEvents = logs.filter((l) => (l.result || '').startsWith(RESULT_DEDUPE_PREFIX)).length
  const resolvedEvents = logs.filter((l) =>
    (l.result || '').startsWith(RESULT_RESOLVED_PREFIX),
  ).length
  const known = [RESULT_TICKET_CREATED, RESULT_DEDUPE_PREFIX, RESULT_RESOLVED_PREFIX]
  const errors = logs.filter(
    (l) => !known.some((k) => (l.result || '').startsWith(k) || (l.result || '') === k),
  ).length
  const relevant = createdFromEvents + dedupedEvents
  const dedupeRatePct = relevant > 0 ? Math.round((dedupedEvents / relevant) * 1000) / 10 : 0

  const tickets: ZabbixTicketRow[] = rawTickets.map((r) => ({
    id: r.id,
    number: String(r.number || ''),
    title: String(r.title || ''),
    status: String(r.status || ''),
    priority: String(r.priority || '—'),
    device: ticketDevice(r),
    createdAt: r.created,
  }))

  return {
    period,
    tickets,
    summary: {
      totalTickets: tickets.length,
      totalEvents: logs.length,
      autoOpened: createdFromEvents,
      dedupedEvents,
      resolvedEvents,
      errors,
      dedupeRatePct,
      logUnavailable,
    },
    byPriorityRows: countBy(rawTickets, (r) => String(r.priority || ''), 10),
    byQueueRows: countBy(rawTickets, (r) => queueOrCategoryName(r.expand?.queue) || 'Sem fila', 10),
    byCategoryRows: countBy(
      rawTickets,
      (r) => queueOrCategoryName(r.expand?.category) || 'Sem categoria',
      10,
    ),
    topHosts: countBy(rawTickets, (r) => ticketDevice(r), 10),
    topTriggers: countBy(rawTickets, (r) => ticketTrigger(r), 10),
  }
}
