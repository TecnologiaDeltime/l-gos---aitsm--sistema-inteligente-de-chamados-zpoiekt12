import { useEffect, useMemo, useState } from 'react'
import { Loader2, RefreshCw } from 'lucide-react'
import pb from '@/lib/pocketbase/client'

const PER_PAGE = 250

export interface ClientRecord {
  id: string
  name: string
  active?: boolean
}

export interface ContractRecord {
  id: string
  company: string
  monthly_hours: number
  monthly_hour_limit: number
  accumulative_hours: boolean
  status: string
}

export interface CompanyContractHours {
  contractedHours: number
  hasContract: boolean
}

export interface MonthlyHours {
  [monthKey: string]: number
}

export interface CompanyHoursRow {
  companyId: string
  companyName: string
  contractNumber: string
  contractedHours: number
  usedHours: number
  balance: number
  hasContract: boolean
  monthly: MonthlyHours
}

const pad2 = (n: number) => String(n).padStart(2, '0')

export function monthKeyOf(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}`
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

export function buildMonthFilter(fromKey: string, toKey: string): string {
  const [fy, fm] = fromKey.split('-')
  const [ty, tm] = toKey.split('-')
  const lastDay = new Date(Number(ty), Number(tm), 0).getDate()
  return (
    `created >= "${fy}-${fm}-01 00:00:00.000Z" && ` +
    `created <= "${ty}-${tm}-${pad2(lastDay)} 23:59:59.999Z"`
  )
}

const num = (v: unknown): number => {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

export function useHoursComparisonReport() {
  const [clients, setClients] = useState<ClientRecord[]>([])
  const [contracts, setContracts] = useState<ContractRecord[]>([])
  const [usedSecondsByCompany, setUsedSecondsByCompany] = useState<Map<string, number>>(new Map())
  const [usedSecondsByCompanyMonth, setUsedSecondsByCompanyMonth] = useState<
    Map<string, Map<string, number>>
  >(new Map())
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const load = async () => {
    setLoading(true)
    setError(null)
    const months = last12MonthKeys()
    const fromKey = months[0]
    const toKey = months[months.length - 1]

    // Cada bloco é tolerante a falha: um bloco que quebra não derruba a página.
    try {
      const cl = await pb.collection('companies').getFullList<ClientRecord>({
        filter: 'id != ""',
        sort: 'name',
        $autoCancel: pb.autoCancellation(false),
      } as never)
      setClients(cl)
    } catch (err) {
      console.error('Erro ao carregar clientes', err)
      setError('Não foi possível carregar a lista de clientes.')
    }

    try {
      const ct = await pb.collection('contracts').getFullList<ContractRecord>({
        filter: 'id != ""',
        $autoCancel: pb.autoCancellation(false),
      } as never)
      setContracts(ct)
    } catch (err) {
      console.error('Erro ao carregar contratos', err)
    }

    // Horas utilizadas: soma de operator_worked_seconds dos chamados por empresa,
    // agrupada por mês de criação do chamado. Chamados excluídos não existem mais
    // na coleção (A0_ticket_delete apaga de verdade), logo não são contabilizados.
    const byCompany = new Map<string, number>()
    const byCompanyMonth = new Map<string, Map<string, number>>()
    try {
      const tickets = await pb.collection('tickets').getFullList<{
        id: string
        company: string
        created: string
        operator_worked_seconds: number
      }>({
        filter: 'operator_worked_seconds > 0 && ' + buildMonthFilter(fromKey, toKey),
        sort: '-created',
        batch: 100,
        $autoCancel: pb.autoCancellation(false),
      } as never)
      for (const t of tickets) {
        if (!t.company) continue
        const seconds = num(t.operator_worked_seconds)
        if (seconds <= 0) continue
        const mk = (t.created || '').slice(0, 7)
        byCompany.set(t.company, (byCompany.get(t.company) || 0) + seconds)
        if (!byCompanyMonth.has(t.company)) byCompanyMonth.set(t.company, new Map())
        const inner = byCompanyMonth.get(t.company)!
        inner.set(mk, (inner.get(mk) || 0) + seconds)
      }
    } catch (err) {
      console.error('Erro ao somar horas utilizadas', err)
      setError((prev) => prev ?? 'Não foi possível somar as horas utilizadas.')
    }

    setUsedSecondsByCompany(byCompany)
    setUsedSecondsByCompanyMonth(byCompanyMonth)
    setLoading(false)
  }

  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const contractedHoursByCompany = useMemo(() => {
    const map = new Map<string, CompanyContractHours>()
    for (const c of contracts) {
      const monthly = num(c.monthly_hours) || num(c.monthly_hour_limit)
      if (monthly <= 0) continue
      const prev = map.get(c.company)
      map.set(c.company, {
        contractedHours: (prev?.contractedHours || 0) + monthly,
        hasContract: true,
      })
    }
    return map
  }, [contracts])

  const rows = useMemo<CompanyHoursRow[]>(() => {
    return clients.map((cl) => {
      const contractInfo = contractedHoursByCompany.get(cl.id)
      const contractedHours = contractInfo?.contractedHours ?? 0
      const usedSeconds = usedSecondsByCompany.get(cl.id) || 0
      const usedHours = usedSeconds / 3600
      const monthly: MonthlyHours = {}
      const inner = usedSecondsByCompanyMonth.get(cl.id)
      if (inner) {
        for (const [mk, sec] of inner) monthly[mk] = sec / 3600
      }
      return {
        companyId: cl.id,
        companyName: cl.name,
        contractNumber: '',
        contractedHours,
        usedHours,
        balance: contractedHours - usedHours,
        hasContract: !!contractInfo,
        monthly,
      }
    })
  }, [clients, contractedHoursByCompany, usedSecondsByCompany, usedSecondsByCompanyMonth])

  const months = useMemo(() => last12MonthKeys(), [])

  return { rows, months, loading, error, reload: load }
}
