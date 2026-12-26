import { ArrowDownRight, ArrowRight, ArrowUpRight } from 'lucide-react'
import type { HoursComparisonDateRange } from '@/services/hours-comparison-report'
import { fmtHours, fmtDate, fmtPct, type Trend } from './tv-hours-format'

interface PeriodWindow {
  /** Rótulo principal do período (ex. "Período atual (12m)"). */
  label: string
  /** Intervalo de datas do período, para a linha de rodapé do card. */
  range: HoursComparisonDateRange | null
  /** Horas utilizadas no período (null = sem base de comparação). */
  used?: number | null
}

interface VariationStep {
  /** Rótulo do card de variação (ex. "Atual ↔ 1º anterior"). */
  label: string
  /** Diferença em horas: valor do passo mais recente − base. */
  delta: number | null
  /** % sobre a base (null quando a base é 0 ou faltante). */
  pct: number | null
  /** Base para a legenda ("base: hh:mm:ss"); null = sem base. */
  base: number | null
}

interface TvHoursPeriodComparisonCardsProps {
  current: PeriodWindow
  previous: PeriodWindow & { used: number | null }
  previous2: PeriodWindow & { used: number | null }
  steps: [VariationStep, VariationStep]
}

/**
 * Faixa de cards que compara TRÊS períodos no painel de horas do Modo TV:
 * total atual, os dois anteriores imediatos (cada um com a mesma duração do
 * recorte) e as duas variações passo a passo (atual↔1º e 1º↔2º). Sem base de
 * comparação em um passo ⇒ "—" com a legenda "sem base de comparação".
 */
export function TvHoursPeriodComparisonCards({
  current,
  previous,
  previous2,
  steps,
}: TvHoursPeriodComparisonCardsProps) {
  const renderVariation = (s: VariationStep) => {
    if (s.delta === null) {
      return (
        <>
          <p
            className="font-mono text-2xl font-black text-white/40"
            aria-label="Sem base de comparação"
          >
            —
          </p>
          <p className="mt-0.5 text-xs font-bold text-white/45">sem base de comparação</p>
        </>
      )
    }
    const trend: Trend = s.delta === 0 ? 'flat' : s.delta > 0 ? 'up' : 'down'
    const Icon = trend === 'up' ? ArrowUpRight : trend === 'down' ? ArrowDownRight : ArrowRight
    const tone =
      trend === 'up' ? 'text-red-500' : trend === 'down' ? 'text-emerald-400' : 'text-slate-300'
    const toneSoft =
      trend === 'up' ? 'text-red-400' : trend === 'down' ? 'text-emerald-400' : 'text-slate-300'
    return (
      <>
        <div className="flex items-baseline gap-2">
          <p className={`flex items-center gap-1 font-mono text-2xl font-black ${tone}`}>
            <Icon className="h-6 w-6 shrink-0" aria-hidden="true" />
            {trend === 'down' ? '−' : trend === 'up' ? '+' : ''}
            {fmtHours(s.delta)}
          </p>
          {s.pct !== null && (
            <p className={`font-mono text-lg font-black ${toneSoft}`}>{fmtPct(s.pct)}</p>
          )}
        </div>
        <p className="mt-0.5 text-xs font-bold text-white/45">
          base: {s.base !== null ? fmtHours(s.base) : '—'}
        </p>
      </>
    )
  }

  const windowLine = (range: HoursComparisonDateRange | null) =>
    range ? `${fmtDate(range.start)} – ${fmtDate(range.end)}` : '—'

  return (
    <div className="grid shrink-0 grid-cols-2 gap-4 xl:grid-cols-3">
      {/* Card 1: total do período atual */}
      <div className="rounded-xl border border-white/10 bg-[#17181C] px-4 py-3">
        <p className="text-sm font-bold uppercase tracking-wider text-white/60">{current.label}</p>
        <p className="font-mono text-2xl font-black text-[#FCD34D]">
          {current.used != null ? fmtHours(current.used) : '—'}
        </p>
        <p className="mt-0.5 text-xs font-bold text-white/45">{windowLine(current.range)}</p>
      </div>
      {/* Card 2: 1º período anterior */}
      <div className="rounded-xl border border-white/10 bg-[#17181C] px-4 py-3">
        <p className="text-sm font-bold uppercase tracking-wider text-white/60">{previous.label}</p>
        {previous.used === null ? (
          <p
            className="font-mono text-2xl font-black text-white/40"
            aria-label="Sem base de comparação"
          >
            —
          </p>
        ) : (
          <p className="font-mono text-2xl font-black text-slate-300">{fmtHours(previous.used)}</p>
        )}
        <p className="mt-0.5 text-xs font-bold text-white/45">{windowLine(previous.range)}</p>
      </div>
      {/* Card 3: 2º período anterior */}
      <div className="rounded-xl border border-white/10 bg-[#17181C] px-4 py-3">
        <p className="text-sm font-bold uppercase tracking-wider text-white/60">
          {previous2.label}
        </p>
        {previous2.used === null ? (
          <p
            className="font-mono text-2xl font-black text-white/40"
            aria-label="Sem base de comparação"
          >
            —
          </p>
        ) : (
          <p className="font-mono text-2xl font-black text-slate-300">{fmtHours(previous2.used)}</p>
        )}
        <p className="mt-0.5 text-xs font-bold text-white/45">{windowLine(previous2.range)}</p>
      </div>
      {/* Card 4: variação atual ↔ 1º anterior */}
      <div className="rounded-xl border border-white/10 bg-[#17181C] px-4 py-3">
        <p className="text-sm font-bold uppercase tracking-wider text-white/60">{steps[0].label}</p>
        {renderVariation(steps[0])}
      </div>
      {/* Card 5: variação 1º anterior ↔ 2º anterior */}
      <div className="rounded-xl border border-white/10 bg-[#17181C] px-4 py-3">
        <p className="text-sm font-bold uppercase tracking-wider text-white/60">{steps[1].label}</p>
        {renderVariation(steps[1])}
      </div>
    </div>
  )
}
