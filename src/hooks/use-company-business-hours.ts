import { useEffect, useState } from 'react'
import { getCompanySettings } from '@/services/company-settings'
import { DEFAULT_BUSINESS_HOURS, type BusinessHoursWeek } from '@/lib/business-hours'

interface CompanyBusinessHoursState {
  /** Janela de expediente (mesma do backend); null enquanto carrega. */
  week: BusinessHoursWeek
  holidays: { date: string; name: string }[] | null
  /** true quando ainda não carregou (exibe fallback em tempo corrido). */
  loading: boolean
}

/**
 * Expediente da empresa compartilhado: faz UM fetch de company_settings e
 * reusa entre todos os componentes (ficha, fila, kanban) via cache em módulo
 * + broadcast para instâncias já montadas. Evita fetch por linha da tabela.
 */
let cache: CompanyBusinessHoursState | null = null
let inflight: Promise<void> | null = null
const listeners = new Set<() => void>()

function broadcast() {
  for (const fn of listeners) fn()
}

async function load() {
  if (inflight) return inflight
  inflight = (async () => {
    try {
      const settings = await getCompanySettings()
      cache = {
        week: settings?.business_hours || DEFAULT_BUSINESS_HOURS,
        holidays: settings?.holidays || null,
        loading: false,
      }
    } catch {
      cache = { week: DEFAULT_BUSINESS_HOURS, holidays: null, loading: false }
    }
    broadcast()
  })()
  return inflight
}

export function useCompanyBusinessHours(): CompanyBusinessHoursState {
  const [state, setState] = useState<CompanyBusinessHoursState>(
    () => cache || { week: null, holidays: null, loading: true },
  )

  useEffect(() => {
    const listener = () => setState(cache || { week: null, holidays: null, loading: true })
    listeners.add(listener)
    if (!cache) void load()
    else setState(cache)
    return () => {
      listeners.delete(listener)
    }
  }, [])

  return state
}
