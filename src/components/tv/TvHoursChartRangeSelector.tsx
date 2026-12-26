import { useEffect, useState } from 'react'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { BarChart3 } from 'lucide-react'
import { TV_HOURS_CHART_MONTH_OPTIONS, type TvHoursChartRange } from '@/services/tv-mode'
import { isValidYmdDate, type HoursComparisonDateRange } from '@/services/hours-comparison-report'

interface TvHoursChartRangeSelectorProps {
  /** Recorte atual do painel "Gráfico de Horas por Cliente". */
  range: TvHoursChartRange
  onMonthsChange: (months: number) => void
  /** Aplica um intervalo personalizado válido (chamado só com início <= fim). */
  onCustomRangeChange: (range: HoursComparisonDateRange) => void
}

/** Date → "YYYY-MM-DD" (local, sem UTC). */
function toYmd(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/**
 * Seletor do recorte do painel "Gráfico de Horas por Cliente" na tela de
 * configuração do Modo TV: 3/6/12 meses ou intervalo de datas personalizado.
 * Espelha a escolha feita no próprio painel (mesma preferência persistida).
 */
export function TvHoursChartRangeSelector({
  range,
  onMonthsChange,
  onCustomRangeChange,
}: TvHoursChartRangeSelectorProps) {
  const isCustom = range.mode === 'custom'

  // Estado local dos campos de data: permite digitar sem "piscar" de volta
  // enquanto o intervalo ainda está incompleto/inválido.
  const [localStart, setLocalStart] = useState(range.customStart ?? '')
  const [localEnd, setLocalEnd] = useState(range.customEnd ?? '')
  useEffect(() => {
    setLocalStart(range.customStart ?? '')
    setLocalEnd(range.customEnd ?? '')
  }, [range.customStart, range.customEnd])

  const invalidRange =
    !!localStart &&
    !!localEnd &&
    isValidYmdDate(localStart) &&
    isValidYmdDate(localEnd) &&
    localStart > localEnd

  const applyDate = (nextStart: string, nextEnd: string) => {
    setLocalStart(nextStart)
    setLocalEnd(nextEnd)
    if (isValidYmdDate(nextStart) && isValidYmdDate(nextEnd) && nextStart <= nextEnd) {
      onCustomRangeChange({ start: nextStart, end: nextEnd })
    }
  }

  const handleModeChange = (value: string) => {
    if (value === 'custom') {
      if (isCustom) return
      if (
        isValidYmdDate(range.customStart ?? '') &&
        isValidYmdDate(range.customEnd ?? '') &&
        (range.customStart as string) <= (range.customEnd as string)
      ) {
        // Já existe intervalo salvo: apenas reativa o modo personalizado.
        onCustomRangeChange({
          start: range.customStart as string,
          end: range.customEnd as string,
        })
      } else {
        // Sem intervalo salvo: semeia os últimos 30 dias (incluindo hoje).
        const end = new Date()
        const start = new Date(end)
        start.setDate(start.getDate() - 29)
        onCustomRangeChange({ start: toYmd(start), end: toYmd(end) })
      }
      return
    }
    const months = Number(value)
    if ((TV_HOURS_CHART_MONTH_OPTIONS as readonly number[]).includes(months)) onMonthsChange(months)
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-4">
        <div>
          <Label className="text-sm font-bold text-amber-300 flex items-center gap-2">
            <BarChart3 className="h-4 w-4 text-amber-400" />
            Período do Gráfico de Horas
          </Label>
          <p className="text-xs text-slate-400 mt-0.5">
            Recorte do painel &quot;Gráfico de Horas por Cliente&quot;
          </p>
        </div>
        <div className="w-44">
          <Select
            value={isCustom ? 'custom' : String(range.months)}
            onValueChange={handleModeChange}
          >
            <SelectTrigger className="bg-black/60 border-amber-500/40 text-amber-300 font-bold">
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="bg-[#17181C] border-amber-500/30 text-white">
              {TV_HOURS_CHART_MONTH_OPTIONS.map((m) => (
                <SelectItem
                  key={m}
                  value={String(m)}
                  className="text-white hover:bg-amber-500/20 focus:bg-amber-500/20 focus:text-amber-200"
                >
                  {m} meses
                </SelectItem>
              ))}
              <SelectItem
                value="custom"
                className="text-white hover:bg-amber-500/20 focus:bg-amber-500/20 focus:text-amber-200"
              >
                Personalizado
              </SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      {isCustom && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-500/30 bg-black/40 px-3 py-2">
          <Label htmlFor="tv-hours-chart-custom-start" className="text-xs font-bold text-amber-300">
            Início
          </Label>
          <Input
            id="tv-hours-chart-custom-start"
            type="date"
            value={localStart}
            max={localEnd || undefined}
            onChange={(e) => applyDate(e.target.value, localEnd)}
            className={`h-8 w-[9.5rem] bg-black/60 border-amber-500/50 text-amber-300 font-bold [color-scheme:dark] ${
              invalidRange ? 'border-red-500' : ''
            }`}
          />
          <span className="text-sm font-black text-white/50" aria-hidden="true">
            –
          </span>
          <Label htmlFor="tv-hours-chart-custom-end" className="text-xs font-bold text-amber-300">
            Fim
          </Label>
          <Input
            id="tv-hours-chart-custom-end"
            type="date"
            value={localEnd}
            min={localStart || undefined}
            onChange={(e) => applyDate(localStart, e.target.value)}
            className={`h-8 w-[9.5rem] bg-black/60 border-amber-500/50 text-amber-300 font-bold [color-scheme:dark] ${
              invalidRange ? 'border-red-500' : ''
            }`}
          />
          {invalidRange && (
            <p className="w-full text-xs font-semibold text-red-400">
              A data inicial deve ser anterior ou igual à data final.
            </p>
          )}
        </div>
      )}
    </div>
  )
}
