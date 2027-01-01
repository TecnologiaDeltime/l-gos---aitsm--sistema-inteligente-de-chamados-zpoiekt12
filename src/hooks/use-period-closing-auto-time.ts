import { useEffect, useState } from 'react'
import pb from '@/lib/pocketbase/client'

const DEFAULT_TIME = '06:30'
const DEFAULT_DAY_START = 1
const DEFAULT_DAY_END = 3
const SYSTEM_SETTINGS_COLLECTION = 'system_settings'

export interface PeriodClosingAutoConfig {
  time: string // "HH:MM"
  dayStart: number // 1–28
  dayEnd: number // 1–28
  recordId: string
}

/** Valida o dia da janela (1–28) e devolve o número, ou null se inválido. */
export function parsePeriodClosingAutoDay(raw: unknown): number | null {
  const n =
    typeof raw === 'number'
      ? raw
      : parseInt(
          String(raw ?? '')
            .trim()
            .replace(/\D/g, ''),
          10,
        )
  if (Number.isNaN(n) || n < 1 || n > 28) return null
  return n
}

function readConfig(rec: Record<string, unknown> | null | undefined): PeriodClosingAutoConfig {
  const rawTime = String(rec?.period_closing_auto_time ?? '').trim()
  const time = /^\d{1,2}:\d{2}$/.test(rawTime) ? rawTime : DEFAULT_TIME
  const dayStart =
    parsePeriodClosingAutoDay(rec?.period_closing_auto_day_start) ?? DEFAULT_DAY_START
  const dayEnd = parsePeriodClosingAutoDay(rec?.period_closing_auto_day_end) ?? DEFAULT_DAY_END
  return { time, dayStart, dayEnd, recordId: String(rec?.id ?? '') }
}

/**
 * Lê horário e janela de dias do disparo automático do Fechamento de Período
 * (system_settings, registro global key="global").
 */
export async function getPeriodClosingAutoTime(): Promise<PeriodClosingAutoConfig> {
  const rec = await pb
    .collection(SYSTEM_SETTINGS_COLLECTION)
    .getFirstListItem('key = "global"', { requestKey: null })
  return readConfig(rec)
}

/**
 * Salva horário e janela de dias do disparo automático do Fechamento de
 * Período. Valida "HH:MM" (0–23h / 0–59min) e a janela de dias (1–28,
 * início ≤ fim) antes de gravar.
 */
export async function savePeriodClosingAutoTime(
  value: string,
  dayStart: number,
  dayEnd: number,
): Promise<PeriodClosingAutoConfig> {
  const trimmed = value.trim()
  const m = trimmed.match(/^(\d{1,2}):(\d{2})$/)
  if (!m) throw new Error('Formato inválido. Use HH:MM.')

  const h = parseInt(m[1], 10)
  const min = parseInt(m[2], 10)
  if (h < 0 || h > 23 || min < 0 || min > 59) {
    throw new Error('Horário fora do intervalo (0–23h, 0–59min).')
  }
  if (dayStart < 1 || dayStart > 28 || dayEnd < 1 || dayEnd > 28) {
    throw new Error('Dias da janela fora do intervalo (1–28).')
  }
  if (dayStart > dayEnd) {
    throw new Error('O dia inicial da janela não pode ser maior que o dia final.')
  }

  const normalized = `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`
  const current = await getPeriodClosingAutoTime()
  if (!current.recordId) throw new Error('Registro de configurações não encontrado.')

  await pb.collection(SYSTEM_SETTINGS_COLLECTION).update(current.recordId, {
    period_closing_auto_time: normalized,
    period_closing_auto_day_start: dayStart,
    period_closing_auto_day_end: dayEnd,
  })

  return { time: normalized, dayStart, dayEnd, recordId: current.recordId }
}

/**
 * Estado reativo da configuração do disparo automático — carrega uma vez ao
 * montar.
 */
export function usePeriodClosingAutoTime() {
  const [time, setTime] = useState<string>(DEFAULT_TIME)
  const [dayStart, setDayStart] = useState<number>(DEFAULT_DAY_START)
  const [dayEnd, setDayEnd] = useState<number>(DEFAULT_DAY_END)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    getPeriodClosingAutoTime()
      .then((r) => {
        if (alive) {
          setTime(r.time)
          setDayStart(r.dayStart)
          setDayEnd(r.dayEnd)
        }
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

  return { time, setTime, dayStart, setDayStart, dayEnd, setDayEnd, loading, error }
}

export const PERIOD_CLOSING_DEFAULT_TIME = DEFAULT_TIME
export const PERIOD_CLOSING_DEFAULT_DAY_START = DEFAULT_DAY_START
export const PERIOD_CLOSING_DEFAULT_DAY_END = DEFAULT_DAY_END
