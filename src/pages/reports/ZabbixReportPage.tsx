import { useCallback, useState } from 'react'
import { Link } from 'react-router-dom'
import { useToast } from '@/hooks/use-toast'
import { fetchZabbixReportData, ZabbixReportData } from '@/services/zabbix-report'
import { exportZabbixReportPdf } from '@/lib/zabbix-report-pdf'
import { ZabbixReportPeriod } from '@/services/zabbix-report'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { RefreshCw } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { Separator } from '@/components/ui/separator'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { ScrollArea } from '@/components/ui/scroll-area'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import {
  Activity,
  AlertTriangle,
  Bot,
  CalendarRange,
  FileDown,
  Inbox,
  ListFilter,
  Radar,
  ShieldAlert,
  Tickets,
} from 'lucide-react'
import { format } from 'date-fns'

const nf = (v: number) => v.toLocaleString('pt-BR')

const pct = (part: number, total: number) =>
  total > 0 ? `${Math.round((part / total) * 1000) / 10}%` : '—'

/* ------------------------- KPIs do topo ------------------------- */
function KpiCard({
  icon: Icon,
  label,
  value,
  hint,
  tone = 'default',
}: {
  icon: React.ElementType
  label: string
  value: string | number
  hint?: string
  tone?: 'default' | 'warn' | 'ok'
}) {
  const toneClass =
    tone === 'warn'
      ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400'
      : tone === 'ok'
        ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
        : 'bg-muted text-muted-foreground'
  return (
    <Card>
      <CardHeader className="pb-1">
        <CardTitle className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
          <span className={`flex h-7 w-7 items-center justify-center rounded-md ${toneClass}`}>
            <Icon className="h-4 w-4" />
          </span>
          {label}
        </CardTitle>
      </CardHeader>
      <CardContent>
        <div className="text-2xl font-semibold tabular-nums">{value}</div>
        {hint ? <p className="mt-1 text-xs text-muted-foreground">{hint}</p> : null}
      </CardContent>
    </Card>
  )
}

/* --------------------- Mini tabela de distribuição --------------------- */
function DistributionTable({
  caption,
  rows,
  total,
}: {
  caption: string
  rows: { label: string; count: number }[]
  total: number
}) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-medium">{caption}</CardTitle>
      </CardHeader>
      <CardContent>
        {rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nenhum registro no período.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Item</TableHead>
                <TableHead className="w-[110px] text-right">Chamados</TableHead>
                <TableHead className="w-[90px] text-right">%</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.label}>
                  <TableCell className="font-medium">{r.label}</TableCell>
                  <TableCell className="text-right tabular-nums">{nf(r.count)}</TableCell>
                  <TableCell className="text-right tabular-nums text-muted-foreground">
                    {pct(r.count, total)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  )
}

