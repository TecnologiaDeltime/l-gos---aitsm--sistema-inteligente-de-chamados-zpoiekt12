/**
 * Serviço do Relatório de Chamados Zabbix.
 *
 * Apura chamados com source = 'Zabbix' num período, cruzando com a
 * zabbix_ingest_log (taxa de eventos recebidos → chamados gerados, dedupe).
 * Leitura direta das coleções pelo PocketBase — não há rota nova no backend,
 * então as regras de acesso já existentes das coleções valem.
 */
import pb from '@/lib/pocketbase/client'

export interface ZabbixIngestLogRecord {
  id: string
  created: string
  event_id: string
  host: string
  host_ip: string
  trigger_name: string
  severity: number
  event_value: string
  result: string
  detail: string
  ticket_id: string
  ticket_number: string
}

export interface ZabbixTicketRow {
  id: string
  number: string
  title: string
  status: string
  priority: string
  company: string
  queue: string
  category: string
  monitoring_device: string
  monitoring_sensor_id: string
  created: string
}

export interface ZabbixReportData {
  tickets: ZabbixTicketRow[]
  logs: ZabbixIngestLogRecord[]
  totals: {
    tickets: number
    events: number
    ticketsCreatedFromEvents: number
    dedupedEvents: number
    resolvedEvents: number
    errors: number
    dedupeRatePct: number
  }
}

const PAGE = 500

async function fetchAll<T>(
  collection: string,
  filter: string,
  sort: string,
  expand?: string,
): Promise<T[]> {
  const out: T[] = []
  let page = 1
  // Paginação defensiva: getFullList em bases grandes já mostrou abortos no
  // JSVM; no cliente o limite é memória, então paginamos de 500 em 500.
  for (;;) {
    const res = await pb.collection(collection).getList<T>(page, PAGE, {
      filter,
      sort,
      ...(expand ? { expand } : {}),
    })
    out.push(...res.items)
    if (res.items.length < PAGE || out.length >= 5000) break
    page++
  }
  return out
}

export async function fetchZabbixReport(
  startDate: string,
  endDate: string,
  companyId?: string,
): Promise<ZabbixReportData> {
  const sd = startDate || '1970-01-01'
  const ed = endDate || '2999-12-31'
  const ticketParts = [
    "source = 'Zabbix'",
    `created >= '${sd} 00:00:00.000Z'`,
    `created <= '${ed} 23:59:59.999Z'`,
  ]
  if (companyId && companyId !== 'all') ticketParts.push(`company = '${companyId}'`)

  const tickets = await fetchAll<ZabbixTicketRow>(
    'tickets',
    ticketParts.join(' && '),
    '-created',
    'company,queue,category',
  )

  // Log de ingestão: período um pouco mais largo que o dos chamados, pois
  // eventos dedupeados pertencem a chamados criados dentro do período.
  const logParts = [`created >= '${sd} 00:00:00.000Z'`, `created <= '${ed} 23:59:59.999Z'`]
  const logs = await fetchAll<ZabbixIngestLogRecord>(
    'zabbix_ingest_log',
    logParts.join(' && '),
    '-created',
  )

  const createdFromEvents = logs.filter((l) => (l.result || '') === 'chamado_criado').length
  const dedupedEvents = logs.filter((l) => (l.result || '') === 'dedupe').length
  const resolvedEvents = logs.filter((l) => (l.result || '') === 'resolved').length
  const errors = logs.filter((l) => (l.result || '') === 'erro').length
  const events = logs.length
  const relevant = createdFromEvents + dedupedEvents
  const dedupeRatePct = relevant > 0 ? Math.round((dedupedEvents / relevant) * 1000) / 10 : 0

  return {
    tickets,
    logs,
    totals: {
      tickets: tickets.length,
      events,
      ticketsCreatedFromEvents,
      dedupedEvents,
      resolvedEvents,
      errors,
      dedupeRatePct,
    },
  }
}

export interface CountItem {
  label: string
  count: number
}

export function countBy(
  rows: Array<Record<string, unknown>>,
  pickers: Array<(r: Record<string, unknown>) => string>,
  limit?: number,
): CountItem[] {
  const map = new Map<string, number>()
  for (const r of rows) {
    for (const pick of pickers) {
      const key = pick(r) || '—'
      map.set(key, (map.get(key) || 0) + 1)
    }
  }
  const list = Array.from(map.entries())
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count)
  return limit ? list.slice(0, limit) : list
}

export function countByHost(rows: ZabbixTicketRow[], limit = 10): CountItem[] {
  // Host mais afetado: monitoring_device, com fallback ao sensor_id (host+trigger)
  return countBy(
    rows as unknown as Array<Record<string, unknown>>,
    [
      (r) => String(r.monitoring_device || '').trim(),
      (r) =>
        String(r.monitoring_sensor_id || '')
          .split('|')[0]
          .trim(),
    ],
    limit,
  )
}

export function countByTrigger(rows: ZabbixTicketRow[], limit = 10): CountItem[] {
  return countBy(
    rows as unknown as Array<Record<string, unknown>>,
    [
      (r) =>
        String(r.monitoring_sensor_id || '')
          .split('|')
          .slice(1)
          .join('|')
          .trim(),
    ],
    limit,
  )
}

export function countByQueueOrCategory(rows: ZabbixTicketRow[], limit = 10): CountItem[] {
  return countBy(
    rows as unknown as Array<Record<string, unknown>>,
    [
      (r) => {
        const q = r.queue as unknown as { name?: string } | string | undefined
        const c = r.category as unknown as { name?: string } | string | undefined
        const qName = typeof q === 'object' && q ? q.name : q
        const cName = typeof c === 'object' && c ? c.name : c
        const label = [qName, cName].filter(Boolean).join(' › ')
        return label || 'Sem fila/categoria'
      },
    ],
    limit,
  )
}
