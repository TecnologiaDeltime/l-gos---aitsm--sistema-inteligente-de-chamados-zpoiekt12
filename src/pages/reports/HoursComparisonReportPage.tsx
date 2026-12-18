import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  getHoursComparisonReport,
  getMonthLabel,
  type CompanyHoursRow,
  type HoursComparisonReport,
} from '@/services/hours-comparison-report'
import { downloadCsv } from '@/services/hours-integrity-reports'
import { formatHoursToHHMMSS } from '@/lib/duration'
import { getActiveCompanies, type CompanyRecord } from '@/services/companies'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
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
  BarChart3,
  CalendarRange,
  Download,
  Loader2,
  RefreshCw,
  Users,
} from 'lucide-react'

/** Valor do seletor quando nenhum cliente específico está escolhido. */
const ALL_CLIENTS = 'all'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'

/** Horas em formato hh:mm:ss (negativo com sinal). Ex.: 1.5 -> "01:30:00". */
function fmtHours(v: number): string {
  const sign = v < 0 ? '-' : ''
  return sign + formatHoursToHHMMSS(Math.abs(v))
}

/** Horas em decimal pt-BR com 2 casas. Ex.: 1.5 -> "1,50". */
function fmtDecimal(v: number): string {
  return v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

/** Nome seguro para sufixo de arquivo CSV (cliente filtrado). */
function slugify(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase()
    .slice(0, 40)
}

/** Mês de referência padrão = mês corrente ("YYYY-MM"). */
function currentMonthKey(): string {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
}

/** Opções do seletor: 24 meses para trás a partir do mês corrente. */
function refMonthOptions(): string[] {
  const now = new Date()
  const opts: string[] = []
  for (let i = 0; i < 24; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1)
    opts.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`)
  }
  return opts
}

export default function HoursComparisonReportPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const [refMonth, setRefMonth] = useState(currentMonthKey())
  const [companyFilter, setCompanyFilter] = useState(searchParams.get('cliente') || ALL_CLIENTS)
  const [companies, setCompanies] = useState<CompanyRecord[]>([])
  const [report, setReport] = useState<HoursComparisonReport | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [expanded, setExpanded] = useState<string | null>(null)

  const load = async (month = refMonth) => {
    setLoading(true)
    setError(null)
    try {
      setReport(await getHoursComparisonReport(month || undefined))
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

  useEffect(() => {
    // Lista de clientes para o filtro; falha silenciosa não derruba o relatório.
    // Só clientes ATIVOS entram no filtro (clientes inativos ficam de fora das seleções).
    getActiveCompanies()
      .then(setCompanies)
      .catch(() => setCompanies([]))
  }, [])

  const handleCompanyFilter = (value: string) => {
    setCompanyFilter(value)
    // Persiste o filtro na URL (?cliente=<id>) sem recarregar a página.
    const next = new URLSearchParams(searchParams)
    if (value && value !== ALL_CLIENTS) next.set('cliente', value)
    else next.delete('cliente')
    setSearchParams(next, { replace: true })
  }

  /**
   * Recorte de exibição sobre os dados já agregados: não altera os cálculos
   * do serviço, apenas filtra as linhas exibidas/exportadas.
   */
  const filteredRows: CompanyHoursRow[] = useMemo(() => {
    const rows = report?.rows || []
    if (!companyFilter || companyFilter === ALL_CLIENTS) return rows
    return rows.filter((r) => r.companyId === companyFilter)
  }, [report, companyFilter])

  const filteredCompany = useMemo(
    () => companies.find((c) => c.id === companyFilter) || null,
    [companies, companyFilter],
  )

  // Sufixo do nome do arquivo quando um cliente específico está filtrado.
  const csvSuffix = filteredCompany ? `-${slugify(filteredCompany.trade_name)}` : ''

  const totals = useMemo(() => {
    const rows = filteredRows
    return {
      clients: rows.length,
      contracted: rows.reduce((s, r) => s + r.contractedHours, 0),
      used: rows.reduce((s, r) => s + r.usedHours, 0),
      over: rows.filter((r) => r.balance < 0).length,
    }
  }, [filteredRows])

  const chartData = useMemo(
    () =>
      (report?.months || []).map((mk) => ({
        month: getMonthLabel(mk),
        Contratado:
          filteredRows.reduce((s, r) => s + (r.monthly[mk] ? r.contractedHours / 12 : 0), 0) || 0,
        Utilizado: filteredRows.reduce((s, r) => s + (r.monthly[mk] || 0), 0) || 0,
      })),
    [report, filteredRows],
  )

  const exportTableCsv = (format: 'hms' | 'decimal') => {
    if (!report) return
    // CSV exporta o recorte em exibição (cliente filtrado, se houver).
    // Modo decimal: somente "Horas utilizadas" vira decimal; os demais campos seguem hh:mm:ss.
    const fmtUsed = format === 'decimal' ? fmtDecimal : fmtHours
    const headers = [
      'Cliente',
      'Contrato',
      'Horas contratadas',
      format === 'decimal' ? 'Horas utilizadas (decimal)' : 'Horas utilizadas',
      'Saldo',
      'Situação',
    ]
    downloadCsv(
      `comparativo-horas-${refMonth || 'atual'}${format === 'decimal' ? '-decimal' : ''}${csvSuffix}.csv`,
      headers,
      filteredRows.map((r) => [
        r.companyName,
        r.contractNumber || '—',
        fmtHours(r.contractedHours),
        fmtUsed(r.usedHours),
        fmtHours(r.balance),
        r.contractedHours <= 0
          ? 'Sem contrato ativo'
          : r.balance < 0
            ? 'Saldo negativo'
            : 'Dentro do contrato',
      ]),
    )
  }

  const exportDetailCsv = () => {
    if (!report) return
    const headers = ['Cliente', 'Contrato', ...report.months.map(getMonthLabel), 'Total utilizado']
    downloadCsv(
      `comparativo-horas-mensal-${refMonth || 'atual'}${csvSuffix}.csv`,
      headers,
      filteredRows.map((r) => [
        r.companyName,
        r.contractNumber || '—',
        ...report.months.map((mk) => fmtHours(r.monthly[mk] || 0)),
        fmtHours(r.usedHours),
      ]),
    )
  }

  return (
    <div className="space-y-6 p-4 md:p-6">
      <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
            <BarChart3 className="h-6 w-6 text-amber-600" />
            Comparativo de Horas
          </h1>
          <p className="text-sm text-muted-foreground">
            Todos os clientes × horas contratadas × horas utilizadas nos últimos 12 meses.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" onClick={() => load()} disabled={loading}>
            <RefreshCw className={'mr-2 h-4 w-4' + (loading ? ' animate-spin' : '')} />
            Atualizar
          </Button>
          <Button onClick={() => exportTableCsv('hms')} disabled={loading || !report?.rows.length}>
            <Download className="mr-2 h-4 w-4" />
            Exportar CSV (hh:mm:ss)
          </Button>
          <Button
            variant="outline"
            onClick={() => exportTableCsv('decimal')}
            disabled={loading || !report?.rows.length}
          >
            <Download className="mr-2 h-4 w-4" />
            Exportar CSV (horas utilizadas em decimal)
          </Button>
        </div>
      </div>

      <Card>
        <CardContent className="flex flex-col gap-4 pt-6 md:flex-row md:items-end">
          <div className="grid gap-2">
            <Label htmlFor="hcr-refmonth">Mês de referência</Label>
            <Input
              id="hcr-refmonth"
              type="month"
              value={refMonth}
              max={currentMonthKey()}
              onChange={(e) => setRefMonth(e.target.value)}
            />
          </div>
          <div className="grid gap-2 md:w-72">
            <Label htmlFor="hcr-company">Cliente</Label>
            <Select value={companyFilter || ALL_CLIENTS} onValueChange={handleCompanyFilter}>
              <SelectTrigger id="hcr-company" aria-label="Filtrar por cliente">
                <SelectValue placeholder="Todos os clientes" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL_CLIENTS}>Todos os clientes</SelectItem>
                {companies.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.trade_name || c.legal_name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Button onClick={() => load()} disabled={loading || !refMonth}>
            {loading ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <CalendarRange className="mr-2 h-4 w-4" />
            )}
            Aplicar
          </Button>
          <p className="text-xs text-muted-foreground md:ml-2">
            Cobertura:{' '}
            {report
              ? `${getMonthLabel(report.months[0])} a ${getMonthLabel(report.months[report.months.length - 1])}`
              : '—'}{' '}
            (12 meses)
          </p>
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
                <CardTitle className="text-sm font-medium">Clientes</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="flex items-center gap-2 text-2xl font-bold">
                  <Users className="h-5 w-5 text-muted-foreground" />
                  {totals.clients}
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium">Horas contratadas (vigente)</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold">{fmtHours(totals.contracted)}</div>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium">Horas utilizadas (12 meses)</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold">{fmtHours(totals.used)}</div>
              </CardContent>
            </Card>
            <Card className="border-red-200/60 bg-red-50/60 dark:border-red-900/40 dark:bg-red-950/20">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium">Clientes com saldo negativo</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold text-red-700 dark:text-red-400">
                  {totals.over}
                </div>
              </CardContent>
            </Card>
          </div>

          {filteredRows.length === 0 ? (
            <Card>
              <CardContent className="py-10 text-center text-sm text-muted-foreground">
                {companyFilter && companyFilter !== ALL_CLIENTS
                  ? 'Nenhum dado para o cliente selecionado.'
                  : 'Nenhum cliente cadastrado.'}
              </CardContent>
            </Card>
          ) : (
            <Tabs defaultValue="table">
              <TabsList>
                <TabsTrigger value="table">Tabela</TabsTrigger>
                <TabsTrigger value="monthly">Detalhe mensal</TabsTrigger>
                <TabsTrigger value="chart">Gráfico</TabsTrigger>
              </TabsList>

              <TabsContent value="table">
                <Card>
                  <CardContent className="p-0">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Cliente</TableHead>
                          <TableHead>Contrato</TableHead>
                          <TableHead className="text-right">Horas contratadas</TableHead>
                          <TableHead className="text-right">Horas utilizadas</TableHead>
                          <TableHead className="text-right">Saldo</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {filteredRows.map((r) => (
                          <TableRow key={r.companyId}>
                            <TableCell className="font-medium">{r.companyName}</TableCell>
                            <TableCell className="text-xs text-muted-foreground">
                              {r.contractNumber || (r.hasContract ? '—' : 'Sem contrato')}
                            </TableCell>
                            <TableCell className="text-right font-mono">
                              {r.contractedHours > 0 ? fmtHours(r.contractedHours) : '—'}
                            </TableCell>
                            <TableCell className="text-right font-mono">
                              {fmtHours(r.usedHours)}
                            </TableCell>
                            <TableCell
                              className={
                                'text-right font-mono font-semibold' +
                                (r.contractedHours > 0 && r.balance < 0
                                  ? ' text-red-600 dark:text-red-400'
                                  : '')
                              }
                            >
                              {r.contractedHours > 0 ? fmtHours(r.balance) : '—'}
                            </TableCell>
                          </TableRow>
                        ))}
                        <TableRow>
                          <TableCell className="font-semibold" colSpan={2}>
                            Total
                          </TableCell>
                          <TableCell className="text-right font-mono font-semibold">
                            {fmtHours(totals.contracted)}
                          </TableCell>
                          <TableCell className="text-right font-mono font-semibold">
                            {fmtHours(totals.used)}
                          </TableCell>
                          <TableCell className="text-right font-mono font-semibold">
                            {fmtHours(totals.contracted - totals.used)}
                          </TableCell>
                        </TableRow>
                      </TableBody>
                    </Table>
                  </CardContent>
                </Card>
              </TabsContent>

              <TabsContent value="monthly">
                <Card>
                  <CardContent className="p-0">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Cliente</TableHead>
                          {report.months.map((mk) => (
                            <TableHead key={mk} className="text-right">
                              {getMonthLabel(mk)}
                            </TableHead>
                          ))}
                          <TableHead className="text-right">Total</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {filteredRows.map((r) => (
                          <TableRow key={r.companyId}>
                            <TableCell className="font-medium">{r.companyName}</TableCell>
                            {report.months.map((mk) => (
                              <TableCell key={mk} className="text-right font-mono text-xs">
                                {r.monthly[mk] ? fmtHours(r.monthly[mk]) : '—'}
                              </TableCell>
                            ))}
                            <TableCell className="text-right font-mono font-semibold">
                              {fmtHours(r.usedHours)}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </CardContent>
                </Card>
                <div className="mt-3 flex justify-end">
                  <Button
                    variant="outline"
                    onClick={exportDetailCsv}
                    disabled={!report.rows.length}
                  >
                    <Download className="mr-2 h-4 w-4" />
                    Exportar detalhe mensal (CSV)
                  </Button>
                </div>
              </TabsContent>

              <TabsContent value="chart">
                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm font-medium">
                      Utilizado × Contratado proporcional por mês
                      {filteredCompany
                        ? ` (${filteredCompany.trade_name || filteredCompany.legal_name})`
                        : ' (todos os clientes)'}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="h-80">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart
                        data={chartData}
                        margin={{ top: 8, right: 16, bottom: 0, left: 8 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
                        <XAxis dataKey="month" fontSize={11} tickLine={false} />
                        <YAxis
                          fontSize={11}
                          tickLine={false}
                          axisLine={false}
                          tickFormatter={(v: number) => fmtHours(Number(v))}
                        />
                        <Tooltip formatter={(v: number) => fmtHours(Number(v))} />
                        <Legend />
                        <Line
                          type="monotone"
                          dataKey="Contratado"
                          stroke="#d97706"
                          strokeWidth={2}
                          dot={false}
                        />
                        <Line
                          type="monotone"
                          dataKey="Utilizado"
                          stroke="#2563eb"
                          strokeWidth={2}
                          dot={false}
                        />
                      </LineChart>
                    </ResponsiveContainer>
                  </CardContent>
                </Card>
              </TabsContent>
            </Tabs>
          )}
        </>
      )}
    </div>
  )
}

// Barra mensal por cliente (usada na visão expandida futura, mantida p/ referência)
export function MonthlyBarPreview({ row }: { row: CompanyHoursRow }) {
  return (
    <div className="h-32">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart
          data={Object.entries(row.monthly).map(([mk, v]) => ({
            month: getMonthLabel(mk),
            horas: v,
          }))}
        >
          <XAxis dataKey="month" fontSize={10} />
          <Tooltip formatter={(v: number) => fmtHours(Number(v))} />
          <Bar dataKey="horas" fill="#d97706" />
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}
