import pb from '@/lib/pocketbase/client'
import { getCompanies } from '@/services/companies'
import { getContracts, isContractActive } from '@/services/contracts'
import { getContractPeriods } from '@/services/contract-periods'

// Relatório "Comparativo de Horas": todos os clientes × horas contratadas ×
// horas utilizadas nos últimos 12 meses (ou em um intervalo de datas
// personalizado, ex. recorte do painel do Modo TV).
//
// Fonte dos dados:
// - Horas CONTRATADAS: contract_periods ATIVOS (campo contracted_hours, number
//   em HORAS — não é minuto; diferente de contracts.sla_*_time). Soma dos
//   períodos ativos por empresa, mesma regra do painel de horas do cliente
//   (src/services/client-hours.ts).
// - Horas UTILIZADAS: tickets.operator_worked_seconds + tickets.accompaniment_seconds
//   (segundos), agregados por empresa e pelo mês de criação (created) do chamado.
//   Chamados excluídos não existem mais na coleção (exclusão física via hook
//   A0_ticket_delete), logo nunca entram no total — não há campo "deleted".
//
// Cada bloco de consulta é tolerante a falha (try/catch por bloco): um bloco
// que quebra não derruba o relatório inteiro.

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
  /** Soma das horas utilizadas no recorte (meses ou intervalo), em horas. */
  usedHours: number
  /** contractedHours − usedHours; negativo = estourou. */
  balance: number
  /** true quando o cliente tem contrato (com ou sem período ativo). */
  hasContract: boolean
  overContract: boolean
  monthly: MonthlyHours
}

export interface HoursComparisonReport {
  rows: CompanyHoursRow[]
  /** "YYYY-MM" dos meses cobertos pelo recorte, do mais antigo ao mais recente. */
  months: string[]
  /**
   * Total de horas utilizadas no PERÍODO ANTERIOR equivalente ao recorte
   * (mesma duração, imediatamente anterior aos meses/datas cobertos), em horas.
   * null = sem base de comparação (bloco de consulta falhou ou recorte sem
   * período anterior — ex. início da base de dados).
   */
  previousPeriodUsedHours: number | null
  /**
   * Total de horas utilizadas no SEGUNDO período anterior equivalente (mesma
   * duração do recorte, dois passos atrás), em horas.
   * null = sem base de comparação (bloco de consulta falhou ou recorte sem
   * segundo período anterior). Campo novo — consumidores antigos não o leem.
   */
  previousPeriodUsedHours2: number | null
  /** Intervalo exato ("YYYY-MM-DD", inclusivo) coberto pelo recorte atual. */
  currentPeriodRange: HoursComparisonDateRange | null
  /** Intervalo exato do primeiro período anterior (null = não aplicável). */
  previousPeriodRange: HoursComparisonDateRange | null
  /** Intervalo exato do segundo período anterior (null = não aplicável). */
  previousPeriodRange2: HoursComparisonDateRange | null
}

/**
 * Intervalo de datas arbitrário ("YYYY-MM-DD"), inclusivo nas duas pontas.
 * Usado pelo recorte personalizado do painel de horas do Modo TV.
 */
