/**
 * Serviço do Relatório de Mudanças: carrega catálogo padrão (change_templates),
 * catálogo normal (change_normal_templates) e RDMs (changes) do período.
 */
import pb from '@/lib/pocketbase/client'
import type { ChangeTemplateRecord } from '@/services/change-templates'
import type { ChangeNormalTemplateRecord } from '@/services/change-normal-templates'

export interface ChangeRecordLite {
  id: string
  change_number?: string
  title: string
  status?: string
  priority?: string
  risk_level?: string
  requested_by_name?: string
  planned_start?: string
  planned_end?: string
  created: string
}

export interface ChangesReportData {
  period: { start: string; end: string }
  standard: ChangeTemplateRecord[]
  normal: ChangeNormalTemplateRecord[]
  changeRequests: ChangeRecordLite[]
}

export interface ChangesReportSummary {
  totalStandard: number
  totalNormal: number
  activeStandard: number
  activeNormal: number
  withSla: number
  totalRequests: number
  requestsByStatus: { label: string; count: number }[]
}

const changeNameCache = new Map<string, string>()

export async function getChangeTypeName(id?: string): Promise<string> {
  if (!id) return ''
  if (changeNameCache.has(id)) return changeNameCache.get(id)!
  try {
    const rec = await pb.collection('change_types').getOne(id)
    changeNameCache.set(id, rec.name || '')
    return rec.name || ''
  } catch {
    return ''
  }
}

/** Carrega os catálogos e as RDMs criadas no período. */
export async function loadChangesReportData(
  start: string,
  end: string,
): Promise<ChangesReportData> {
  const endExclusive = new Date(end + 'T23:59:59')

  const [standard, normal, requests] = await Promise.all([
    pb.collection('change_templates').getFullList<ChangeTemplateRecord>({ sort: 'name' }),
    pb
      .collection('change_normal_templates')
      .getFullList<ChangeNormalTemplateRecord>({ sort: 'name' }),
    pb
      .collection('changes')
      .getFullList({
        filter: `created >= "${start} 00:00:00" && created <= "${endExclusive.toISOString().slice(0, 19).replace('T', ' ')}"`,
        sort: '-created',
      })
      .catch(() => [] as any[]),
  ])

  return {
    period: { start, end },
    standard,
    normal,
    changeRequests: requests.map((r: any) => ({
      id: r.id,
      change_number: r.change_number,
      title: r.title || '',
      status: r.status,
      priority: r.priority,
      risk_level: r.risk_level,
      requested_by_name: r.requested_by_name,
      planned_start: r.planned_start,
      planned_end: r.planned_end,
      created: r.created,
    })),
  }
}

export function buildChangesReportSummary(data: ChangesReportData): ChangesReportSummary {
  const withSla =
    data.standard.filter((t) => Number(t.sla_minutes) > 0).length +
    data.normal.filter((t) => Number(t.sla_minutes) > 0).length

  const statusCount = new Map<string, number>()
  for (const r of data.changeRequests) {
    const key = r.status || 'Sem status'
    statusCount.set(key, (statusCount.get(key) || 0) + 1)
  }

  return {
    totalStandard: data.standard.length,
    totalNormal: data.normal.length,
    activeStandard: data.standard.filter((t) => t.active).length,
    activeNormal: data.normal.filter((t) => t.active).length,
    withSla,
    totalRequests: data.changeRequests.length,
    requestsByStatus: Array.from(statusCount.entries())
      .map(([label, count]) => ({ label, count }))
      .sort((a, b) => b.count - a.count),
  }
}

export const fmtDateTimeBR = (d: string) =>
  new Date(d).toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