/* ------------------------------- Página ------------------------------- */
export default function ZabbixReportPage() {
  const { toast } = useToast()

  const [period, setPeriod] = useState<ZabbixReportPeriod>(() => {
    const now = new Date()
    return {
      start: new Date(now.getFullYear(), now.getMonth(), 1),
      end: new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59),
    }
  })
  const [data, setData] = useState<ZabbixReportData | null>(null)
  const [loading, setLoading] = useState(false)
  const [loaded, setLoaded] = useState(false)

  const dateValue = (d: Date) => format(d, 'yyyy-MM-dd')
  const fromDate = dateValue(period.start)
  const toDate = dateValue(period.end)
  const setFrom = (value: string) => {
    if (!value) return
    const d = new Date(`${value}T00:00:00`)
    setPeriod((prev) => ({ start: d, end: prev.end }))
  }
  const setTo = (value: string) => {
    if (!value) return
    const d = new Date(`${value}T23:59:59`)
    setPeriod((prev) => ({ start: prev.start, end: d }))
  }
  const applyPeriod = () => void load({ start: period.start, end: period.end })

  const load = useCallback(
    async (p: ZabbixReportPeriod) => {
      setLoading(true)
      try {
        const d = await fetchZabbixReportData(p)
        setData(d)
        setLoaded(true)
      } catch (err: unknown) {
        console.error('Erro ao apurar chamados Zabbix', err)
        toast({
          title: 'Erro ao apurar chamados Zabbix',
          description: err instanceof Error ? err.message : 'Tente novamente.',
          variant: 'destructive',
        })
      } finally {
        setLoading(false)
      }
    },
    [toast],
  )

  const handleExport = useCallback(async () => {
    if (!data) return
    try {
      await exportZabbixReportPdf(data)
      toast({ title: 'PDF do relatório gerado com sucesso.' })
    } catch (err: unknown) {
      console.error('Erro ao gerar PDF', err)
      toast({
        title: 'Erro ao gerar PDF do relatório',
        description: err instanceof Error ? err.message : 'Tente novamente.',
        variant: 'destructive',
      })
    }
  }, [data, toast])

  return (
    <div className="space-y-6 p-4 md:p-6">
      {/* Cabeçalho */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="flex items-center gap-2 text-xl font-semibold tracking-tight">
            <Radar className="h-5 w-5 text-amber-500" aria-hidden />
            Relatório de Chamados Zabbix
          </h1>
          <p className="text-sm text-muted-foreground">
            Apuração dos chamados abertos automaticamente pela integração Zabbix (chamados com
            origem &quot;Zabbix&quot;), incluindo a taxa de deduplicação de eventos.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={handleExport}
            disabled={!data || loading}
            aria-label="Exportar relatório de chamados Zabbix em PDF"
          >
            <FileDown className="mr-2 h-4 w-4" aria-hidden />
            Exportar PDF
          </Button>
        </div>
      </div>

      {/* Filtros de período */}
      <Card>
        <CardContent className="pt-4">
          <div className="flex flex-wrap items-end gap-3">
            <div className="space-y-1">
              <Label htmlFor="zabbix-from" className="text-xs font-medium text-muted-foreground">
                De
              </Label>
              <Input
                id="zabbix-from"
                type="date"
                value={fromDate}
                onChange={(e) => setFrom(e.target.value)}
                className="h-8 w-[150px] text-xs"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="zabbix-to" className="text-xs font-medium text-muted-foreground">
                Até
              </Label>
              <Input
                id="zabbix-to"
                type="date"
                value={toDate}
                onChange={(e) => setTo(e.target.value)}
                className="h-8 w-[150px] text-xs"
              />
            </div>
            <Button
              type="button"
              size="sm"
              onClick={applyPeriod}
              disabled={loading}
              aria-label="Gerar relatório de chamados Zabbix"
            >
              <RefreshCw className={`mr-2 h-4 w-4 ${loading ? 'animate-spin' : ''}`} aria-hidden />
              Gerar relatório
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Conteúdo */}
      {!loaded && !loading ? (
        <Alert>
          <ListFilter className="h-4 w-4" aria-hidden />
          <AlertTitle>Selecione o período</AlertTitle>
          <AlertDescription>
            Defina o intervalo de datas e clique em <strong>Gerar relatório</strong> para apurar os
            chamados Zabbix.
          </AlertDescription>
        </Alert>
      ) : null}

      {loading && !data ? (
        <div className="space-y-4" aria-busy="true" aria-live="polite">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Skeleton className="h-24" />
            <Skeleton className="h-24" />
            <Skeleton className="h-24" />
            <Skeleton className="h-24" />
          </div>
          <Skeleton className="h-64" />
        </div>
      ) : null}

      {data ? (
        <div className="space-y-6">
          <p className="text-xs text-muted-foreground">
            Período apurado: {format(period.start, 'dd/MM/yyyy')} a{' '}
            {format(period.end, 'dd/MM/yyyy')} · gerado em {format(new Date(), 'dd/MM/yyyy HH:mm')}
          </p>

          {/* KPIs */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <KpiCard
              icon={Tickets}
              label="Chamados Zabbix"
              value={nf(data.summary.totalTickets)}
              hint={`de ${nf(data.summary.totalEvents)} eventos recebidos`}
            />
            <KpiCard
              icon={Inbox}
              label="Eventos deduplicados"
              value={nf(data.summary.dedupedEvents)}
              hint={`${pct(data.summary.dedupedEvents, data.summary.totalEvents)} dos eventos viraram interação em chamado aberto`}
              tone="ok"
            />
            <KpiCard
              icon={Bot}
              label="Taxa de abertura automática"
              value={pct(data.summary.autoOpened, data.summary.totalEvents)}
              hint={`${nf(data.summary.autoOpened)} de ${nf(data.summary.totalEvents)} eventos abriram chamado novo`}
            />
            <KpiCard
              icon={ShieldAlert}
              label="Críticos"
              value={nf(data.byPriorityRows.find((r) => r.label === 'Crítica')?.count || 0)}
              hint="chamados de prioridade Crítica no período"
              tone="warn"
            />
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <DistributionTable
              caption="Chamados por prioridade"
              rows={data.byPriorityRows}
              total={data.summary.totalTickets}
            />
            <DistributionTable
              caption="Chamados por fila"
              rows={data.byQueueRows}
              total={data.summary.totalTickets}
            />
            <DistributionTable
              caption="Chamados por categoria"
              rows={data.byCategoryRows}
              total={data.summary.totalTickets}
            />
            <DistributionTable
              caption="Hosts mais afetados"
              rows={data.topHosts}
              total={data.summary.totalTickets}
            />
            <DistributionTable
              caption="Top triggers"
              rows={data.topTriggers}
              total={data.summary.totalTickets}
            />
          </div>

          {/* Lista de chamados */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-sm font-medium">
                <Activity className="h-4 w-4" aria-hidden />
                Chamados do período ({nf(data.tickets.length)})
              </CardTitle>
            </CardHeader>
            <CardContent>
              {data.tickets.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  Nenhum chamado Zabbix no período selecionado.
                </p>
              ) : (
                <ScrollArea className="max-h-[420px]">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="w-[110px]">Nº</TableHead>
                        <TableHead>Título</TableHead>
                        <TableHead className="w-[110px]">Prioridade</TableHead>
                        <TableHead className="w-[120px]">Status</TableHead>
                        <TableHead className="w-[160px]">Host</TableHead>
                        <TableHead className="w-[120px]">Abertura</TableHead>
                        <TableHead className="w-[70px]" />
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {data.tickets.map((t) => (
                        <TableRow key={t.id}>
                          <TableCell className="font-medium tabular-nums">{t.number}</TableCell>
                          <TableCell className="max-w-[320px] truncate" title={t.title}>
                            {t.title}
                          </TableCell>
                          <TableCell>
                            <Badge variant={t.priority === 'Crítica' ? 'destructive' : 'secondary'}>
                              {t.priority}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-sm">{t.status}</TableCell>
                          <TableCell className="max-w-[160px] truncate" title={t.device}>
                            {t.device || '—'}
                          </TableCell>
                          <TableCell className="text-sm tabular-nums">
                            {format(new Date(t.createdAt), 'dd/MM/yyyy HH:mm')}
                          </TableCell>
                          <TableCell>
                            <Button
                              variant="ghost"
                              size="sm"
                              asChild
                              aria-label={`Abrir ficha do chamado ${t.number}`}
                            >
                              <Link to={`/tickets/${t.id}`}>Abrir</Link>
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </ScrollArea>
              )}
            </CardContent>
          </Card>

          {/* Observação sobre dedupe */}
          <Card>
            <CardContent className="pt-4">
              <div className="flex items-start gap-3">
                <AlertTriangle className="mt-0.5 h-4 w-4 text-amber-500" aria-hidden />
                <div className="space-y-1 text-sm text-muted-foreground">
                  <p>
                    <strong className="text-foreground">Como ler a deduplicação:</strong> cada
                    evento Zabbix recebido é registrado no log de ingestão. Quando o mesmo host +
                    trigger já tem chamado aberto, o evento é anexado como interação no chamado
                    existente (deduplicado) em vez de abrir chamado novo. A taxa de abertura
                    automática mostra a proporção de eventos que geraram chamados.
                  </p>
                  <Separator className="my-2" />
                  <p className="flex items-center gap-1.5 text-xs">
                    <CalendarRange className="h-3.5 w-3.5" aria-hidden />
                    Dados apurados diretamente das coleções tickets e zabbix_ingest_log.
                  </p>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      ) : null}
    </div>
  )
}
