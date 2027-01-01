import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { useToast } from '@/hooks/use-toast'
import { cn } from '@/lib/utils'
import { usePermissions } from '@/hooks/use-permissions'
import {
  approveOperator,
  getCurrentClosing,
  listClosings,
  reopenClosing,
  startClosing,
  type ClosingApproval,
  type OperatorMetrics,
  type PeriodClosing,
} from '@/services/period-closing'
import {
  buildAutomaticAnalysis,
  fmtDateBR,
  fmtHours,
  fmtPercentDelta,
  fmtVariation,
  hasPreviousPeriod,
} from '@/lib/period-closing-pdf'

const StatusBadge = ({ status }: { status: string }) => {
  const cfg: Record<string, string> = {
    Aberto: 'bg-amber-500/15 text-amber-600 border-amber-500/40',
    Reaberto: 'bg-blue-500/15 text-blue-600 border-blue-500/40',
    Aceito: 'bg-emerald-500/15 text-emerald-600 border-emerald-500/40',
  }
  return (
    <Badge variant="outline" className={cfg[status] || ''}>
      {status}
    </Badge>
  )
}

interface ListClosing {
  id: string
  cutoff_date: string
  status: string
  period_ym: string
  started_at: string
  accepted_at: string
}

export default function PeriodClosingPage() {
  const navigate = useNavigate()
  const { toast } = useToast()
  const permissions = usePermissions()

  const [loading, setLoading] = useState(true)
  const [closing, setClosing] = useState<PeriodClosing | null>(null)
  const [metrics, setMetrics] = useState<OperatorMetrics[]>([])
  const [approvals, setApprovals] = useState<ClosingApproval[]>([])
  const [history, setHistory] = useState<ListClosing[]>([])

  const [cutoffDate, setCutoffDate] = useState('')
  const [starting, setStarting] = useState(false)
  const [reopening, setReopening] = useState(false)
  const [approveTarget, setApproveTarget] = useState<OperatorMetrics | null>(null)
  const [approveNotes, setApproveNotes] = useState('')
  const [approving, setApproving] = useState(false)

  const canManage =
    permissions.canEdit('reports.period_closing_manage') ||
    permissions.canEdit('period_closing_manage')
  const canApprove =
    permissions.canEdit('reports.period_closing_approve') ||
    permissions.canEdit('period_closing_approve')

  const status = closing?.status || null
  const canReopen = !!closing && status !== 'Aceito'
  const approvalByOperator = useMemo(() => {
    const map: Record<string, ClosingApproval> = {}
    approvals.forEach((a) => {
      map[a.operator] = a
    })
    return map
  }, [approvals])

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const [current, hist] = await Promise.all([
        getCurrentClosing().catch(() => null),
        listClosings().catch(() => null),
      ])
      if (current) {
        setClosing(current.closing)
        setMetrics(current.operator_metrics || [])
        setApprovals(current.approvals || [])
      } else {
        setClosing(null)
        setMetrics([])
        setApprovals([])
      }
      if (hist) setHistory(hist.closings || [])
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const handleStart = async () => {
    if (!cutoffDate) {
      toast({
        title: 'Informe a data de corte',
        description: 'A data de corte define até quando o período será fechado.',
        variant: 'destructive',
      })
      return
    }
    setStarting(true)
    try {
      await startClosing(cutoffDate)
      toast({
        title: 'Fechamento iniciado',
        description: `Período fechado até ${fmtDateBR(cutoffDate)}.`,
      })
      setCutoffDate('')
      await load()
    } catch (err) {
      toast({
        title: 'Não foi possível iniciar o fechamento',
        description: err instanceof Error ? err.message : String(err),
        variant: 'destructive',
      })
    } finally {
      setStarting(false)
    }
  }

  const handleReopen = async () => {
    if (!closing) return
    setReopening(true)
    try {
      await reopenClosing(closing.id)
      toast({
        title: 'Período reaberto',
        description: 'Novos lançamentos anteriores à data de corte voltam a ser aceitos.',
      })
      await load()
    } catch (err) {
      toast({
        title: 'Reabertura bloqueada',
        description: err instanceof Error ? err.message : String(err),
        variant: 'destructive',
      })
    } finally {
      setReopening(false)
    }
  }

  const handleApprove = async () => {
    if (!closing || !approveTarget) return
    setApproving(true)
    try {
      const res = await approveOperator(closing.id, approveTarget.operator, true, approveNotes)
      toast({
        title: 'Aceite registrado',
        description:
          res.closing_status === 'Aceito'
            ? 'Todos os operadores aceitos — o período está fechado definitivamente.'
            : `Aceite de ${approveTarget.operator_name} registrado.`,
      })
      setApproveTarget(null)
      setApproveNotes('')
      await load()
    } catch (err) {
      toast({
        title: 'Não foi possível registrar o aceite',
        description: err instanceof Error ? err.message : String(err),
        variant: 'destructive',
      })
    } finally {
      setApproving(false)
    }
  }

  if (!permissions.canView('reports.period_closing_report') && !canManage && !canApprove) {
    return (
      <div className="p-6">
        <Alert variant="destructive">
          <AlertTitle>Sem permissão</AlertTitle>
          <AlertDescription>
            Você não tem permissão para acessar o Fechamento de Período.
          </AlertDescription>
        </Alert>
        <Button variant="outline" className="mt-4" onClick={() => navigate('/reports')}>
          Voltar aos Relatórios
        </Button>
        <span className="sr-only">Fechamento de Período</span>
      </div>
    )
  }

  return (
    <div className="space-y-6 p-4 md:p-6">
      <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Fechamento de Período</h1>
          <p className="text-sm text-muted-foreground">
            Consolida as horas do período, permite o aceite da qualidade por operador e o bloqueio
            de lançamentos retroativos.
          </p>
        </div>
        <Button variant="outline" onClick={() => navigate('/reports')}>
          Voltar aos Relatórios
          <span className="sr-only">Fechamento de Período</span>
        </Button>
      </div>

      {/* Disparo */}
      {(canManage || canApprove) && (
        <Card>
          <CardHeader>
            <CardTitle>Disparar fechamento</CardTitle>
            <CardDescription>
              Bloqueia lançamentos retroativos anteriores à data de corte (horas de acompanhamento,
              logs de chamado e logs de projeto) e gera o relatório por operador. Desde a v0.0.803 o
              fechamento também inicia automaticamente na virada do mês (corte = último dia do mês
              anterior) — use este botão apenas para disparos manuais excepcionais. Os aceites dos
              operadores continuam manuais.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="flex-1 space-y-2">
              <Label htmlFor="cutoff-date">Data de corte</Label>
              <Input
                id="cutoff-date"
                type="date"
                value={cutoffDate}
                onChange={(e) => setCutoffDate(e.target.value)}
              />
              <p className="text-xs text-muted-foreground">
                O período é do dia 1º do mês da data de corte até a data de corte.
              </p>
            </div>
            <Button onClick={handleStart} disabled={starting}>
              {starting ? 'Iniciando…' : 'Iniciar fechamento'}
            </Button>
          </CardContent>
        </Card>
      )}

      {/* Fechamento atual */}
      {loading ? (
        <Card>
          <CardContent className="space-y-3 p-6">
            <Skeleton className="h-6 w-56" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-2/3" />
          </CardContent>
        </Card>
      ) : closing ? (
        <Card>
          <CardHeader>
            <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
              <div>
                <CardTitle className="flex items-center gap-2">
                  Fechamento atual <StatusBadge status={closing.status} />
                </CardTitle>
                <CardDescription>
                  Corte em {fmtDateBR(closing.cutoff_date)} · iniciado por{' '}
                  {closing.started_by_name || '—'} em {fmtDateBR(closing.started_at)}
                  {closing.accepted_at
                    ? ` · aceito por ${closing.accepted_by_name || '—'} em ${fmtDateBR(closing.accepted_at)}`
                    : ''}
                </CardDescription>
              </div>
              {canManage && (
                <Button
                  variant="destructive"
                  onClick={handleReopen}
                  disabled={!canReopen || reopening}
                >
                  {reopening
                    ? 'Reabrindo…'
                    : canReopen
                      ? 'Reabrir período'
                      : 'Reabertura indisponível'}
                </Button>
              )}
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            {!canReopen && (
              <Alert>
                <AlertTitle>Reabertura indisponível</AlertTitle>
                <AlertDescription>
                  O aceite da qualidade já foi dado — este período está fechado definitivamente e
                  não pode ser reaberto.
                </AlertDescription>
              </Alert>
            )}

            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Operador</TableHead>
                    <TableHead className="text-right">Horas trabalhadas</TableHead>
                    <TableHead className="text-right">Horas de log</TableHead>
                    <TableHead className="text-right">Horas em projetos</TableHead>
                    <TableHead className="text-right">Projetos</TableHead>
                    <TableHead className="text-right">Chamados atendidos</TableHead>
                    <TableHead className="text-right">Corrigidas</TableHead>
                    <TableHead className="text-right">Excluídas</TableHead>
                    <TableHead className="text-right">vs. anterior</TableHead>
                    <TableHead className="text-right">Aceite</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {metrics.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={10} className="text-center text-muted-foreground">
                        Nenhuma atividade no período.
                      </TableCell>
                    </TableRow>
                  )}
                  {metrics.map((m) => {
                    const ap = approvalByOperator[m.operator]
                    const delta = m.current.worked_hours - m.previous.worked_hours
                    const hasPrev = hasPreviousPeriod(m.previous)
                    return (
                      <TableRow key={m.operator}>
                        <TableCell className="font-medium">{m.operator_name}</TableCell>
                        <TableCell className="text-right">
                          {fmtHours(m.current.worked_hours)}
                        </TableCell>
                        <TableCell className="text-right">
                          {fmtHours(m.current.log_hours)}
                        </TableCell>
                        <TableCell className="text-right">
                          {fmtHours(m.current.project_hours)}
                        </TableCell>
                        <TableCell className="text-right">{m.current.project_count}</TableCell>
                        <TableCell className="text-right">{m.current.tickets_attended}</TableCell>
                        <TableCell className="text-right">
                          {m.current.corrected_hours > 0
                            ? fmtHours(m.current.corrected_hours)
                            : '—'}
                        </TableCell>
                        <TableCell className="text-right">
                          {m.current.deleted_hours > 0 ? fmtHours(m.current.deleted_hours) : '—'}
                        </TableCell>
                        <TableCell
                          className={cn(
                            'text-right',
                            delta > 0.005 && 'text-emerald-600',
                            delta < -0.005 && 'text-red-600',
                          )}
                        >
                          {fmtVariation(delta, m.previous.worked_hours, hasPrev, 'h')}
                        </TableCell>
                        <TableCell className="text-right">
                          {ap?.approved ? (
                            <Badge
                              variant="outline"
                              className="border-emerald-500/40 bg-emerald-500/15 text-emerald-600"
                            >
                              Aceito
                            </Badge>
                          ) : (
                            <Badge variant="outline" className="text-muted-foreground">
                              Pendente
                            </Badge>
                          )}
                        </TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </div>

            {canApprove && status !== 'Aceito' && metrics.length > 0 && (
              <p className="text-xs text-muted-foreground">
                Dê o aceite por operador no botão de ação da linha — o período só fecha
                definitivamente quando todos os operadores exigidos estiverem aceitos.
              </p>
            )}

            {metrics.length > 0 && (
              <div className="space-y-2">
                <p className="text-sm font-medium">Análise automática do sistema</p>
                {metrics.map((m) => (
                  <p key={m.operator} className="text-xs text-muted-foreground">
                    <span className="font-medium text-foreground">{m.operator_name}:</span>{' '}
                    {buildAutomaticAnalysis({
                      operatorName: m.operator_name,
                      periodStart: closing?.started_at || '',
                      periodEnd: closing?.cutoff_date || '',
                      totals: {
                        workedHours: m.current.worked_hours,
                        ticketLogHours: m.current.log_hours,
                        projectHours: m.current.project_hours,
                        projectCount: m.current.project_count,
                        ticketsAttended: m.current.tickets_attended,
                      },
                      previous: m.previous,
                      hasPrevious: hasPreviousPeriod(m.previous),
                      quality: {
                        correctedHours: m.current.corrected_hours,
                        deletedHours: m.current.deleted_hours,
                      },
                    })}
                  </p>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent className="p-6 text-center text-sm text-muted-foreground">
            Nenhum fechamento em andamento. Dispare um fechamento com a data de corte desejada.
          </CardContent>
        </Card>
      )}

      {/* Ação de aceite por operador */}
      {closing && status !== 'Aceito' && canApprove && metrics.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Aceite da qualidade por operador</CardTitle>
            <CardDescription>
              O aceite é opcional por operador; o período fecha definitivamente quando todos os
              operadores exigidos estiverem aceitos. Reabertura só é permitida antes do primeiro
              aceite.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {metrics.map((m) => {
              const ap = approvalByOperator[m.operator]
              return (
                <div
                  key={m.operator}
                  className={cn(
                    'flex flex-col gap-3 rounded-lg border p-3 sm:flex-row sm:items-center sm:justify-between',
                    ap?.approved && 'border-emerald-500/40 bg-emerald-500/5',
                  )}
                >
                  <div className="min-w-0">
                    <p className="font-medium">{m.operator_name}</p>
                    <p className="text-xs text-muted-foreground">
                      {fmtHours(m.current.worked_hours)} trabalhadas ·{' '}
                      {fmtHours(m.current.log_hours)} de log · {fmtHours(m.current.project_hours)}{' '}
                      em projetos · {m.current.tickets_attended} chamado(s) atendido(s)
                      {ap?.approved_at ? ` · aceito em ${fmtDateBR(ap.approved_at)}` : ''}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {ap?.approved ? (
                      <>
                        <Badge
                          variant="outline"
                          className="border-emerald-500/40 bg-emerald-500/15 text-emerald-600"
                        >
                          Aceito{ap.approved_by_name ? ` por ${ap.approved_by_name}` : ''}
                        </Badge>
                        <span className="sr-only">
                          {m.operator_name} já teve o aceite registrado
                        </span>
                      </>
                    ) : (
                      <Button size="sm" onClick={() => setApproveTarget(m)}>
                        Dar aceite
                      </Button>
                    )}
                  </div>
                </div>
              )
            })}
          </CardContent>
        </Card>
      )}

      {/* Histórico */}
      {history.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Histórico de fechamentos</CardTitle>
            <CardDescription>Últimos fechamentos registrados.</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Corte</TableHead>
                    <TableHead>Período</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Iniciado em</TableHead>
                    <TableHead>Aceito em</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {history.map((h) => (
                    <TableRow key={h.id}>
                      <TableCell>{fmtDateBR(h.cutoff_date)}</TableCell>
                      <TableCell>{h.period_ym}</TableCell>
                      <TableCell>
                        <StatusBadge status={h.status} />
                      </TableCell>
                      <TableCell>{fmtDateBR(h.started_at)}</TableCell>
                      <TableCell>{h.accepted_at ? fmtDateBR(h.accepted_at) : '—'}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Diálogo de aceite */}
      <Dialog open={!!approveTarget} onOpenChange={(open) => !open && setApproveTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Aceite da qualidade — {approveTarget?.operator_name}</DialogTitle>
            <DialogDescription>
              Confirme as horas do operador para este período. O aceite é registrado com seu usuário
              e data.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="approve-notes">Observações (opcional)</Label>
            <Textarea
              id="approve-notes"
              value={approveNotes}
              onChange={(e) => setApproveNotes(e.target.value)}
              placeholder="Ex.: conferido com o histórico de horas do mês."
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setApproveTarget(null)}>
              Cancelar
            </Button>
            <Button onClick={handleApprove} disabled={approving}>
              {approving ? 'Registrando…' : 'Registrar aceite'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
