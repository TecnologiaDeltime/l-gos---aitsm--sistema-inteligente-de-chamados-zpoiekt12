import { useEffect, useMemo, useState } from 'react'
import {
  downloadCsv,
  formatHours,
  getChangedHoursReport,
  type ChangedHoursReport,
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
  PencilLine,
  RefreshCw,
  TrendingDown,
  TrendingUp,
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

export default function ChangedHoursReportPage() {
  const [start, setStart] = useState('')
  const [end, setEnd] = useState('')
  const [report, setReport] = useState<ChangedHoursReport | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = async (s = start, e = end) => {
    setLoading(true)
    setError(null)
    try {
      setReport(await getChangedHoursReport(s || undefined, e || undefined))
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
      `horas-alteradas-${new Date().toISOString().slice(0, 10)}.csv`,
      [
        'Data da edição',
        'Ação',
        'Chamado',
        'Editado por',
        'Horas antes',
        'Horas depois',
        'Diferença',
        'Descrição',
      ],
      report.rows.map((r) => [
        fmtDate(r.date),
        r.action,
        r.ticketLabel,
        r.editedBy,
        (r.oldSeconds / 3600).toFixed(2).replace('.', ','),
        (r.newSeconds / 3600).toFixed(2).replace('.', ','),
        (r.deltaSeconds / 3600).toFixed(2).replace('.', ','),
        r.description,
      ]),
    )
  }

  const deltaCards = useMemo(() => {
    if (!report) return { up: 0, down: 0 }
    return {
      up: report.rows.filter((r) => r.deltaSeconds > 0).length,
      down: report.rows.filter((r) => r.deltaSeconds < 0).length,
    }
  }, [report])

  return (
    <div className="space-y-6 p-4 md:p-6">
      <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
            <PencilLine className="h-6 w-6 text-blue-600" />
            Total de Horas Alteradas
          </h1>
          <p className="text-sm text-muted-foreground">
            Horas lançadas que foram editadas depois do lançamento — medida de retrabalho, com quem
            editou, quando e de quanto para quanto.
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
            <Label htmlFor="chr-start">Data inicial</Label>
            <Input
              id="chr-start"
              type="date"
              value={start}
              onChange={(e) => setStart(e.target.value)}
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="chr-end">Data final</Label>
            <Input id="chr-end" type="date" value={end} onChange={(e) => setEnd(e.target.value)} />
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

      {report && (
        <>
          <div className="grid gap-4 md:grid-cols-4">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium">Edições de horas</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold">{report.editCount}</div>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium">Horas antes</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold">{formatHours(report.totalOldSeconds)}</div>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium">Horas depois</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold">{formatHours(report.totalNewSeconds)}</div>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium">Diferença total</CardTitle>
              </CardHeader>
              <CardContent>
                <div
                  className={
                    'text-2xl font-bold ' +
                    (report.totalDeltaSeconds < 0 ? 'text-red-600' : 'text-emerald-600')
                  }
                >
                  {report.totalDeltaSeconds >= 0 ? '+' : ''}
                  {formatHours(report.totalDeltaSeconds)}
                </div>
              </CardContent>
            </Card>
          </div>

          <p className="text-sm text-muted-foreground">
            {deltaCards.up} edição(ões) aumentaram horas e {deltaCards.down} diminuíram — cada
            edição é um retrabalho de lançamento.
          </p>

          {report.rows.length === 0 ? (
            <Card>
              <CardContent className="py-10 text-center text-sm text-muted-foreground">
                Nenhuma edição de horas registrada no período selecionado.
              </CardContent>
            </Card>
          ) : (
            <Tabs defaultValue="detail">
              <TabsList>
                <TabsTrigger value="detail">Detalhado</TabsTrigger>
                <TabsTrigger value="month">Por mês</TabsTrigger>
                <TabsTrigger value="editor">Por quem editou</TabsTrigger>
              </TabsList>
              <TabsContent value="detail">
                <Card>
                  <CardContent className="p-0">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Data da edição</TableHead>
                          <TableHead>Chamado</TableHead>
                          <TableHead>Editado por</TableHead>
                          <TableHead className="text-right">Antes</TableHead>
                          <TableHead className="text-right">Depois</TableHead>
                          <TableHead className="text-right">Diferença</TableHead>
                          <TableHead>Descrição</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {report.rows.map((r, i) => (
                          <TableRow key={r.date + i}>
                            <TableCell className="whitespace-nowrap">{fmtDate(r.date)}</TableCell>
                            <TableCell>
                              <div className="font-medium">{r.ticketLabel}</div>
                              <div className="text-xs text-muted-foreground">{r.action}</div>
                            </TableCell>
                            <TableCell>{r.editedBy}</TableCell>
                            <TableCell className="text-right font-mono">
                              {formatHours(r.oldSeconds)}
                            </TableCell>
                            <TableCell className="text-right font-mono">
                              {formatHours(r.newSeconds)}
                            </TableCell>
                            <TableCell
                              className={
                                'text-right font-mono ' +
                                (r.deltaSeconds < 0 ? 'text-red-600' : 'text-emerald-600')
                              }
                            >
                              {r.deltaSeconds >= 0 ? (
                                <TrendingUp className="mr-1 inline h-3.5 w-3.5" />
                              ) : (
                                <TrendingDown className="mr-1 inline h-3.5 w-3.5" />
                              )}
                              {formatHours(Math.abs(r.deltaSeconds))}
                            </TableCell>
                            <TableCell className="max-w-[280px] truncate text-xs text-muted-foreground">
                              {r.description || '—'}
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
              <TabsContent value="editor">
                <GroupTable rows={report.byEditor} label="Quem editou" />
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
              <TableHead className="text-right">Edições</TableHead>
              <TableHead className="text-right">Horas impactadas</TableHead>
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
