import { useEffect, useState } from 'react'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import {
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  CalendarClock,
  Hourglass,
} from 'lucide-react'
import {
  isValidYmdDate,
  type CompanyHoursRow,
  type HoursComparisonReport,
  type HoursComparisonDateRange,
} from '@/services/hours-comparison-report'
import { TV_HOURS_CHART_MONTH_OPTIONS, type TvHoursChartRange } from '@/services/tv-mode'
import { TvHoursPeriodComparisonCards } from './TvHoursPeriodComparisonCards'
import { fmtHours, fmtDate, shortName, trendTone, fmtPct } from './tv-hours-format'

interface TvContractHoursChartDashboardProps {
  data: HoursComparisonReport | null
  loading?: boolean
  /** Recorte em meses do relatório (3, 6 ou 12) — usado no modo "months". */
  months: number
  /** Modo do recorte: meses fechados ou intervalo de datas personalizado. */
  mode: TvHoursChartRange['mode']
  /** Datas do recorte personalizado ("YYYY-MM-DD"), presentes quando mode='custom'. */
  customStart?: string
  customEnd?: string
  onMonthsChange: (months: number) => void
  /** Aplica um intervalo personalizado válido (chamado só com início <= fim). */
  onCustomRangeChange: (range: HoursComparisonDateRange) => void
}

/** Quantidade máxima de clientes exibidos no gráfico (mantém legível em TV). */
const TOP_N = 8

interface ChartRow {
  name: string
  contratada: number
  utilizada: number
  prev: number
  prev2: number
  over: boolean
}

/**
 * Dados do gráfico: por cliente, contratada + utilizada no recorte atual E
 * utilizada nos dois períodos anteriores (mesma duração), para as três barras.
 */
function buildChartData(
  rows: CompanyHoursRow[],
  prevByCompany: Map<string, number | null>,
  prev2ByCompany: Map<string, number | null>,
): ChartRow[] {
  return rows
    .filter((r) => r.contractedHours > 0 || r.usedHours > 0)
    .sort((a, b) => b.usedHours - a.usedHours)
    .slice(0, TOP_N)
    .map((r) => ({
      name: shortName(r.companyName),
      contratada: r.contractedHours,
      utilizada: r.usedHours,
      prev: prevByCompany.get(r.companyId) ?? 0,
      prev2: prev2ByCompany.get(r.companyId) ?? 0,
      over: r.overContract,
    }))
}

/**
 * Rótulo legível do recorte em uso: "3m", "6m", "12m" ou o intervalo de datas
 * personalizado ("01/11/2025 – 15/12/2025").
 */
function rangeLabel(start?: string | null, end?: string | null): string {
  return `${fmtDate(start)} – ${fmtDate(end)}`
}

