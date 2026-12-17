import { CheckCircle2, PauseCircle } from 'lucide-react'
import { SlaProgressBar } from './SlaProgressBar'
import { SlaStatusBadge } from './SlaStatusBadge'
import { formatDeadline, computeRemainingUsefulTime, usefulSlaPercent } from '@/lib/sla-status'
import { parseDatetime } from '@/lib/business-hours'
import { formatSeconds } from '@/lib/duration'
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
  createdAt,
  responseTimeSeconds,
  compliance,
  pausedAt,
  pauseTotalMinutes,
  totalPauseMinutes,
}: SlaDetailBlockProps) {
  const label = type === 'response' ? 'Resposta' : 'Solução'
  const { week, holidays } = useCompanyBusinessHours()
  const nowMs = useMinuteTick()

  // Congelamento do relógio (v0.0.767): captura encerra o SLA Resposta
  // (sla_response_at) e Resolvido/Encerrado encerra o SLA Solução
  // (sla_solution_at/resolution_date). O "agora" efetivo = min(agora, fim) —
  // a barra para de contar no instante do encerramento, em qualquer tela.
  const frozenAt = type === 'response' ? responseFrozenAt || completedAt : completedAt || undefined

  const remaining =
    status !== 'Pausado' && status !== 'Não definido' && !completedAt
      ? computeRemainingUsefulTime(deadline, week, holidays, nowMs)
      : null

  // SLA encerrado (captura/resolução): em vez do tempo restante (que não
  // existe mais), mostra o que DECORREU até o encerramento — percentual útil
  // consumido nesse instante + rótulo de conformidade. Nunca fica em branco.
  const frozenMs = frozenAt ? parseDatetime(frozenAt) : null
  const percentConsumed =
    completedAt && frozenMs !== null
      ? usefulSlaPercent(deadline, createdAt, week ? { week, holidays } : undefined, frozenMs)
      : null
  const consumedLabel =
    percentConsumed !== null ? `${Math.round(percentConsumed)}% do tempo útil consumido` : null
  const complianceLabel =
    typeof compliance === 'string' && compliance.trim()
      ? compliance.trim()
      : typeof compliance === 'number' && Number.isFinite(compliance)
        ? compliance <= 1
          ? `Conformidade: ${Math.round(compliance * 100)}%`
          : `Conformidade: ${compliance}`
        : null
  const frozenSummary = [consumedLabel, complianceLabel].filter(Boolean).join(' · ')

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
        createdAt={createdAt}
        status={status}
        // Captura encerra o SLA Resposta (sla_response_at) e Resolvido/
        // Encerrado encerra o SLA Solução: barra congela no instante do fim
        // (min(now, frozenAt) no cálculo do percentual útil).
        frozenAt={frozenAt}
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
          {completedAt
            ? // SLA encerrado: resumo congelado (tempo consumido até o fim +
              // conformidade) — nunca em branco. responseTimeSeconds do servidor
              // tem prioridade quando existir (carimbo oficial da captura).
              frozenSummary && (
                <p className="flex items-center gap-1 text-xs font-medium">
                  <CheckCircle2
                    className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400"
                    aria-hidden="true"
                  />
                  <span>
                    {typeof responseTimeSeconds === 'number' && responseTimeSeconds > 0
                      ? `${formatSeconds(responseTimeSeconds)} até a resposta${
                          complianceLabel ? ` · ${complianceLabel}` : ''
                        }`
                      : frozenSummary}
                  </span>
                </p>
              )
            : !completedAt &&
              status !== 'Pausado' &&
              status !== 'Não definido' &&
              remaining?.text && (
                <p className="flex items-center gap-1 text-xs font-medium">
                  <span>{remaining.text}</span>
                </p>
              )}
        </>
      )}
    </div>
  )
}
