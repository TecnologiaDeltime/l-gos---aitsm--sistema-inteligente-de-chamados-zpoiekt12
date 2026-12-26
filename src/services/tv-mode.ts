import pb from '@/lib/pocketbase/client'
import { getQueues, type QueueRecord } from '@/services/queues'
import { getOperators } from '@/services/operators'
import { getClientHoursData, type ClientHoursData } from '@/services/client-hours'
import { getChanges, type ChangeRecord } from '@/services/changes'
import { getProblems, type ProblemRecord } from '@/services/problems'
import {
  getHoursComparisonReport,
  isValidCustomRange,
  type HoursComparisonReport,
} from '@/services/hours-comparison-report'
import { getCompanies } from '@/services/companies'
import { getContractPeriods } from '@/services/contract-periods'
import { getContracts, isContractActive } from '@/services/contracts'
import { parseDurationToSeconds } from '@/lib/duration'
import {
  computeKpis,
  computeSlaByPriority,
  type SlaPriorityData,
  type ExecutiveKpis,
} from '@/lib/dashboard-metrics'
import type { DashboardData } from '@/services/dashboard'
import type { TicketRecord } from '@/services/tickets'
import type { OperatorItem } from '@/types/operators'

export interface QueueTicketsSummary {
  queue: QueueRecord
  total: number
  byStatus: Record<string, number>
}

export interface TicketStatusSummary {
  status: string
  count: number
  percentage: number
}

export interface TvMetasData {
  kpis: ExecutiveKpis
  slaByPriority: SlaPriorityData[]
}

export interface ChangesSummary {
  open: number
  inProgress: number
  closed: number
  total: number
  byStatus: Record<string, number>
}

export interface ProblemsSummary {
  open: number
  inEffectiveness: number
  completed: number
  total: number
  byStatus: Record<string, number>
}

/**
 * Recorte do painel "Gráfico de Horas por Cliente":
 * - months: recorte fechado de meses (3/6/12).
 * - custom: intervalo de datas escolhido pelo usuário (inclusivo nas pontas).
 */
export interface TvHoursChartRange {
  mode: 'months' | 'custom'
  months: number
  customStart?: string
  customEnd?: string
}

/**
 * 8. Gráfico de horas: contratadas vs. utilizadas por cliente.
 * Reaproveita o motor do Relatório Comparativo de Horas com o recorte escolhido
 * (meses fechados ou intervalo personalizado); falha ⇒ null (o painel exibe
 * estado vazio amigável, sem derrubar o Modo TV).
 */
export async function fetchContractHoursChartData(
  monthsCount = 12,
  customRange?: { start: string; end: string },
): Promise<HoursComparisonReport | null> {
  try {
    return await getHoursComparisonReport(undefined, monthsCount, customRange)
  } catch (err) {
    console.error('Erro contractHoursChart:', err)
    return null
  }
}

export interface TvModePreferences {
  enabledDashboards: string[]
  rotationIntervalSeconds: number
  themeMode?: 'dark' | 'light'
  period: TvPeriodId
  /** Recorte em meses do painel "Gráfico de Horas por Cliente" (padrão 12). */
  hoursChartMonths?: number
  /**
   * Modo do recorte do gráfico de horas: 'months' (3/6/12, padrão) ou
   * 'custom' (intervalo de datas personalizado, ex. hoursChartCustomStart/End).
   */
  hoursChartMode?: 'months' | 'custom'
  /** Data inicial do recorte personalizado ("YYYY-MM-DD"). */
  hoursChartCustomStart?: string
  /** Data final do recorte personalizado ("YYYY-MM-DD"). */
  hoursChartCustomEnd?: string
}

/**
 * Períodos disponíveis no filtro do Modo TV.
 * Aplicam-se às visões com dimensão temporal (chamados, mudanças, problemas,
 * horas por cliente). "Quem está Online" e "Metas Executivas" são sempre
 * instantâneos e ignoram o período.
 */
export type TvPeriodId = 'today' | '7d' | '30d' | 'month' | 'all'

export interface TvPeriodOption {
  id: TvPeriodId
  label: string
  shortLabel: string
}

export const TV_PERIOD_OPTIONS: TvPeriodOption[] = [
  { id: 'today', label: 'Hoje', shortLabel: 'Hoje' },
  { id: '7d', label: 'Últimos 7 dias', shortLabel: '7 dias' },
  { id: '30d', label: 'Últimos 30 dias', shortLabel: '30 dias' },
  { id: 'month', label: 'Mês atual', shortLabel: 'Mês' },
  { id: 'all', label: 'Todo o período', shortLabel: 'Tudo' },
]

