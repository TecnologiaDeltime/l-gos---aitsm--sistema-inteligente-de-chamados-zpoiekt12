import { ArrowDownRight, ArrowRight, ArrowUpRight } from 'lucide-react'
import { formatHoursToHHMMSS } from '@/lib/duration'

/** Tipos compartilhados dos cards de comparação de três períodos. */
export type Trend = 'up' | 'down' | 'flat'

/** Horas (float) → hh:mm:ss para exibição em TV. */
export function fmtHours(v: number): string {
  return formatHoursToHHMMSS(Math.max(0, Math.round(Math.abs(v) * 3600)))
}

/** "2025-11-01" → "01/11/2025" para rótulos legíveis em TV. */
export function fmtDate(ymd?: string | null): string {
  if (!ymd || !/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return '—'
  const [y, m, d] = ymd.split('-')
  return `${d}/${m}/${y}`
}

/** Nome curto do cliente para o eixo Y da TV. */
export function shortName(name: string): string {
  return name.length > 26 ? `${name.slice(0, 25)}…` : name
}

/** Seta + cor de acordo com a semântica existente: ↑ vermelho, ↓ verde, → cinza. */
export function trendTone(trend: Trend): { icon: typeof ArrowRight; textClass: string } {
  if (trend === 'up') return { icon: ArrowUpRight, textClass: 'text-red-500' }
  if (trend === 'down') return { icon: ArrowDownRight, textClass: 'text-emerald-400' }
  return { icon: ArrowRight, textClass: 'text-slate-300' }
}

/** % de variação com uma casa, vírgula decimal e sinal. */
export function fmtPct(pct: number): string {
  return `${pct > 0 ? '+' : ''}${pct.toFixed(1).replace('.', ',').replace(',0', '')}%`
}