export interface HoursComparisonDateRange {
  start: string
  end: string
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

/** Valida uma data "YYYY-MM-DD" (formato e calendário real). */
export function isValidYmdDate(value?: string | null): boolean {
  if (!value || !DATE_RE.test(value)) return false
  const d = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value
}

/** Intervalo personalizado válido: datas íntegras e início <= fim. */
export function isValidCustomRange(
  range?: HoursComparisonDateRange | null,
): range is HoursComparisonDateRange {
  return (
    !!range && isValidYmdDate(range.start) && isValidYmdDate(range.end) && range.start <= range.end
  )
}

/** Limite de segurança para o tamanho do recorte em meses (20 anos). */
const MAX_MONTHS_SPAN = 240

/**
 * Lista de "YYYY-MM" coberta por um intervalo de datas "YYYY-MM-DD"
 * (do mês inicial ao mês final, inclusive). Retorna [] se as datas forem
 * inválidas ou o intervalo for absurdamente longo.
 */
export function monthKeysCoveringRange(start: string, end: string): string[] {
  const [sy, sm] = start.split('-').map(Number)
  const [ey, em] = end.split('-').map(Number)
  if (![sy, sm, ey, em].every(Number.isFinite)) return []
  if (sm < 1 || sm > 12 || em < 1 || em > 12) return []
  const keys: string[] = []
  let y = sy
  let m = sm
  while ((y < ey || (y === ey && m <= em)) && keys.length < MAX_MONTHS_SPAN) {
    keys.push(`${y}-${pad2(m)}`)
    m += 1
    if (m > 12) {
      m = 1
      y += 1
    }
  }
  return keys
}

/** Filtro de created para um intervalo de datas "YYYY-MM-DD" (PocketBase). */
export function buildDateRangeFilter(start: string, end: string): string {
  return `created >= "${start} 00:00:00.000Z" && created <= "${end} 23:59:59.999Z"`
}

/**
 * Período anterior equivalente de um intervalo de datas: mesma duração
 * (em dias), imediatamente anterior. Ex.: 01/11–15/12 (45 dias) →
 * os 45 dias anteriores.
 */
export function previousDateRange(start: string, end: string): HoursComparisonDateRange {
  const DAY_MS = 86_400_000
  const s = new Date(`${start}T00:00:00Z`).getTime()
  const e = new Date(`${end}T00:00:00Z`).getTime()
  const durationDays = Math.max(1, Math.round((e - s) / DAY_MS) + 1)
  const prevEndTime = s - DAY_MS
  const prevStartTime = prevEndTime - (durationDays - 1) * DAY_MS
  const iso = (t: number) => new Date(t).toISOString().slice(0, 10)
  return { start: iso(prevStartTime), end: iso(prevEndTime) }
}

/** Lista de "YYYY-MM" dos últimos `count` meses até o mês de referência (inclusive).
 */
export function lastMonthKeys(refMonth: string | undefined, count: number): string[] {
  const now = new Date()
  let year = now.getFullYear()
  let month = now.getMonth()
  if (refMonth) {
    const [y, m] = refMonth.split('-').map(Number)
    if (!Number.isNaN(y) && !Number.isNaN(m) && m >= 1 && m <= 12) {
      year = y
      month = m - 1
    }
  }
  const keys: string[] = []
  for (let i = count - 1; i >= 0; i--) {
    keys.push(monthKeyOf(new Date(year, month - i, 1)))
  }
  return keys
}

/**
 * Intervalo de datas ("YYYY-MM-DD", inclusivo) coberto por uma lista de
 * "YYYY-MM": do primeiro dia do primeiro mês ao último dia do último.
 * null quando a lista é vazia/inválida.
 */
export function monthKeysToRange(keys: string[]): HoursComparisonDateRange | null {
  if (keys.length === 0) return null
  const first = keys[0]
  const last = keys[keys.length - 1]
  const [fy, fm] = first.split('-').map(Number)
  const [ty, tm] = last.split('-').map(Number)
  if (![fy, fm, ty, tm].every(Number.isFinite)) return null
  const lastDay = new Date(ty, tm, 0).getDate()
  return { start: `${first}-01`, end: `${last}-${pad2(lastDay)}` }
}

/**
 * Lista de "YYYY-MM" do período ANTERIOR equivalente: mesma quantidade de
 * meses de `keys`, imediatamente antes do primeiro mês dela. Retorna [] quando
 * não há como calcular (keys vazia).
 */
export function previousPeriodKeys(keys: string[]): string[] {
  if (keys.length === 0) return []
  const [firstY, firstM] = keys[0].split('-').map(Number)
  if (!Number.isFinite(firstY) || !Number.isFinite(firstM)) return []
  const count = keys.length
  const out: string[] = []
  for (let i = count; i >= 1; i--) {
    out.push(monthKeyOf(new Date(firstY, firstM - 1 - i, 1)))
  }
  return out
}

/**
 * Lista de "YYYY-MM" dos 12 meses até o mês de referência (inclusive).
 */
export function last12MonthKeys(refMonth?: string, count = 12): string[] {
  const now = new Date()
  let year = now.getFullYear()
  let month = now.getMonth()
  if (refMonth) {
    const [y, m] = refMonth.split('-').map(Number)
    if (!Number.isNaN(y) && !Number.isNaN(m) && m >= 1 && m <= 12) {
      year = y
      month = m - 1
    }
  }
  const keys: string[] = []
  for (let i = 11; i >= 0; i--) {
    keys.push(monthKeyOf(new Date(year, month - i, 1)))
  }
  return keys
}

export function getMonthLabel(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number)
  const names = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']
  return `${names[m - 1] || m}/${String(y).slice(2)}`
}

