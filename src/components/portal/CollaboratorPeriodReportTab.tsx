import { useCallback, useEffect, useState } from 'react'
import {
  CalendarCheck2,
  Download,
  Loader2,
  ShieldCheck,
  Clock,
  FolderKanban,
  MessageSquare,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { getMyPortalClosingReport, type CollaboratorClosingReport } from '@/services/period-closing'
import { exportIndividualPeriodReportPdf, fmtDateBR, fmtHours } from '@/lib/period-closing-pdf'

const fmtDelta = (d: number, unit: 'h' | 'proj'): string => {
  if (!d || Math.abs(d) < (unit === 'h' ? 0.005 : 0.5)) return 'estável'
  const sign = d > 0 ? '+' : '−'
  return unit === 'h'
    ? `${sign} ${fmtHours(Math.abs(d))} vs. anterior`
    : `${sign} ${Math.abs(d)} projeto(s)`
}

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

  const handleDownload = async () => {
    if (!report) return
    setExporting(true)
    try {
      // Período = do dia 1º do mês da data de corte até a data de corte.
      const cutoff = new Date(report.cutoff_date)
      const periodStart = new Date(cutoff.getFullYear(), cutoff.getMonth(), 1)
      await exportIndividualPeriodReportPdf({
        operatorName: report.operator_name,
        operatorEmail:
          collaboratorEmail || (report as { operator_email?: string }).operator_email || '',
        periodStart: periodStart.toISOString(),
        periodEnd: report.cutoff_date,
        generatedAt: new Date().toISOString(),
        totals: {
          workedHours: report.metrics.worked_hours,
          ticketLogHours: report.metrics.log_hours,
          projectHours: report.metrics.project_hours,
          projectCount: report.metrics.project_count,
        },
        comparison: {
          workedHoursDelta: report.metrics.worked_hours - report.previous.worked_hours,
          ticketLogHoursDelta: report.metrics.log_hours - report.previous.log_hours,
          projectHoursDelta: report.metrics.project_hours - report.previous.project_hours,
          projectCountDelta: report.metrics.project_count - report.previous.project_count,
        },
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
                    {fmtDelta(report.metrics.worked_hours - report.previous.worked_hours, 'h')}
                  </p>
                </CardContent>
              </Card>
              <Card className="border-slate-200 dark:border-slate-800">
                <CardHeader className="pb-1 pt-3 px-4">
                  <CardDescription className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                    <MessageSquareish className="h-3.5 w-3.5 text-amber-500" /> Log de chamado
                  </CardDescription>
                  <CardTitle className="text-2xl font-bold text-slate-900 dark:text-slate-100">
                    {fmtHours(report.metrics.log_hours)}
                  </CardTitle>
                </CardHeader>
                <CardContent className="px-4 pb-2">
                  <p className="text-[11px] text-slate-400">
                    {fmtDelta(report.metrics.log_hours - report.previous.log_hours, 'h')}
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
                    {fmtDelta(report.metrics.project_hours - report.previous.project_hours, 'h')}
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
                    {fmtDelta(report.metrics.project_count - report.previous.project_count, 'proj')}
                  </p>
                </CardContent>
              </Card>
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
