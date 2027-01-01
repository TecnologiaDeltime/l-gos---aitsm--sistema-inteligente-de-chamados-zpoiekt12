import { useEffect, useState } from 'react'
import pb from '@/lib/pocketbase/client'

const DEFAULT_TIME = '06:30'
const SYSTEM_SETTINGS_COLLECTION = 'system_settings'

export interface PeriodClosingAutoTime {
  value: string // "HH:MM"
  recordId: string
}

/**
 * Lê o horário do disparo automático do Fechamento de Período
 * (system_settings.period_closing_auto_time, registro global key="global").
 */
export async function getPeriodClosingAutoTime(): Promise<PeriodClosingAutoTime> {
  const rec = await pb
    .collection(SYSTEM_SETTINGS_COLLECTION)
    .getFirstListItem('key = "global"', { requestKey: null })

  const raw = String(rec?.period_closing_auto_time ?? '').trim()
  const value = /^\d{1,2}:\d{2}$/.test(raw) ? raw : DEFAULT_TIME

  return { value, recordId: rec?.id ?? '' }
}

/**
 * Salva o horário do disparo automático do Fechamento de Período.
 * Valida o formato "HH:MM" e os limites 0–23 / 0–59 antes de gravar.
 */
export async function savePeriodClosingAutoTime(value: string): Promise<PeriodClosingAutoTime> {
  const trimmed = value.trim()
  const m = trimmed.match(/^(\d{1,2}):(\d{2})$/)
  if (!m) throw new Error('Formato inválido. Use HH:MM.')

  const h = parseInt(m[1], 10)
  const min = parseInt(m[2], 10)
  if (h < 0 || h > 23 || min < 0 || min > 59) {
    throw new Error('Horário fora do intervalo (0–23h, 0–59min).')
  }

  const normalized = `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`
  const current = await getPeriodClosingAutoTime()
  if (!current.recordId) throw new Error('Registro de configurações não encontrado.')

  await pb.collection(SYSTEM_SETTINGS_COLLECTION).update(current.recordId, {
    period_closing_auto_time: normalized,
  })

  return { value: normalized, recordId: current.recordId }
}

/**
 * Estado reativo do horário do disparo automático — carrega uma vez ao montar.
 */
export function usePeriodClosingAutoTime() {
  const [time, setTime] = useState<string>(DEFAULT_TIME)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    getPeriodClosingAutoTime()
      .then((r) => {
        if (alive) setTime(r.value)
      })
      .catch((e) => {
        if (alive) setError(String(e?.message ?? e))
      })
      .finally(() => {
        if (alive) setLoading(false)
      })
    return () => {
      alive = false
    }
  }, [])

  return { time, setTime, loading, error }
}

export const PERIOD_CLOSING_DEFAULT_TIME = DEFAULT_TIME
