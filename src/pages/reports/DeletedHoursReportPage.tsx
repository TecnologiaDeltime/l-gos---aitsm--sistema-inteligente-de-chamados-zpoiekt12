import { useEffect, useMemo, useState } from 'react'
import pb from '@/lib/pocketbase/client'
import {
  getDeletedHoursReport,
  downloadCsv,
  formatHours,
  type DeletedHoursReport,
} from '@/services/hours-integrity-reports'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  AlertTriangle,
  CalendarRange,
  Download,
  Loader2,
  RefreshCw,
  Trash2,
  UserCog,
} from 'lucide-react'

function fmtDate(iso: string): string {
  if (!iso) return '—'
  return new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })
}

function monthLabel(key: string): string {
  if (!key) return '—'
  const [y, m] = key.split('-')
  const names = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez']
  const idx = Number(m) - 1
  return `${names[idx] || m}/${y}`
}

const CARD = 'border-amber-200/60 bg-amber-50/60 dark:border-amber-900/40 dark:bg-amber-950/20'

export default function DeletedHoursReportPage() {
  const [start, setStart] = useState('')
  const [end, setEnd] = useState('')
  const [report, setReport] = useState<DeletedHoursReport | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = async (s = start, e = end) => {
    setLoading(true)
    setError(null)
    try {
      setReport(await getDeletedHoursReport(s || undefined, e || undefined))
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Falha ao carregar relatório'
      setError(message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const csv = () => {
    if (!report) return
    downloadCsv(
      `horas-excluidas-${new Date().toISOString().slice(0, 10)}.csv`,
      [
        'Data da exclusão',
        'Chamado',
        'Excluído por',
        'Perfil',
        'Horas de trabalho',
        'Horas de log',
      ],
      report.rows.map((r) => [
        fmtDate(r.date),
        r.ticketLabel,
        r.deletedBy,
        r.actorRole,
        (r.workedSeconds / 3600).toFixed(2).replace('.', ','),
        (r.logSeconds / 3600).toFixed(2).replace('.', ','),
      ]),
    )
  }

  const grandTotal = report ? report.totalWorkedSeconds + report.totalLogSeconds : 0

  return (
    <div className="space-y-6 p-4 md:p-6">
      <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
            <Trash2 className="h-6 w-6 text-amber-600" />
            Total de Horas Excluídas
          </h1>
          <p className="text-sm text-muted-foreground">
            Horas de trabalho e de log vinculadas a chamados excluídos — não entram nos relatórios
            de horas vigentes.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" onClick={() => load()} disabled={loading}>
            <RefreshCw className={'mr-2 h-4 w-4' + (loading ? ' animate-spin' : '')} />
            Atualizar
          </Button>
          <Button onClick={csv} disabled={loading || !report?.rows.length}>
            <Download className="mr-2 h-4 w-4" />
            Exportar CSV
          </Button>
        </div>
      </div>

      <Card>
        <CardContent className="flex flex-col gap-4 pt-6 md:flex-row md:items-end">
          <div className="grid gap-2">
            <Label htmlFor="dhr-start">Data inicial</Label>
            <Input
              id="dhr-start"
              type="date"
              value={start}
              onChange={(e) => setStart(e.target.value)}
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="dhr-end">Data final</Label>
            <Input id="dhr-end" type="date" value={end} onChange={(e) => setEnd(e.target.value)} />
          </div>
          <Button onClick={() => load()} disabled={loading}>
            {loading ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <CalendarRange className="mr-2 h-4 w-4" />
            )}
            Aplicar período
          </Button>
        </CardContent>
      </Card>

      {error && (
        <Alert variant="destructive">
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>Erro</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {!report?.backupsAccessible && (
        <Alert>
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>Backups indisponíveis</AlertTitle>
          <AlertDescription>
            Sem leitura dos backups da exclusão em cascata: o relatório mostra apenas as horas do
            chamado preservadas no Log de Auditoria.
          </AlertDescription>
        </Alert>
      )}

      {report && (
        <>
          <div className="grid gap-4 md:grid-cols-4">
            <Card className={CARD}>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium">Chamados excluídos</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold">{report.ticketCount}</div>
              </CardContent>
            </Card>
            <Card className={CARD}>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium">
                  Horas de trabalho (play/pause)
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold">{formatHours(report.totalWorkedSeconds)}</div>
              </CardContent>
            </Card>
            <Card className={CARD}>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium">Horas de log (acompanhamento)</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold">{formatHours(report.totalLogSeconds)}</div>
              </CardContent>
            </Card>
            <Card className={CARD}>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium">Total excluído</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold text-amber-700 dark:text-amber-400">
                  {formatHours(grandTotal)}
                </div>
              </CardContent>
            </Card>
          </div>

          {report.rows.length === 0 ? (
            <Card>
              <CardContent className="py-10 text-center text-sm text-muted-foreground">
                Nenhuma exclusão de chamado com horas no período selecionado.
              </CardContent>
            </Card>
          ) : (
            <Tabs defaultValue="detail">
              <TabsList>
                <TabsTrigger value="detail">Detalhado</TabsTrigger>
                <TabsTrigger value="month">Por mês</TabsTrigger>
                <TabsTrigger value="deleter">Por quem excluiu</TabsTrigger>
              </TabsList>
              <TabsContent value="detail">
                <Card>
                  <CardContent className="p-0">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Data da exclusão</TableHead>
                          <TableHead>Chamado</TableHead>
                          <TableHead>Excluído por</TableHead>
                          <TableHead className="text-right">Horas de trabalho</TableHead>
                          <TableHead className="text-right">Horas de log</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {report.rows.map((r, i) => (
                          <TableRow key={r.ticketId + i}>
                            <TableCell className="whitespace-nowrap">{fmtDate(r.date)}</TableCell>
                            <TableCell>
                              <div className="font-medium">{r.ticketLabel}</div>
                              <div className="text-xs text-muted-foreground">{r.ticketId}</div>
                            </TableCell>
                            <TableCell>
                              <div className="flex items-center gap-2">
                                <UserCog className="h-3.5 w-3.5 text-muted-foreground" />
                                {r.deletedBy}
                              </div>
                            </TableCell>
                            <TableCell className="text-right font-mono">
                              {formatHours(r.workedSeconds)}
                            </TableCell>
                            <TableCell className="text-right font-mono">
                              {formatHours(r.logSeconds)}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </CardContent>
                </Card>
              </TabsContent>
              <TabsContent value="month">
                <GroupTable rows={report.byMonth} label="Mês" formatLabel={monthLabel} />
              </TabsContent>
              <TabsContent value="deleter">
                <GroupTable rows={report.byDeleter} label="Quem excluiu" />
              </TabsContent>
            </Tabs>
          )}
        </>
      )}
    </div>
  )
}

function GroupTable({
  rows,
  label,
  formatLabel,
}: {
  rows: Array<{ key: string; seconds: number; tickets: number }>
  label: string
  formatLabel?: (key: string) => string
}) {
  const total = useMemo(() => rows.reduce((s, r) => s + r.seconds, 0), [rows])
  return (
    <Card>
      <CardContent className="p-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{label}</TableHead>
              <TableHead className="text-right">Chamados</TableHead>
              <TableHead className="text-right">Horas excluídas</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r.key}>
                <TableCell>{formatLabel ? formatLabel(r.key) : r.key}</TableCell>
                <TableCell className="text-right">{r.tickets}</TableCell>
                <TableCell className="text-right font-mono">{formatHours(r.seconds)}</TableCell>
              </TableRow>
            ))}
            <TableRow>
              <TableCell className="font-semibold">Total</TableCell>
              <TableCell className="text-right font-semibold">
                {rows.reduce((s, r) => s + r.tickets, 0)}
              </TableCell>
              <TableCell className="text-right font-mono font-semibold">
                {formatHours(total)}
              </TableCell>
            </TableRow>
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  )
}