/** Date → "YYYY-MM-DD" (local, sem UTC). */
function toYmdLocal(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

export function TvContractHoursChartDashboard({
  data,
  loading,
  months,
  mode,
  customStart,
  customEnd,
  onMonthsChange,
  onCustomRangeChange,
}: TvContractHoursChartDashboardProps) {
  const isCustom = mode === 'custom'

  // Estado local dos campos de data: permite digitar sem "piscar" de volta
  // enquanto o intervalo ainda está incompleto/inválido. Sincroniza quando a
  // preferência persistida muda (painel ↔ modal de configuração).
  const [localStart, setLocalStart] = useState(customStart ?? '')
  const [localEnd, setLocalEnd] = useState(customEnd ?? '')
  useEffect(() => {
    setLocalStart(customStart ?? '')
    setLocalEnd(customEnd ?? '')
  }, [customStart, customEnd])

  const invalidRange =
    !!localStart && !!localEnd && isValidYmdDate(localStart) && isValidYmdDate(localEnd)
      ? localStart > localEnd
      : false

  const applyDate = (nextStart: string, nextEnd: string) => {
    setLocalStart(nextStart)
    setLocalEnd(nextEnd)
    if (isValidYmdDate(nextStart) && isValidYmdDate(nextEnd) && nextStart <= nextEnd) {
      onCustomRangeChange({ start: nextStart, end: nextEnd })
    }
  }

  if (loading && !data) {
    return (
      <div className="flex h-full items-center justify-center">
        <div className="h-16 w-16 animate-spin rounded-full border-4 border-[#D97706] border-t-transparent" />
      </div>
    )
  }

  const rows = data?.rows ?? []
  const hasData = rows.some((r) => r.contractedHours > 0 || r.usedHours > 0)

  // Totais consideram TODOS os clientes (não só o top do gráfico)
  const totalContracted = rows.reduce((acc, r) => acc + r.contractedHours, 0)
  const totalUsed = rows.reduce((acc, r) => acc + r.usedHours, 0)
  const totalBalance = totalContracted - totalUsed

  // Comparação de TRÊS períodos: o recorte atual e os DOIS anteriores imediatos
  // (cada um com a mesma duração do recorte). Null = sem base de comparação.
  const prevUsed = data?.previousPeriodUsedHours ?? null
  const prev2Used = data?.previousPeriodUsedHours2 ?? null
  // Janelas exatas de cada período, vindas do motor.
  const currentRange = data?.currentPeriodRange ?? null
  const prevRange1 = data?.previousPeriodRange ?? null
  const prevRange2 = data?.previousPeriodRange2 ?? null

  // Variações passo a passo (atual↔1º anterior, 1º anterior↔2º anterior).
  const delta = prevUsed === null ? null : totalUsed - prevUsed
  const delta2 = prevUsed === null || prev2Used === null ? null : prevUsed - prev2Used
  const deltaPct =
    prevUsed !== null && prevUsed > 0 ? ((totalUsed - prevUsed) / prevUsed) * 100 : null
  const deltaPct2 =
    prev2Used !== null && prev2Used > 0 ? ((prevUsed - prev2Used) / prev2Used) * 100 : null
  const trend: 'up' | 'down' | 'flat' =
    delta === null || delta === 0 ? 'flat' : delta > 0 ? 'up' : 'down'
  const trend2: 'up' | 'down' | 'flat' =
    delta2 === null || delta2 === 0 ? 'flat' : delta2 > 0 ? 'up' : 'down'

  const step1 = {
    label: isCustom ? 'Atual ↔ 1º anterior' : `Atual ↔ ${months}m anteriores`,
    delta,
    pct: deltaPct,
    base: prevUsed,
  }
  const step2 = {
    label: isCustom ? '1º anterior ↔ 2º anterior' : `${months}m anteriores ↔ 2 anteriores`,
    delta: delta2,
    pct: deltaPct2,
    base: prev2Used,
  }

  // Textos que refletem o recorte em uso (meses fechados ou personalizado)
  const subtitle = isCustom
    ? `Franquia ativa por cliente × horas utilizadas no intervalo ${rangeLabel(customStart, customEnd)} — comparados 3 períodos`
    : `Franquia ativa por cliente × horas utilizadas nos últimos ${months} meses — comparados 3 períodos`
  const usedCardLabel = isCustom ? 'Total utilizado (período)' : `Total utilizado (${months}m)`
  const currentWindow = isCustom
    ? { label: usedCardLabel, range: currentRange, used: totalUsed }
    : {
        label: usedCardLabel,
        range: currentRange,
        used: totalUsed,
      }
  const prevWindow = {
    label: isCustom ? '1º período anterior' : `Utilizado nos ${months}m anteriores`,
    range: prevRange1,
    used: prevUsed,
  }
  const prev2Window = {
    label: isCustom ? '2º período anterior' : `Utilizado nos ${months}m anteriores (2º)`,
    range: prevRange2,
    used: prev2Used,
  }
  const emptyText = isCustom
    ? 'Nenhum contrato de horas ativo com consumo no intervalo selecionado'
    : `Nenhum contrato de horas ativo com consumo nos últimos ${months} meses`
  const footerNote = isCustom
    ? `Recorte personalizado: ${rangeLabel(customStart, customEnd)}`
    : `Recorte de ${months} meses`

  // Para o gráfico: horas por cliente dos períodos anteriores. O motor não
  // devolve breakdown por cliente dos períodos anteriores — os cards acima
  // comparam totais; o gráfico de barras permanece por cliente do recorte ATUAL.
  const chartData = buildChartData(rows, new Map(), new Map())

  return (
    <div className="flex h-full flex-col gap-5">
      {/* Cabeçalho com título, legenda e totais */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border-2 border-[#D97706]/50 bg-[#17181C] p-5">
        <div>
          <h2 className="text-4xl font-black tracking-tight text-[#FCD34D] lg:text-5xl">
            Horas Contratadas vs. Utilizadas
          </h2>
          <p className="mt-1 text-lg text-white/70">{subtitle}</p>
        </div>

        {/* Seletor de recorte: meses fechados ou intervalo personalizado —
            persistido nas preferências do Modo TV */}
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-[#D97706]/40 bg-black/40 px-3 py-2">
          <CalendarClock className="h-5 w-5 shrink-0 text-[#D97706]" aria-hidden="true" />
          <div
            role="group"
            aria-label="Período do gráfico de horas"
            className="flex items-center gap-1"
          >
            {TV_HOURS_CHART_MONTH_OPTIONS.map((m) => {
              const active = !isCustom && months === m
              return (
                <button
                  key={m}
                  type="button"
                  aria-pressed={active}
                  aria-label={`Período de ${m} meses`}
                  onClick={() => onMonthsChange(m)}
                  className={`min-w-[3.5rem] rounded-md px-3 py-1.5 text-lg font-black transition-colors motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FCD34D] ${
                    active
                      ? 'bg-[#FCD34D] text-[#17181C]'
                      : 'text-[#FCD34D]/80 hover:bg-[#FCD34D]/10 hover:text-[#FCD34D]'
                  }`}
                >
                  {m}m
                </button>
              )
            })}
            <button
              type="button"
              aria-pressed={isCustom}
              aria-label="Período personalizado de datas"
              onClick={() => {
                if (isCustom) return
                if (
                  isValidYmdDate(customStart ?? '') &&
                  isValidYmdDate(customEnd ?? '') &&
                  (customStart as string) <= (customEnd as string)
                ) {
                  // Já existe intervalo salvo: apenas reativa o modo personalizado.
                  onCustomRangeChange({ start: customStart as string, end: customEnd as string })
                  return
                }
                // Sem intervalo salvo: semeia os últimos 30 dias (incluindo hoje).
                const end = new Date()
                const start = new Date(end)
                start.setDate(start.getDate() - 29)
                onCustomRangeChange({ start: toYmdLocal(start), end: toYmdLocal(end) })
              }}
              className={`min-w-[7.5rem] rounded-md px-3 py-1.5 text-lg font-black transition-colors motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FCD34D] ${
                isCustom
                  ? 'bg-[#FCD34D] text-[#17181C]'
                  : 'text-[#FCD34D]/80 hover:bg-[#FCD34D]/10 hover:text-[#FCD34D]'
              }`}
            >
              Personalizado
            </button>
          </div>

          {/* Campos de data do período personalizado (visíveis no modo custom) */}
          {isCustom && (
            <div className="flex items-center gap-2">
              <Input
                type="date"
                value={localStart}
                max={localEnd || undefined}
                onChange={(e) => applyDate(e.target.value, localEnd)}
                aria-label="Data inicial do período personalizado"
                className={`h-9 w-[9.5rem] bg-black/60 border-[#D97706]/50 text-[#FCD34D] font-bold text-base [color-scheme:dark] ${
                  invalidRange ? 'border-red-500' : ''
                }`}
              />
              <span className="text-lg font-black text-white/50" aria-hidden="true">
                –
              </span>
              <Input
                type="date"
                value={localEnd}
                min={localStart || undefined}
                onChange={(e) => applyDate(localStart, e.target.value)}
                aria-label="Data final do período personalizado"
                className={`h-9 w-[9.5rem] bg-black/60 border-[#D97706]/50 text-[#FCD34D] font-bold text-base [color-scheme:dark] ${
                  invalidRange ? 'border-red-500' : ''
                }`}
              />
            </div>
          )}
        </div>

        <div className="flex w-full flex-wrap items-center gap-6">
          <div className="flex items-center gap-2 text-lg font-bold text-white">
            <span className="h-4 w-4 rounded-full bg-slate-500" />
            <span>Contratada</span>
          </div>
          <div className="flex items-center gap-2 text-lg font-bold text-white">
            <span className="h-4 w-4 rounded-full bg-[#FCD34D]" />
            <span>Utilizada</span>
          </div>
          <div className="flex items-center gap-2 text-lg font-bold text-white">
            <span className="h-4 w-4 rounded-full bg-red-600" />
            <span>Franquia estourada</span>
          </div>
        </div>
      </div>

      {/* Faixa de comparação de TRÊS períodos: total atual + os dois anteriores
          imediatos + as duas variações passo a passo */}
      <TvHoursPeriodComparisonCards
        current={currentWindow}
        previous={prevWindow}
        previous2={prev2Window}
        steps={[step1, step2]}
      />

      {/* Gráfico de barras horizontais por cliente (recorte atual) */}
      <Card className="min-h-0 flex-1 border border-white/10 bg-[#17181C] p-4 text-white">
        {!hasData ? (
          <div className="flex h-full flex-col items-center justify-center text-white/70">
            <Hourglass className="mb-4 h-16 w-16 text-[#D97706]" />
            <p className="text-3xl font-black">Sem dados de horas contratadas ou utilizadas</p>
            <p className="mt-2 text-lg text-white/50">{emptyText}</p>
          </div>
        ) : (
          <div className="h-full w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={chartData}
                layout="vertical"
                margin={{ top: 8, right: 110, bottom: 4, left: 8 }}
                barCategoryGap="26%"
              >
                <CartesianGrid
                  horizontal={false}
                  stroke="rgba(255,255,255,0.08)"
                  strokeDasharray="4 4"
                />
                <XAxis
                  type="number"
                  tick={{ fill: '#94a3b8', fontSize: 14, fontWeight: 700 }}
                  axisLine={{ stroke: 'rgba(255,255,255,0.2)' }}
                  tickLine={false}
                  tickFormatter={(v: number) => `${Math.round(v)}h`}
                />
                <YAxis
                  type="category"
                  dataKey="name"
                  width={210}
                  tick={{ fill: '#e2e8f0', fontSize: 15, fontWeight: 700 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  cursor={{ fill: 'rgba(251,191,36,0.08)' }}
                  contentStyle={{
                    backgroundColor: '#0c0d10',
                    border: '1px solid rgba(217,119,6,0.5)',
                    borderRadius: 12,
                    color: '#fff',
                    fontSize: 14,
                  }}
                  labelStyle={{ color: '#FCD34D', fontWeight: 800 }}
                  formatter={(value: number, name: string) => [fmtHours(value), name]}
                />
                <Bar
                  dataKey="contratada"
                  name="Contratada"
                  fill="#64748b"
                  barSize={14}
                  radius={[0, 4, 4, 0]}
                >
                  <LabelList
                    dataKey="contratada"
                    position="right"
                    formatter={(v: number) => fmtHours(v)}
                    style={{ fill: '#94a3b8', fontSize: 12, fontWeight: 700 }}
                  />
                </Bar>
                <Bar dataKey="utilizada" name="Utilizada" barSize={14} radius={[0, 4, 4, 0]}>
                  {chartData.map((row) => (
                    <Cell key={row.name} fill={row.over ? '#dc2626' : '#FCD34D'} />
                  ))}
                  <LabelList
                    dataKey="utilizada"
                    position="right"
                    formatter={(v: number) => fmtHours(v)}
                    style={{ fill: '#e2e8f0', fontSize: 12, fontWeight: 800 }}
                  />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </Card>

      {/* Nota de recorte */}
      <div className="flex shrink-0 items-center gap-2 text-sm text-white/50">
        <BarChart3 className="h-4 w-4 text-[#D97706]" />
        <span>
          {footerNote} · exibindo os {TOP_N} clientes com maior consumo · valores em hh:mm:ss ·
          franquia = soma dos períodos ativos de contratos ativos
        </span>
      </div>
    </div>
  )
}