/** Filtro de created para o intervalo "YYYY-MM" a "YYYY-MM" (PocketBase). */
export function buildMonthFilter(fromKey: string, toKey: string): string {
  const [fy, fm] = fromKey.split('-')
  const [ty, tm] = toKey.split('-')
  const lastDay = new Date(Number(ty), Number(tm), 0).getDate()
  return (
    `created >= "${fy}-${fm}-01 00:00:00.000Z" && ` +
    `created <= "${ty}-${tm}-${pad2(lastDay)} 23:59:59.999Z"`
  )
}

/** monthKey "YYYY-MM" de um datetime cru do PocketBase ("2026-12-04 16:18:00.719Z"). */
export function monthKeyOfPbDate(raw?: string): string {
  return (raw || '').slice(0, 7)
}

/** Normaliza datetime do PocketBase (espaço em vez de "T") — ver migração 0579. */
export function parsePbDate(raw?: string): Date | null {
  if (!raw) return null
  const normalized = raw.includes('T') ? raw : raw.replace(' ', 'T')
  const d = new Date(normalized)
  return Number.isNaN(d.getTime()) ? null : d
}

const num = (v: unknown): number => {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

/** contracted_hours chega como number (HORAS); tolera também string "HH:MM:SS". */
function toHours(v: unknown): number {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0
  if (typeof v === 'string') {
    const parts = v.split(':').map((p) => Number(p))
    if (parts.length >= 2 && parts.every((p) => Number.isFinite(p))) {
      const [h, m, s] = parts
      return (h || 0) + (m || 0) / 60 + (s || 0) / 3600
    }
    const n = Number(v)
    return Number.isFinite(n) ? n : 0
  }
  return 0
}

/**
 * Gera o relatório comparativo.
 * - Padrão (refMonth + monthsCount): recorte em meses fechados (3/6/12...),
 *   comportamento idêntico ao original (usado pelo Relatório Comparativo de
 *   Horas e pelo Modo TV).
 * - customRange (opcional): intervalo de datas arbitrário "YYYY-MM-DD"
 *   (inclusivo). A soma de horas utilizadas respeita as datas exatas (não
 *   meses fechados) e a comparação com o período anterior usa o intervalo
 *   imediatamente anterior de MESMA duração.
 *
 * A partir da comparação de TRÊS períodos do Modo TV, o relatório também
 * devolve o SEGUNDO período anterior equivalente (mesma duração, dois passos
 * atrás do recorte) e os intervalos exatos de cada janela. Consumidores
 * antigos (Relatório Comparativo de Horas) continuam lendo apenas os campos
 * de sempre.
 */
export async function getHoursComparisonReport(
  refMonth?: string,
  monthsCount = 12,
  customRange?: HoursComparisonDateRange,
): Promise<HoursComparisonReport> {
  const custom = isValidCustomRange(customRange) ? customRange : null
  const months = custom
    ? monthKeysCoveringRange(custom.start, custom.end)
    : lastMonthKeys(refMonth, monthsCount)

  // Período ANTERIOR equivalente (mesma duração, imediatamente anterior ao
  // recorte) para a comparação "vs. período anterior" do Modo TV.
  const prevMonths = custom ? [] : previousPeriodKeys(months)
  const prevRange = custom ? previousDateRange(custom.start, custom.end) : null
  // Segundo período anterior: mesma duração, dois passos atrás do recorte
  // (ex.: recorte 3m → os 3m anteriores e os 3m anteriores a esses).
  const prev2Months = custom ? [] : previousPeriodKeys(prevMonths)
  const prev2Range = prevRange ? previousDateRange(prevRange.start, prevRange.end) : null
  const prevMonthSet = new Set(prevMonths)
  const prev2MonthSet = new Set(prev2Months)
  const prevPeriodAvailable = custom ? true : prevMonths.length > 0
  const prev2Available = custom ? !!prev2Range : prev2Months.length > 0
  const currentPeriodRange = custom ? { ...custom } : monthKeysToRange(months)
  const previousPeriodRange = custom ? prevRange : monthKeysToRange(prevMonths)
  const previousPeriodRange2 = custom ? prev2Range : monthKeysToRange(prev2Months)

  // ---------- Clientes (todos) ----------
  let companies: Awaited<ReturnType<typeof getCompanies>> = []
  try {
    companies = await getCompanies()
  } catch (err) {
    console.error('[hours-comparison] Erro ao carregar clientes', err)
  }

  // ---------- Contratos ----------
  let contracts: Awaited<ReturnType<typeof getContracts>> = []
  try {
    contracts = await getContracts()
  } catch (err) {
    console.error('[hours-comparison] Erro ao carregar contratos', err)
  }

  // ---------- Períodos de contrato (horas contratadas, em HORAS) ----------
  let periods: Awaited<ReturnType<typeof getContractPeriods>> = []
  try {
    periods = await getContractPeriods()
  } catch (err) {
    console.error('[hours-comparison] Erro ao carregar períodos de contrato', err)
  }

  const contractById = new Map(contracts.map((c) => [c.id, c]))
  const contractCompanyMap = new Map<string, string>()
  const contractNumbersByCompany = new Map<string, string[]>()
  const hasContractByCompany = new Set<string>()
  contracts.forEach((c) => {
    contractCompanyMap.set(c.id, c.company)
    // Só contratos ATIVOS compõem o total de horas a consumir; o histórico do
    // contrato inativo permanece intacto (nada é apagado).
    if (isContractActive(c)) hasContractByCompany.add(c.company)
    if (c.number) {
      const list = contractNumbersByCompany.get(c.company) || []
      if (!list.includes(c.number)) list.push(c.number)
      contractNumbersByCompany.set(c.company, list)
    }
  })

  // Clientes inativos não têm horas consumíveis: os períodos de seus contratos
  // saem do total (histórico preservado).
  const activeCompanyIds = new Set(
    companies.filter((c) => (c.status || 'Ativo') === 'Ativo').map((c) => c.id),
  )

  const contractedHoursByCompany = new Map<string, number>()
  periods.forEach((p) => {
    if (p.status !== 'Ativo') return
    const companyId = contractCompanyMap.get(p.contract)
    if (!companyId) return
    const contract = contractById.get(p.contract)
    if (!contract || !isContractActive(contract)) return
    if (!activeCompanyIds.has(companyId)) return
    const hours = toHours(p.contracted_hours)
    if (hours <= 0) return
    contractedHoursByCompany.set(companyId, (contractedHoursByCompany.get(companyId) || 0) + hours)
  })

  // ---------- Horas utilizadas (tickets, excluindo deleted=true) ----------
  // Um único fetch cobre o recorte ATUAL + o período anterior equivalente:
  // soma no recorte (por empresa e mês) e total do período anterior.
  const usedSecByCompany = new Map<string, number>()
  const usedSecByCompanyMonth = new Map<string, Map<string, number>>()
  let prevPeriodUsedSec = 0
  let prev2PeriodUsedSec = 0
  let prevPeriodFetched = false
  try {
    // Um único fetch cobre recorte atual + os DOIS períodos anteriores.
    const fetchFilter =
      custom && prev2Range
        ? `created >= "${prev2Range.start} 00:00:00.000Z" && ` +
          `created <= "${custom.end} 23:59:59.999Z"`
        : buildMonthFilter(
            prev2Available ? prev2Months[0] : prevPeriodAvailable ? prevMonths[0] : months[0],
            months[months.length - 1],
          )
    const tickets = await pb.collection('tickets').getFullList<{
      id: string
      company: string
      created: string
      operator_worked_seconds?: number
      accompaniment_seconds?: number
    }>({
      filter: fetchFilter,
      sort: '-created',
      batch: 500,
    })
    prevPeriodFetched = true

    for (const t of tickets) {
      if (!t.company) continue
      const seconds = num(t.operator_worked_seconds) + num(t.accompaniment_seconds)
      if (seconds <= 0) continue
      const mk = monthKeyOfPbDate(t.created)
      const day = (t.created || '').slice(0, 10)
      const inPrevPeriod2 =
        custom && prev2Range
          ? day >= prev2Range.start && day <= prev2Range.end
          : prev2Available && prev2MonthSet.has(mk)
      if (inPrevPeriod2) {
        prev2PeriodUsedSec += seconds
        continue
      }
      const inPrevPeriod =
        custom && prevRange
          ? day >= prevRange.start && day <= prevRange.end
          : prevPeriodAvailable && prevMonthSet.has(mk)
      if (inPrevPeriod) {
        prevPeriodUsedSec += seconds
        continue
      }
      if (custom && prevRange) {
        // Recorte por datas exatas (pode cortar meses ao meio).
        if (day < custom.start || day > custom.end) continue
      } else if (!months.includes(mk)) {
        continue
      }
      usedSecByCompany.set(t.company, (usedSecByCompany.get(t.company) || 0) + seconds)
      if (!usedSecByCompanyMonth.has(t.company)) usedSecByCompanyMonth.set(t.company, new Map())
      const inner = usedSecByCompanyMonth.get(t.company)!
      inner.set(mk, (inner.get(mk) || 0) + seconds)
    }
  } catch (err) {
    console.error('[hours-comparison] Erro ao somar horas utilizadas', err)
  }
  // Base de comparação válida: só quando o bloco do período anterior foi
  // buscado com sucesso (falha ⇒ null, o painel mostra "sem base").
  const previousPeriodUsedHours = prevPeriodFetched ? prevPeriodUsedSec / 3600 : null
  const previousPeriodUsedHours2 =
    prevPeriodFetched && prev2Available ? prev2PeriodUsedSec / 3600 : null

  // ---------- Montagem das linhas ----------
  const rows: CompanyHoursRow[] = companies.map((company) => {
    const contractedHours = contractedHoursByCompany.get(company.id) || 0
    const usedHours = (usedSecByCompany.get(company.id) || 0) / 3600
    const monthly: MonthlyHours = {}
    const inner = usedSecByCompanyMonth.get(company.id)
    if (inner) {
      inner.forEach((sec, mk) => {
        monthly[mk] = sec / 3600
      })
    }
    return {
      companyId: company.id,
      companyName: company.trade_name || company.legal_name,
      contractNumber: (contractNumbersByCompany.get(company.id) || []).join(', '),
      contractedHours,
      usedHours,
      balance: contractedHours - usedHours,
      hasContract: hasContractByCompany.has(company.id),
      overContract: contractedHours > 0 && usedHours > contractedHours,
      monthly,
    }
  })

  return {
    rows,
    months,
    previousPeriodUsedHours,
    previousPeriodUsedHours2,
    currentPeriodRange,
    previousPeriodRange,
    previousPeriodRange2,
  }
}
