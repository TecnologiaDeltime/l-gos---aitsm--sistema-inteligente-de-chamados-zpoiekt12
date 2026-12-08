import { useCallback, useEffect, useState } from 'react'
import {
  CalendarCheck2,
  Download,
  Loader2,
  ShieldCheck,
  Clock,
  FolderKanban,
  MessageSquare,
  CheckSquare,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { getMyPortalClosingReport, type CollaboratorClosingReport } from '@/services/period-closing'
import {
  buildAutomaticAnalysis,
  exportIndividualPeriodReportPdf,
  fmtDateBR,
  fmtHours,
  fmtVariation,
  hasPreviousPeriod,
} from '@/lib/period-closing-pdf'
import type { IndividualPeriodReportPdfInput } from '@/lib/period-closing-pdf'

const fmtDelta = (
  d: number,
  unit: 'h' | 'proj' | 'ticket',
  previous: number,
  hasPrev: boolean,
): string => fmtVariation(d, previous, hasPrev, unit)

/**
 * Aba "Meu Relatório do Período" do Portal Colaborador.
 *
 * Consumir a rota dedicada /backend/v1/period-closing/my-portal-report
 * (token de portal_collaborators — NUNCA $apis.requireAuth). O backend
 * devolve { report: null } quando não há aceite da qualidade ou quando o
 * operador não tem fechamento vigente — nesse caso a aba mostra o estado
 * vazio explicativo.
 */
export default function CollaboratorPeriodReportTab({
  collaboratorEmail,
}: {
  collaboratorEmail?: string
}) {
  const [loading, setLoading] = useState(true)
  const [report, setReport] = useState<CollaboratorClosingReport | null>(null)
  const [exporting, setExporting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const r = await getMyPortalClosingReport()
      setReport(r)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar o relatório do período.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  // Período = do dia 1º do mês da data de corte até a data de corte.
  const cutoff = report ? new Date(report.cutoff_date) : null
  const periodStartISO = cutoff
    ? new Date(cutoff.getFullYear(), cutoff.getMonth(), 1).toISOString()
    : ''
  const hasPrev = report ? hasPreviousPeriod(report.previous) : false

  const handleDownload = async () => {
    if (!report) return
    setExporting(true)
    try {
      await exportIndividualPeriodReportPdf({
        operatorName: report.operator_name,
        operatorEmail:
          collaboratorEmail || (report as { operator_email?: string }).operator_email || '',
        periodStart: periodStartISO,
        periodEnd: report.cutoff_date,
        generatedAt: new Date().toISOString(),
        totals: {
          workedHours: report.metrics.worked_hours,
          ticketLogHours: report.metrics.log_hours,
          projectHours: report.metrics.project_hours,
          projectCount: report.metrics.project_count,
          ticketsAttended: report.metrics.tickets_attended,
        },
        comparison: {
          workedHoursDelta: report.metrics.worked_hours - report.previous.worked_hours,
          ticketLogHoursDelta: report.metrics.log_hours - report.previous.log_hours,
          projectHoursDelta: report.metrics.project_hours - report.previous.project_hours,
          projectCountDelta: report.metrics.project_count - report.previous.project_count,
          ticketsAttendedDelta: report.metrics.tickets_attended - report.previous.tickets_attended,
          previous: report.previous,
          hasPrevious: hasPrev,
        } satisfies IndividualPeriodReportPdfInput['comparison'],
        quality: {
          correctedHours: report.metrics.corrected_hours,
          deletedHours: report.metrics.deleted_hours,
        },
        performance: '',
        approvedAt: report.accepted_at,
      })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao gerar o PDF.')
    } finally {
      setExporting(false)
    }
  }

  if (loading) {
    return (
      <Card>
        <CardHeader>
          <Skeleton className="h-5 w-56" />
          <Skeleton className="h-4 w-80" />
        </CardHeader>
        <CardContent className="space-y-2">
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-14 w-2/3" />
        </CardContent>
      </Card>
    )
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <CalendarCheck2 className="h-4 w-4 text-slate-500" />
          Meu Relatório do Período
        </CardTitle>
        <CardDescription className="text-xs">
          Consolidação das suas horas no período fechado pela qualidade.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {error && (
          <Alert variant="destructive">
            <AlertDescription className="text-xs">{error}</AlertDescription>
          </Alert>
        )}

        {!report ? (
          <div className="rounded-lg border border-dashed border-slate-300 dark:border-slate-700 p-6 text-center space-y-1.5">
            <ShieldCheck className="h-8 w-8 mx-auto text-slate-400" aria-hidden="true" />
            <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">
              Relatório ainda não disponível
            </p>
            <p className="text-xs text-muted-foreground max-w-md mx-auto">
              O relatório individual do período é publicado aqui somente depois que a qualidade
              registrar o aceite das suas horas. Assim que isso acontecer, o relatório aparece
              automaticamente nesta aba, com o PDF disponível para download.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <Card className="border-slate-200 dark:border-slate-800">
                <CardHeader className="pb-1 pt-3 px-4">
                  <CardDescription className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                    <Clock className="h-3.5 w-3.5 text-sky-500" /> Trabalhadas
                  </CardDescription>
                  <CardTitle className="text-2xl font-bold text-slate-900 dark:text-slate-100">
                    {fmtHours(report.metrics.worked_hours)}
                  </CardTitle>
                </CardHeader>
                <CardContent className="px-4 pb-2">
                  <p className="text-[11px] text-slate-400">
                    {fmtDelta(
                      report.metrics.worked_hours - report.previous.worked_hours,
                      'h',
                      report.previous.worked_hours,
                      hasPrev,
                    )}
                  </p>
                </CardContent>
              </Card>
              <Card className="border-slate-200 dark:border-slate-800">
                <CardHeader className="pb-1 pt-3 px-4">
                  <CardDescription className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                    <MessageSquare className="h-3.5 w-3.5 text-amber-500" /> Log de chamado
                  </CardDescription>
                  <CardTitle className="text-2xl font-bold text-slate-900 dark:text-slate-100">
                    {fmtHours(report.metrics.log_hours)}
                  </CardTitle>
                </CardHeader>
                <CardContent className="px-4 pb-2">
                  <p className="text-[11px] text-slate-400">
                    {fmtDelta(
                      report.metrics.log_hours - report.previous.log_hours,
                      'h',
                      report.previous.log_hours,
                      hasPrev,
                    )}
                  </p>
                </CardContent>
              </Card>
              <Card className="border-slate-200 dark:border-slate-800">
                <CardHeader className="pb-1 pt-3 px-4">
                  <CardDescription className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                    <FolderKanban className="h-3.5 w-3.5 text-emerald-500" /> Em projetos
                  </CardDescription>
                  <CardTitle className="text-2xl font-bold text-slate-900 dark:text-slate-100">
                    {fmtHours(report.metrics.project_hours)}
                  </CardTitle>
                </CardHeader>
                <CardContent className="px-4 pb-2">
                  <p className="text-[11px] text-slate-400">
                    {fmtDelta(
                      report.metrics.project_hours - report.previous.project_hours,
                      'h',
                      report.previous.project_hours,
                      hasPrev,
                    )}
                  </p>
                </CardContent>
              </Card>
              <Card className="border-slate-200 dark:border-slate-800">
                <CardHeader className="pb-1 pt-3 px-4">
                  <CardDescription className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                    <FolderKanban className="h-3.5 w-3.5 text-slate-500" /> Projetos
                  </CardDescription>
                  <CardTitle className="text-2xl font-bold text-slate-900 dark:text-slate-100">
                    {report.metrics.project_count}
                  </CardTitle>
                </CardHeader>
                <CardContent className="px-4 pb-2">
                  <p className="text-[11px] text-slate-400">
                    {fmtDelta(
                      report.metrics.project_count - report.previous.project_count,
                      'proj',
                      report.previous.project_count,
                      hasPrev,
                    )}
                  </p>
                </CardContent>
              </Card>
              <Card className="border-slate-200 dark:border-slate-800 sm:col-span-2 lg:col-span-1">
                <CardHeader className="pb-1 pt-3 px-4">
                  <CardDescription className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                    <CheckSquare className="h-3.5 w-3.5 text-violet-500" /> Chamados atendidos
                  </CardDescription>
                  <CardTitle className="text-2xl font-bold text-slate-900 dark:text-slate-100">
                    {report.metrics.tickets_attended}
                  </CardTitle>
                </CardHeader>
                <CardContent className="px-4 pb-2">
                  <p className="text-[11px] text-slate-400">
                    {fmtDelta(
                      report.metrics.tickets_attended - report.previous.tickets_attended,
                      'ticket',
                      report.previous.tickets_attended,
                      hasPrev,
                    )}
                  </p>
                </CardContent>
              </Card>
            </div>

            <div className="rounded-lg border bg-muted/30 p-3">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Análise automática do sistema
              </p>
              <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                {buildAutomaticAnalysis({
                  operatorName: report.operator_name,
                  periodStart: periodStartISO,
                  periodEnd: report.cutoff_date,
                  totals: {
                    workedHours: report.metrics.worked_hours,
                    ticketLogHours: report.metrics.log_hours,
                    projectHours: report.metrics.project_hours,
                    projectCount: report.metrics.project_count,
                    ticketsAttended: report.metrics.tickets_attended,
                  },
                  previous: report.previous,
                  hasPrevious: hasPrev,
                  quality: {
                    correctedHours: report.metrics.corrected_hours,
                    deletedHours: report.metrics.deleted_hours,
                  },
                })}
              </p>
            </div>

            <p className="text-xs text-muted-foreground">
              Período até {fmtDateBR(report.cutoff_date)} · aceite da qualidade registrado em{' '}
              {fmtDateBR(report.accepted_at)}.
            </p>

            <Button onClick={handleDownload} disabled={exporting} className="gap-1.5">
              {exporting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" /> Gerando PDF…
                </>
              ) : (
                <>
                  <Download className="h-4 w-4" /> Baixar PDF (ABNT)
                </>
              )}
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
