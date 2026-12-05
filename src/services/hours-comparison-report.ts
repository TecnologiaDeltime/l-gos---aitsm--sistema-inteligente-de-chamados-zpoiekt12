import pb from '@/lib/pocketbase/client'
import { getCompanies } from '@/services/companies'
import { getContracts } from '@/services/contracts'
import { getContractPeriods } from '@/services/contract-periods'
import { parseDurationToSeconds } from '@/lib/duration'

const pad2 = (n: number) => String(n).padStart(2, '0')

export function monthKeyOf(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}`
}

export interface MonthlyHours {
  /** Horas utilizadas no mês ("YYYY-MM"). */
  [monthKey: string]: number
}

export interface CompanyHoursRow {
  companyId: string
  companyName: string
  contractNumber: string
  /** Soma dos períodos ATIVOS (horas contratadas vigentes), em horas. */
  contractedHours: number
  /** Soma dos 12 meses de horas utilizadas, em horas. */
  usedHours: number
  /** contractedHours − usedHours; negativo = estourou. */
  balance: number
  /** true quando o contrato do cliente está estourado (saldo < 0). */
  hasContract: boolean
  overContract: boolean
  monthly: MonthlyHours
}

/** Lista de "YYYY-MM" dos últimos 12 meses, incluindo o mês corrente. */
export function last12MonthKeys(now = new Date()): string[] {
  const keys: string[] = []
  for (let i = 11; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1)
    keys.push(monthKeyOf(d))
  }
  return keys
}

export function getMonthLabel(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number)
  const names = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']
  const shortYear = String(y).slice(2)
  return `${names[m - 1]}/${shortYear}`
}

/** Intervalo (início/fim) de um mês "YYYY-MM" no formato de filtro do PocketBase. */
export function getMonthRange(monthKey: string) {
  const [y, m] = monthKey.split('-').map(Number)
  const start = new Date(y, m - 1, 1)
  const end = new Date(y, m, 0, 23, 59, 59, 999)
  return {
    start: `${start.getFullYear()}-${pad2(start.getMonth() + 1)}-01 00:00:00.000Z`,
    end: `${end.getFullYear()}-${pad2(end.getMonth() + 1)}-${pad2(end.getDate())} 23:59:59.999Z`,
  }
}

/** Normaliza datetime do PocketBase ("2026-12-04 16:18:00.719Z" com ESPAÇO). */
export function parsePbDate(raw?: string): Date | null {
  if (!raw) return null
  const normalized = raw.includes('T') ? raw : raw.replace(' ', 'T')
  const d = new Date(normalized)
  return Number.isNaN(d.getTime()) ? null : d
}

/** monthKey "YYYY-MM" de um datetime cru do PocketBase (sem criar Date). */
export function monthKeyOfPbDate(raw?: string): string {
  if (!raw) return ''
  // "2026-12-04 16:18:00.719Z" → "2026-12"; já vem em UTC, mas a fila do
  // relatório usa o mês de criação do chamado tal como gravado.
  return raw.slice(0, 7)
}

const num = (v: unknown): number => {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

/**
 * Comparativo de horas por cliente nos últimos 12 meses.
 *
 * Fonte dos dados:
 * - Horas contratadas: contract_periods ATIVOS (mesma regra do painel de horas
 *   do cliente — src/services/client-hours.ts).
 * - Horas utilizadas: horas de interações dos chamados (hour_type "Contratada"),
 *   somadas em segundos (duration_minutes × 60) e agrupadas pelo mês de criação
 *   da interação. Chamados excluídos não são contabilizados: o filtro do
 *   contrato não consulta horas por chamado, e chamados excluídos (A0_ticket_
 *   delete apaga de verdade) não participam de nenhuma busca de interações.
 */
export async function getHoursComparisonReport(): Promise<{
  rows: CompanyHoursRow[]
  months: string[]
}> {
  const months = last12MonthKeys()
  const fromKey = months[0]
  const toKey = months[months.length - 1]
  const { start, end } = getMonthRange(fromKey)
  const endRange = getMonthRange(toKey)

  // Cada bloco é tolerante a falha (try/catch por bloco): um bloco que quebra
  // não derruba o carregamento da página inteira.
  let companies: Awaited<ReturnType<typeof getCompanies>> = []
  try {
    companies = await getCompanies()
  } catch (err) {
    console.error('[hours-comparison] Erro ao carregar clientes', err)
  }

  let contracts: Awaited<ReturnType<typeof getContracts>> = []
  try {
    contracts = await getContracts()
  } catch (err) {
    console.error('[hours-comparison] Erro ao carregar contratos', err)
  }

  let periods: Awaited<ReturnType<typeof getContractPeriods>> = []
  try {
    periods = await getContractPeriods()
  } catch (err) {
    console.error('[hours-comparison] Erro ao carregar períodos de contrato', err)
  }

  // Horas contratadas vigentes: soma dos períodos ATIVOS por empresa.
  const contractCompanyMap = new Map<string, string>()
  const contractNumberMap = new Map<string, string>()
  contracts.forEach((c) => {
    contractCompanyMap.set(c.id, c.company)
    contractNumberMap.set(c.id, c.number || '')
  })

  const contractedSecByCompany = new Map<string, number>()
  const hasContractByCompany = new Map<string, boolean>()
  periods.forEach((p) => {
    if (p.status !== 'Ativo') return
    const companyId = contractCompanyMap.get(p.contract)
    if (!companyId) return
    const sec = parseDurationToSeconds(p.contracted_hours) ?? 0
    contractedSecByCompany.set(companyId, (contractedSecByCompany.get(companyId) || 0) + sec)
    hasContractByCompany.set(companyId, true)
  })

  // Horas utilizadas: interações com hour_type "Contratada" nos 12 meses.
  // duration_minutes está em minutos; soma em segundos para precisão.
  const usedSecByCompany = new Map<string, number>()
  const usedSecByCompanyMonth = new Map<string, Map<string, number>>()
  try {
    const tickets = await pb.collection('tickets').getFullList<{
      id: string
      company: string
    }>({
      filter: `created >= "${start}" && created <= "${endRange.end}"`,
      sort: '-created',
      $autoCancel: pb.autoCancellation(false),
    } as never)

    const ticketIds = tickets.map((t) => t.id)
    const companyByTicket = new Map<string, string>()
    tickets.forEach((t) => companyByTicket.set(t.id, t.company))

    const batchSize = 50
    for (let i = 0; i < ticketIds.length; i += batchSize) {
      const batch = ticketIds.slice(i, i + batchSize)
      if (batch.length === 0) continue
      const ticketFilter = batch.map((id) => `ticket = "${id}"`).join(' || ')
      try {
        const interactions = await pb.collection('ticket_interactions').getFullList<{
          ticket: string
          created: string
          duration_minutes: number
          hour_type?: string
        }>({
          filter: `(${ticketFilter}) && hour_type = "Contratada" && created >= "${start}" && created <= "${endRange.end}"`,
          $autoCancel: pb.autoCancellation(false),
        } as never)
        interactions.forEach((it) => {
          const companyId = companyByTicket.get(it.ticket)
          if (!companyId) return
          const sec = num(it.duration_minutes) * 60
          if (sec <= 0) return
          const mk = monthKeyOfPbDate(it.created)
          usedSecByCompany.set(companyId, (usedSecByCompany.get(companyId) || 0) + sec)
          if (!usedSecByCompanyMonth.has(companyId)) usedSecByCompanyMonth.set(companyId, new Map())
          const inner = usedSecByCompanyMonth.get(companyId)!
          inner.set(mk, (inner.get(mk) || 0) + sec)
        })
      } catch (err) {
        console.error('[hours-comparison] Erro ao carregar interações (lote)', err)
      }
    }
  } catch (err) {
    console.error('[hours-comparison] Erro ao carregar chamados', err)
  }

  const rows: CompanyHoursRow[] = companies.map((company) => {
    const contractedSec = contractedSecByCompany.get(company.id) || 0
    const usedSec = usedSecByCompany.get(company.id) || 0
    const monthly: MonthlyHours = {}
    const inner = usedSecByCompanyMonth.get(company.id)
    if (inner) {
      inner.forEach((sec, mk) => {
        monthly[mk] = sec / 3600
      })
    }
    const contractNumber = contracts
      .filter((c) => c.company === company.id)
      .map((c) => contractNumberMap.get(c.id) || '')
      .filter(Boolean)
      .join(', ')
    const contractedHours = contractedSec / 3600
    const usedHours = usedSec / 3600
    return {
      companyId: company.id,
      companyName: company.trade_name || company.legal_name,
      contractNumber,
      contractedHours,
      usedHours,
      balance: contractedHours - usedHours,
      hasContract: hasContractByCompany.get(company.id) || false,
      overContract: contractedSec > 0 && usedSec > contractedSec,
    }
  })

  return { rows, months }
}