export const DEFAULT_TV_PERIOD: TvPeriodId = 'all'

export function getTvPeriodOption(id: TvPeriodId | undefined): TvPeriodOption {
  return (
    TV_PERIOD_OPTIONS.find((o) => o.id === id) ?? TV_PERIOD_OPTIONS[TV_PERIOD_OPTIONS.length - 1]
  )
}

const pad2 = (n: number) => String(n).padStart(2, '0')
const fmtDate = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`

/** Data/hora de início do período, no formato dos filtros do PocketBase. */
export function getTvPeriodStartDate(id: TvPeriodId): string | null {
  const now = new Date()
  switch (id) {
    case 'today':
      return `${fmtDate(now)} 00:00:00`
    case 'month': {
      const start = new Date(now.getFullYear(), now.getMonth(), 1)
      return `${fmtDate(start)} 00:00:00`
    }
    case '7d':
    case '30d': {
      const days = id === '7d' ? 7 : 30
      const start = new Date(now)
      start.setDate(start.getDate() - (days - 1))
      return `${fmtDate(start)} 00:00:00`
    }
    default:
      return null
  }
}

/** Filtro PocketBase do período sobre o campo informado (padrão: created). */
export function buildTvPeriodFilter(id: TvPeriodId, field = 'created'): string | undefined {
  const start = getTvPeriodStartDate(id)
  return start ? `${field} >= "${start}"` : undefined
}

/**
 * CAPTURA DE CHAMADOS — resumo + relatório para o painel do Modo TV.
 * Base: campos gravados pelo hook de captura (captured_by/captured_at/
 * captured_by_name + SLA Resposta: sla_response_compliance). O operador exibido
 * é captured_by_name, com fallback para assigned_to (expandido).
 */
export interface CaptureSummary {
  total: number
  captured: number
  notCaptured: number
  inTime: number
  outOfTime: number
  pctInTime: number
  pctOutOfTime: number
}

export interface TvCaptureReportRow {
  id: string
  number: string
  createdAt: string
  capturedAt: string
  operatorName: string
  status: string
  companyName: string
  /** 'in' = dentro do prazo, 'out' = fora, 'unknown' = sem informação de prazo. */
  compliance: 'in' | 'out' | 'unknown'
}

export async function fetchCaptureData(
  period: TvPeriodId = DEFAULT_TV_PERIOD,
): Promise<{ summary: CaptureSummary; rows: TvCaptureReportRow[] }> {
  const tickets = await pb.collection('tickets').getFullList<TicketRecord>({
    filter: buildTvPeriodFilter(period),
    fields:
      'id,number,status,created,captured_at,captured_by_name,assigned_to,company,' +
      'sla_response_deadline,sla_response_compliance,sla_response_time_seconds',
    expand: 'company,assigned_to',
    sort: '-captured_at',
  })

  let captured = 0
  let inTime = 0
  let outOfTime = 0

  const rows: TvCaptureReportRow[] = tickets
    .filter((t) => !!t.captured_at)
    .map((t) => {
      captured += 1

      // Prazo do SLA Resposta: prioriza o compliance gravado pelo hook de
      // captura; sem ele, compara captured_at × sla_response_deadline.
      let compliance: 'in' | 'out' | 'unknown' = 'unknown'
      if (t.sla_response_compliance === 'Em conformidade') {
        compliance = 'in'
        inTime += 1
      } else if (t.sla_response_compliance === 'Fora de conformidade') {
        compliance = 'out'
        outOfTime += 1
      } else if (t.captured_at && t.sla_response_deadline) {
        compliance =
          new Date(t.captured_at).getTime() <= new Date(t.sla_response_deadline).getTime()
            ? 'in'
            : 'out'
        if (compliance === 'in') inTime += 1
        else outOfTime += 1
      }

      return {
        id: t.id,
        number: t.number,
        createdAt: t.created,
        capturedAt: t.captured_at || '',
        operatorName: t.captured_by_name || t.expand?.assigned_to?.name || t.assigned_to || '—',
        status: t.status || '—',
        companyName: t.expand?.company?.trade_name || t.expand?.company?.name || '—',
        compliance,
      }
    })

  const total = tickets.length
  const denominador = inTime + outOfTime || 1
  const pctInTime = Math.round((inTime / denominador) * 100)
  const pctOutOfTime = Math.round((outOfTime / denominador) * 100)

  return {
    summary: {
      total,
      captured,
      notCaptured: total - captured,
      inTime,
      outOfTime,
      pctInTime: captured === 0 ? 0 : pctInTime,
      pctOutOfTime: captured === 0 ? 0 : pctOutOfTime,
    },
    rows,
  }
}

export const TV_DASHBOARDS_CATALOG = [
  {
    id: 'queue_tickets',
    title: 'Chamados por Fila',
    description: 'Total de chamados por fila de atendimento e quebra detalhada por status',
  },
  {
    id: 'status_tickets',
    title: 'Chamados por Status',
    description: 'Contagem geral do sistema agrupada por status com destaque visual',
  },
  {
    id: 'online_users',
    title: 'Quem está Online',
    description: 'Operadores e usuários ativos/online no sistema com perfil e filas',
  },
  {
    id: 'client_hours',
    title: 'Consumo de Horas dos Clientes',
    description: 'Cartões por cliente: consumidas, contratadas e percentual de franquia',
  },
  {
    id: 'executive_goals',
    title: 'Metas e Saldo de Horas',
    description: 'Cumprimento de meta por prioridade, saldo e horas consumidas',
  },
  {
    id: 'changes_summary',
    title: 'Gestão de Mudanças',
    description: 'Totais de mudanças: Abertas, Em andamento e Fechadas',
  },
  {
    id: 'problems_summary',
    title: 'Gestão de Problemas',
    description: 'Totais de problemas: Abertos, Em teste de efetividade e Concluídos',
  },
  {
    id: 'ticket_capture',
    title: 'Captura de Chamados',
    description:
      'Capturados, sem captura e % dentro/fora do prazo do SLA Resposta, com relatório de capturas',
  },
  {
    id: 'contract_hours_chart',
    title: 'Gráfico de Horas por Cliente',
    description:
      'Barras comparativas de horas contratadas vs. utilizadas (recorte 3, 6 ou 12 meses), com saldo geral',
  },
] as const

export const DEFAULT_TV_PREFERENCES: TvModePreferences = {
  enabledDashboards: [
    'queue_tickets',
    'status_tickets',
    'client_hours',
    'executive_goals',
    'online_users',
    'changes_summary',
    'problems_summary',
    'ticket_capture',
    'contract_hours_chart',
  ],
  rotationIntervalSeconds: 30,
  themeMode: 'dark',
  period: DEFAULT_TV_PERIOD,
  hoursChartMonths: 12,
  hoursChartMode: 'months',
}

/** Recortes disponíveis no painel "Gráfico de Horas por Cliente" (em meses). */
export const TV_HOURS_CHART_MONTH_OPTIONS = [3, 6, 12] as const

const STORAGE_KEY = 'logos_aitsm_tv_mode_prefs'

export function loadTvPreferences(): TvModePreferences {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return DEFAULT_TV_PREFERENCES
    const parsed = JSON.parse(raw)
    return {
      enabledDashboards:
        Array.isArray(parsed.enabledDashboards) && parsed.enabledDashboards.length > 0
          ? parsed.enabledDashboards
          : DEFAULT_TV_PREFERENCES.enabledDashboards,
      rotationIntervalSeconds:
        typeof parsed.rotationIntervalSeconds === 'number' && parsed.rotationIntervalSeconds >= 5
          ? parsed.rotationIntervalSeconds
          : DEFAULT_TV_PREFERENCES.rotationIntervalSeconds,
      themeMode: parsed.themeMode === 'light' ? 'light' : 'dark',
      period: TV_PERIOD_OPTIONS.some((o) => o.id === parsed.period)
        ? (parsed.period as TvPeriodId)
        : DEFAULT_TV_PERIOD,
      hoursChartMonths: (TV_HOURS_CHART_MONTH_OPTIONS as readonly number[]).includes(
        parsed.hoursChartMonths,
      )
        ? parsed.hoursChartMonths
        : DEFAULT_TV_PREFERENCES.hoursChartMonths,
      hoursChartMode:
        parsed.hoursChartMode === 'custom' ? 'custom' : DEFAULT_TV_PREFERENCES.hoursChartMode,
      hoursChartCustomStart:
        typeof parsed.hoursChartCustomStart === 'string' ? parsed.hoursChartCustomStart : undefined,
      hoursChartCustomEnd:
        typeof parsed.hoursChartCustomEnd === 'string' ? parsed.hoursChartCustomEnd : undefined,
    }
  } catch {
    return DEFAULT_TV_PREFERENCES
  }
}

/**
 * Recorte efetivo do gráfico de horas: valida as preferências e devolve o modo
 * em uso + o intervalo personalizado (quando válido). Preferência em modo
 * 'custom' com datas inválidas ou início > fim ⇒ fallback para 12m.
 */
export function resolveTvHoursChartRange(prefs: TvModePreferences): TvHoursChartRange {
  const months = (TV_HOURS_CHART_MONTH_OPTIONS as readonly number[]).includes(
    prefs.hoursChartMonths,
  )
    ? prefs.hoursChartMonths
    : (DEFAULT_TV_PREFERENCES.hoursChartMonths ?? 12)

  const base: TvHoursChartRange = { mode: 'months', months }

  if (prefs.hoursChartMode !== 'custom') return base

  const start = prefs.hoursChartCustomStart
  const end = prefs.hoursChartCustomEnd
  if (!isValidCustomRange({ start: start || '', end: end || '' })) return base

  return { mode: 'custom', months, customStart: start, customEnd: end }
}

export function saveTvPreferences(prefs: TvModePreferences): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs))
  } catch (err) {
    console.error('Erro ao salvar preferências do Modo TV:', err)
  }
}

/**
 * 1. Total de chamados por Fila com os status
 */
export async function fetchQueueTicketsSummary(
  period: TvPeriodId = DEFAULT_TV_PERIOD,
): Promise<QueueTicketsSummary[]> {
  const [queues, tickets] = await Promise.all([
    getQueues(),
    pb.collection('tickets').getFullList<TicketRecord>({
      filter: buildTvPeriodFilter(period),
      fields: 'id,number,queue,status,priority',
    }),
  ])

  const queueMap = new Map<string, QueueRecord>()
  queues.forEach((q) => queueMap.set(q.id, q))

  // Agrupa chamados por fila
  const groups = new Map<string, { total: number; byStatus: Record<string, number> }>()

  // Inicializa com filas ativas
  queues.forEach((q) => {
    groups.set(q.id, { total: 0, byStatus: {} })
  })

  // Fila sem atribuição
  groups.set('unassigned', { total: 0, byStatus: {} })

  tickets.forEach((t) => {
    const qId = t.queue && queueMap.has(t.queue) ? t.queue : 'unassigned'
    const entry = groups.get(qId) || { total: 0, byStatus: {} }
    entry.total += 1
    const st = t.status === 'Atribuído' ? 'Em aberto' : t.status || 'Novo'
    entry.byStatus[st] = (entry.byStatus[st] || 0) + 1
    groups.set(qId, entry)
  })

  const results: QueueTicketsSummary[] = []

  queues.forEach((q) => {
    const g = groups.get(q.id) || { total: 0, byStatus: {} }
    results.push({
      queue: q,
      total: g.total,
      byStatus: g.byStatus,
    })
  })

  const unassigned = groups.get('unassigned')
  if (unassigned && unassigned.total > 0) {
    results.push({
      queue: {
        id: 'unassigned',
        name: 'Sem Fila Definida',
        description: 'Chamados aguardando direcionamento para fila',
        active: true,
      },
      total: unassigned.total,
      byStatus: unassigned.byStatus,
    })
  }

  return results.sort((a, b) => b.total - a.total)
}

/**
 * 2. Total de chamados por status (geral)
 */
export async function fetchTicketStatusSummary(
  period: TvPeriodId = DEFAULT_TV_PERIOD,
): Promise<TicketStatusSummary[]> {
  const tickets = await pb.collection('tickets').getFullList<TicketRecord>({
    filter: buildTvPeriodFilter(period),
    fields: 'id,status',
  })

  const countByStatus: Record<string, number> = {}
  tickets.forEach((t) => {
    const st = t.status === 'Atribuído' ? 'Em aberto' : t.status || 'Novo'
    countByStatus[st] = (countByStatus[st] || 0) + 1
  })

  const total = tickets.length || 1
  const order = [
    'Novo',
    'Em Atendimento',
    'Em Triagem',
    'Aguardando Atribuição',
    'Em aberto',
    'Aguardando Cliente',
    'Aguardando Aprovação',
    'Pendente',
    'Reaberto',
    'Resolvido',
    'Encerrado',
    'Cancelado',
  ]

  const presentStatuses = Object.keys(countByStatus)
  const sortedKeys = presentStatuses.sort((a, b) => {
    const idxA = order.indexOf(a)
    const idxB = order.indexOf(b)
    if (idxA !== -1 && idxB !== -1) return idxA - idxB
    if (idxA !== -1) return -1
    if (idxB !== -1) return 1
    return countByStatus[b] - countByStatus[a]
  })

  return sortedKeys.map((status) => ({
    status,
    count: countByStatus[status],
    percentage: Math.round((countByStatus[status] / total) * 100),
  }))
}

/**
 * 3. Quem está online
 */
export interface OnlineUserItem {
  id: string
  name: string
  email: string
  profileName: string
  team?: string
  queues: string[]
  isOnline: boolean
  lastSeen?: string
  avatar?: string
}

export async function fetchOnlineUsers(): Promise<OnlineUserItem[]> {
  const [operators, queues] = await Promise.all([getOperators({ status: 'active' }), getQueues()])

  // Mapeia quais filas o operador pertence
  const userQueuesMap = new Map<string, string[]>()
  queues.forEach((q) => {
    if (Array.isArray(q.members)) {
      q.members.forEach((memberId) => {
        const list = userQueuesMap.get(memberId) || []
        list.push(q.name)
        userQueuesMap.set(memberId, list)
      })
    }
  })

  const now = Date.now()
  const ONLINE_THRESHOLD_MS = 15 * 60 * 1000 // 15 minutos

  return operators
    .map((op: OperatorItem) => {
      const profile = op.expand?.profile_id?.name || op.role || 'Operador'
      const lastActivity = op.session_last_activity || op.updated
      const lastActivityTime = lastActivity ? new Date(lastActivity).getTime() : 0
      const diff = now - lastActivityTime
      const isOnline = diff < ONLINE_THRESHOLD_MS

      return {
        id: op.id,
        name: op.name || `${op.first_name || ''} ${op.last_name || ''}`.trim() || op.email,
        email: op.email,
        profileName: profile,
        team: op.team,
        queues: userQueuesMap.get(op.id) || [],
        isOnline,
        lastSeen: lastActivity,
        avatar: op.avatar,
      }
    })
    .sort((a, b) => {
      // Online primeiro, depois por nome
      if (a.isOnline && !b.isOnline) return -1
      if (!a.isOnline && b.isOnline) return 1
      return a.name.localeCompare(b.name)
    })
}

/**
 * 4. Consumo de horas dos clientes
 */
export async function fetchClientHoursSummary(
  period: TvPeriodId = DEFAULT_TV_PERIOD,
): Promise<ClientHoursData[]> {
  // Sem período: comportamento original (mesmo do Dashboard de Horas).
  if (period === DEFAULT_TV_PERIOD) return await getClientHoursData()

  // Com período: horas contratadas = períodos ativos; consumidas =
  // interações com hora "Contratada" registradas dentro do intervalo.
  const start = getTvPeriodStartDate(period)
  const [companies, contracts, periods, tickets, interactions] = await Promise.all([
    getCompanies(),
    getContracts(),
    getContractPeriods(),
    pb.collection('tickets').getFullList<any>({ fields: 'id,company' }),
    pb
      .collection('ticket_interactions')
      .getFullList<any>({
        filter: `hour_type = "Contratada"${start ? ` && created >= "${start}"` : ''}`,
        fields: 'id,ticket,duration_minutes,created',
      })
      .catch(() => []),
  ])

  const contractCompanyMap = new Map<string, string>()
  contracts.forEach((c) => contractCompanyMap.set(c.id, c.company))

  const ticketCompanyMap = new Map<string, string>()
  tickets.forEach((t: any) => {
    if (t.company) ticketCompanyMap.set(t.id, t.company)
  })

  const companyMap = new Map<string, { contractedSec: number; consumedSec: number }>()

  // Mesma regra do Comparativo de Horas: só período 'Ativo' de contrato 'Ativo'
  // de empresa 'Ativa' entra no consumível. Histórico permanece intacto.
  const activeContractIds = new Set(contracts.filter(isContractActive).map((c) => c.id))
  const activeCompanyIds = new Set(
    companies.filter((c) => (c.status || 'Ativo') === 'Ativo').map((c) => c.id),
  )

  periods.forEach((p) => {
    if (p.status !== 'Ativo') return
    if (!activeContractIds.has(p.contract)) return
    const companyId = contractCompanyMap.get(p.contract)
    if (!companyId || !activeCompanyIds.has(companyId)) return
    const entry = companyMap.get(companyId) || { contractedSec: 0, consumedSec: 0 }
    entry.contractedSec += parseDurationToSeconds(p.contracted_hours) ?? 0
    companyMap.set(companyId, entry)
  })

  interactions.forEach((i: any) => {
    const companyId = ticketCompanyMap.get(i.ticket)
    if (!companyId) return
    const entry = companyMap.get(companyId)
    if (!entry) return
    entry.consumedSec += Math.round((Number(i.duration_minutes) || 0) * 60)
  })

  const result: ClientHoursData[] = []
  companies.forEach((company) => {
    const data = companyMap.get(company.id)
    if (!data || data.contractedSec === 0) return
    const pct = (data.consumedSec / data.contractedSec) * 100
    result.push({
      company,
      contractedSeconds: data.contractedSec,
      consumedSeconds: data.consumedSec,
      percentage: pct,
    })
  })

  return result.sort((a, b) => b.percentage - a.percentage)
}

/**
 * 5. Metas do Dashboard Gerencial
 */
export async function fetchExecutiveGoalsData(): Promise<TvMetasData> {
  const [tickets, contracts, periods, technicalVisits, interactions] = await Promise.all([
    pb.collection('tickets').getFullList<TicketRecord>({
      expand: 'company,assigned_to',
    }),
    pb.collection('contracts').getFullList<any>({ filter: 'status = "Ativo"' }),
    pb.collection('contract_periods').getFullList<any>({ filter: 'status = "Ativo"' }),
    pb
      .collection('technical_visits')
      .getFullList<any>()
      .catch(() => []),
    pb
      .collection('ticket_interactions')
      .getFullList<any>({
        fields: 'id,ticket,duration_minutes,created',
      })
      .catch(() => []),
  ])

  const dashboardData: DashboardData = {
    tickets,
    visits: technicalVisits as any,
    contracts: contracts as any,
    periods: periods as any,
    users: [],
    categories: [],
    queues: [],
    interactions: interactions as any,
    companies: [],
    units: [],
  }

  const kpis = computeKpis(dashboardData)
  const slaByPriority = computeSlaByPriority(tickets)

  return {
    kpis,
    slaByPriority,
  }
}

/**
 * 6. Mudanças: abertas, em andamento, fechadas
 */
export async function fetchChangesSummary(
  period: TvPeriodId = DEFAULT_TV_PERIOD,
): Promise<ChangesSummary> {
  const changes = await getChanges(buildTvPeriodFilter(period))
  const byStatus: Record<string, number> = {}

  let open = 0
  let inProgress = 0
  let closed = 0

  changes.forEach((c: ChangeRecord) => {
    const st = c.status || 'Solicitada'
    byStatus[st] = (byStatus[st] || 0) + 1

    if (['Concluída', 'Cancelada', 'Recusada'].includes(st)) {
      closed += 1
    } else if (['Em Execução', 'Em Validação', 'Agendada', 'Em Planejamento'].includes(st)) {
      inProgress += 1
    } else {
      // Rascunho, Solicitada, Em Avaliação, Aguardando Aprovação, Aprovada, Reaberta
      open += 1
    }
  })

  return {
    open,
    inProgress,
    closed,
    total: changes.length,
    byStatus,
  }
}

/**
 * 7. Problemas: abertos, em teste de efetividade, concluídos
 */
export async function fetchProblemsSummary(
  period: TvPeriodId = DEFAULT_TV_PERIOD,
): Promise<ProblemsSummary> {
  const problems = await getProblems(buildTvPeriodFilter(period))
  const byStatus: Record<string, number> = {}

  let open = 0
  let inEffectiveness = 0
  let completed = 0

  problems.forEach((p: ProblemRecord) => {
    const st = p.status || 'Novo'
    byStatus[st] = (byStatus[st] || 0) + 1

    if (['Encerrado'].includes(st)) {
      completed += 1
    } else if (
      [
        'Em Análise de Efetividade',
        'Análise de Efetividade Pendente',
        'Avaliação Realizada',
        'Solução de Contorno Implantada',
      ].includes(st)
    ) {
      inEffectiveness += 1
    } else {
      // Novo, Em Investigação, Causa Identificada, Solução de Contorno Planejada, Reaberto, Plano de Solução Definitiva
      open += 1
    }
  })

  return {
    open,
    inEffectiveness,
    completed,
    total: problems.length,
    byStatus,
  }
}
