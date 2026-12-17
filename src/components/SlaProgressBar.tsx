import { PauseCircle } from 'lucide-react'
import { usefulSlaPercent } from '@/lib/sla-status'
import type { BusinessHoursWeek } from '@/lib/business-hours'

interface SlaProgressBarProps {
  deadline?: string
  createdAt?: string
  status: string
  /** true quando o relógio de SLA está pausado (fora do expediente ou manual). */
  paused?: boolean
  /**
   * Instante em que o SLA foi ENCERRADO (ex.: captura grava sla_response_at).
   * Quando presente, o percentual congela nesse instante — a barra não avança
   * mais, mesmo que "agora" continue correndo.
   */
  frozenAt?: string
  /** Texto curto de retoma (ex.: "SLA pausado — retoma hoje às 09:00"). */
  pausedResumeText?: string | null
  /** Expediente da empresa — sem ele, cai em tempo corrido. */
  businessHours?: BusinessHoursWeek
  holidays?: { date: string; name: string }[] | null
}

/**
 * Barra de progresso do SLA: percentual em TEMPO ÚTIL (percentual via
 * usefulSlaPercent, que só conta minutos dentro da janela de expediente) — a
 * barra NÃO avança fora do expediente. Quando pausada, congela e mostra o
 * texto de retoma (nada de "Vencido" fora da janela).
 */
export function SlaProgressBar({
  deadline,
  createdAt,
  status,
  paused,
  frozenAt,
  pausedResumeText,
  businessHours,
  holidays,
}: SlaProgressBarProps) {
  const isResolved = status === 'Dentro do Prazo' || status === 'Violado' || Boolean(frozenAt)
  // Congela o relógio no instante de encerramento (captura/resolução):
  // now efetivo = min(agora, frozenAt) — antes do encerramento, não afeta.
  const frozenMs = frozenAt ? new Date(String(frozenAt).replace(' ', 'T')).getTime() : NaN
  const nowMs = !isNaN(frozenMs) && frozenMs > 0 ? Math.min(Date.now(), frozenMs) : Date.now()
  const percent = usefulSlaPercent(
    deadline,
    createdAt,
    businessHours ? { week: businessHours, holidays } : undefined,
    nowMs,
  )

  const colorClass =
    status === 'Violado'
      ? 'bg-rose-500'
      : status === 'Pausado'
        ? 'bg-slate-400'
        : percent >= 85
          ? 'bg-red-500'
          : percent >= 70
            ? 'bg-orange-500'
            : percent >= 50
              ? 'bg-amber-400'
              : 'bg-emerald-500'

  return (
    <div className="space-y-1">
      <div
        className="h-1.5 w-full overflow-hidden rounded-full bg-muted"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(percent)}
        aria-label={`Progresso do SLA: ${Math.round(percent)}% do tempo útil consumido`}
      >
        <div
          className={`h-full rounded-full transition-all duration-500 motion-reduce:transition-none ${colorClass}`}
          style={{ width: `${Math.min(100, Math.max(0, percent))}%` }}
        />
      </div>
      <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
        <span>
          {Math.round(percent)}% do tempo útil consumido
          {paused && (
            <span className="ml-1.5 inline-flex items-center gap-0.5 text-amber-600 dark:text-amber-400">
              <PauseCircle className="h-3 w-3" aria-hidden="true" />
              {pausedResumeText || 'SLA pausado'}
            </span>
          )}
        </span>
        {isResolved && <span>SLA finalizado</span>}
      </div>
    </div>
  )
}
