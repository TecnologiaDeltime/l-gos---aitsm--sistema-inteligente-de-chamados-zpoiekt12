import { PauseCircle } from 'lucide-react'
import { SlaProgressBar } from './SlaProgressBar'
import { SlaStatusBadge } from './SlaStatusBadge'
import { formatDeadline, computeRemainingUsefulTime } from '@/lib/sla-status'
import { useCompanyBusinessHours } from '@/hooks/use-company-business-hours'
import { useMinuteTick } from '@/hooks/use-minute-tick'

interface SlaDetailBlockProps {
  type: 'response' | 'solution'
  status: string
  deadline?: string
  respondedAt?: string
  completedAt?: string
  /**
   * Instante em que o SLA resposta foi ENCERRADO pela captura
   * (sla_response_at). Quando presente, a barra congela nesse instante.
   */
  responseFrozenAt?: string
  createdAt?: string
  responseTimeSeconds?: number
  compliance?: number | string
  pausedAt?: string
  pauseTotalMinutes?: number
  totalPauseMinutes?: number
}

export function SlaDetailBlock({
  type,
  status,
  deadline,
  respondedAt,
  completedAt,
  responseFrozenAt,
  createdAt: _createdAt,
  responseTimeSeconds: _responseTimeSeconds,
  compliance: _compliance,
  pausedAt,
  pauseTotalMinutes,
  totalPauseMinutes,
}: SlaDetailBlockProps) {
  const label = type === 'response' ? 'Resposta' : 'Solução'
  const { week, holidays } = useCompanyBusinessHours()
  const nowMs = useMinuteTick()
  const remaining =
    status !== 'Pausado' && status !== 'Não definido' && !completedAt
      ? computeRemainingUsefulTime(deadline, week, holidays, nowMs)
      : null

  // Fora do expediente (janela carregada): relógio PAUSADO, nunca "Vencido".
  const pausedOutsideWindow = Boolean(remaining?.outsideWindow && week)
  const resumeText = pausedOutsideWindow
    ? `SLA pausado — retoma ${remaining!.resumesAt || 'no próximo horário de expediente'}`
    : null

  return (
    <div className="space-y-1.5 rounded-md border p-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium">SLA {label}</span>
        <SlaStatusBadge
          type={type}
          status={status}
          deadline={deadline}
          completedAt={completedAt || respondedAt}
        />
      </div>
      <SlaProgressBar
        deadline={deadline}
        createdAt={_createdAt}
        status={status}
        // Captura encerra o SLA Resposta: barra congela em sla_response_at
        // (min(now, frozenAt) no cálculo do percentual útil).
        frozenAt={type === 'response' ? responseFrozenAt : undefined}
        paused={pausedOutsideWindow || status === 'Pausado'}
        pausedResumeText={resumeText}
        businessHours={week}
        holidays={holidays}
      />
      {deadline && (
        <p className="text-xs text-muted-foreground">
          Prazo: <span className="font-medium">{formatDeadline(deadline)}</span>
          {pauseTotalMinutes || totalPauseMinutes
            ? ` · ${pauseTotalMinutes || totalPauseMinutes} min pausado`
            : ''}
        </p>
      )}
      {respondedAt && (
        <p className="text-xs text-muted-foreground">
          Respondido: <span className="font-medium">{formatDeadline(respondedAt)}</span>
        </p>
      )}
      {completedAt && (
        <p className="text-xs text-muted-foreground">
          Concluído: <span className="font-medium">{formatDeadline(completedAt)}</span>
        </p>
      )}
      {pausedOutsideWindow ? (
        <p className="flex items-center gap-1 text-xs font-medium text-amber-600 dark:text-amber-400">
          <PauseCircle className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{resumeText}</span>
        </p>
      ) : (
        <>
          {pausedAt && status === 'Pausado' && (
            <p className="text-xs text-muted-foreground">
              SLA pausado — prazo congelado {pausedAt ? `em ${formatDeadline(pausedAt)}` : ''}
            </p>
          )}
          {status === 'Pausado' && (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              SLA pausado — prazo congelado
            </p>
          )}
          {!completedAt && status !== 'Pausado' && status !== 'Não definido' && remaining?.text && (
            <p className="flex items-center gap-1 text-xs font-medium">
              <span>{remaining.text}</span>
            </p>
          )}
        </>
      )}
    </div>
  )
}
