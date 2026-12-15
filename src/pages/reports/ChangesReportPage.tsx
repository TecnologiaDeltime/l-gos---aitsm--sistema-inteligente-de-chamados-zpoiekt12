import { useCallback, useEffect, useState } from 'react'
import { useToast } from '@/hooks/use-toast'
import {
  buildChangesReportSummary,
  fmtDateTimeBR,
  loadChangesReportData,
  type ChangesReportData,
} from '@/services/change-catalog-report'
import { exportChangesReportPdf } from '@/lib/changes-report-pdf'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { FileDown, FileText, Layers, RefreshCw, ShieldCheck } from 'lucide-react'
import { format } from 'date-fns'

const nf = (v: number) => v.toLocaleString('pt-BR')

const fmtSla = (minutes?: number) => {
  const m = Number(minutes) || 0
  if (m <= 0) return '—'
  if (m < 60) return `${m} min`
  const h = Math.floor(m / 60)
  const rest = m % 60
  return rest > 0 ? `${h}h${String(rest).padStart(2, '0')}` : `${h}h`
}

function KpiCard({
  icon: Icon,
  label,
  value,
  hint,
}: {
  icon: React.ElementType
  label: string
  value: string | number
  hint?: string
}) {
  return (
    <Card>
      <CardHeader className="pb-1">
        <CardTitle className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
          <span className="flex h-7 w-7 items-center justify-center rounded-md bg-muted text-muted-foreground">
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

function CatalogTable({
  rows,
}: {
  rows: ChangesReportData['standard'] | ChangesReportData['normal']
}) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Referência</TableHead>
          <TableHead>Atividade de referência</TableHead>
          <TableHead>Nome</TableHead>
          <TableHead className="w-[100px]">SLA</TableHead>
          <TableHead className="w-[90px]">Prioridade</TableHead>
          <TableHead className="w-[90px]">Risco</TableHead>
          <TableHead className="w-[80px]">Situação</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((t) => (
          <TableRow key={t.id}>
            <TableCell className="font-medium">{t.reference_code || '—'}</TableCell>
            <TableCell>{t.reference_name || '—'}</TableCell>
            <TableCell>{t.name}</TableCell>
            <TableCell className="tabular-nums">{fmtSla(t.sla_minutes)}</TableCell>
            <TableCell>{t.default_priority || '—'}</TableCell>
            <TableCell>{t.default_risk_level || '—'}</TableCell>
            <TableCell>
              {t.active ? (
                <Badge variant="outline" className="text-[10px]">
                  Ativo
                </Badge>
              ) : (
                <Badge variant="secondary" className="text-[10px]">
                  Inativo
                </Badge>
              )}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

export default function ChangesReportPage() {
  const { toast } = useToast()
  const now = new Date()
  const [fromDate, setFromDate] = useState(
    format(new Date(now.getFullYear(), now.getMonth(), 1), 'yyyy-MM-dd'),
  )
  const [toDate, setToDate] = useState(format(now, 'yyyy-MM-dd'))
  const [data, setData] = useState<ChangesReportData | null>(null)
  const [loading, setLoading] = useState(false)
  const [loaded, setLoaded] = useState(false)

  const load = useCallback(
    async (start: string, end: string) => {
      setLoading(true)
      try {
        const d = await loadChangesReportData(start, end)
        setData(d)
        setLoaded(true)
      } catch (err) {
        console.error('Erro ao carregar relatório de mudanças', err)
        toast({
          title: 'Erro ao carregar relatório de mudanças',
          description: err instanceof Error ? err.message : 'Tente novamente.',
          variant: 'destructive',
        })
      } finally {
        setLoading(false)
      }
    },
    [toast],
  )

  useEffect(() => {
    void load(fromDate, toDate)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const handleExport = useCallback(async () => {
    if (!data) return
    try {
      await exportChangesReportPdf(data)
      toast({ title: 'PDF do relatório de mudanças gerado com sucesso.' })
    } catch (err) {
      console.error('Erro ao gerar PDF', err)
      toast({
        title: 'Erro ao gerar PDF do relatório',
        description: err instanceof Error ? err.message : 'Tente novamente.',
        variant: 'destructive',
      })
    }
  }, [data, toast])

  const summary = data ? buildChangesReportSummary(data) : null

  return (
    <div className="space-y-6 p-4 md:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="flex items-center gap-2 text-xl font-semibold tracking-tight">
            <Layers className="h-5 w-5 text-amber-500" aria-hidden />
            Relatório de Mudanças
          </h1>
          <p className="text-sm text-muted-foreground">
            Catálogos de mudança padrão e normal com SLA e atividade de referência (REF_XX), além
            das requisições de mudança (RDMs) registradas no período.
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={handleExport}
          disabled={!data || loading}
          aria-label="Exportar relatório de mudanças em PDF"
        >
          <FileDown className="mr-2 h-4 w-4" aria-hidden />
          Exportar PDF
        </Button>
      </div>

      <Card>
        <CardContent className="pt-4">
          <div className="flex flex-wrap items-end gap-3">
            <div className="space-y-1">
              <Label htmlFor="changes-from" className="text-xs font-medium text-muted-foreground">
                De
              </Label>
              <Input
                id="changes-from"
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="h-8 w-[150px] text-xs"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="changes-to" className="text-xs font-medium text-muted-foreground">
                Até
              </Label>
              <Input
                id="changes-to"
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="h-8 w-[150px] text-xs"
              />
            </div>
            <Button size="sm" onClick={() => void load(fromDate, toDate)} disabled={loading}>
              <RefreshCw className={`mr-2 h-4 w-4 ${loading ? 'animate-spin' : ''}`} aria-hidden />
              Apurar
            </Button>
          </div>
        </CardContent>
      </Card>

      {!loaded && loading ? (
        <div className="grid gap-4 md:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-24 rounded-xl" />
          ))}
        </div>
      ) : summary && data ? (
        <>
          <div className="grid gap-4 md:grid-cols-4">
            <KpiCard
              icon={FileText}
              label="Catálogo padrão"
              value={nf(summary.totalStandard)}
              hint={`${nf(summary.activeStandard)} ativos`}
            />
            <KpiCard
              icon={FileText}
              label="Catálogo normal"
              value={nf(summary.totalNormal)}
              hint={`${nf(summary.activeNormal)} ativos`}
            />
            <KpiCard
              icon={ShieldCheck}
              label="Itens com SLA"
              value={nf(summary.withSla)}
              hint="Padrão + normal"
            />
            <KpiCard
              icon={Layers}
              label="RDMs no período"
              value={nf(summary.totalRequests)}
              hint={`${fromDate} a ${toDate}`}
            />
          </div>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium">
                Catálogo de Mudança Padrão ({nf(data.standard.length)} itens)
              </CardTitle>
            </CardHeader>
            <CardContent>
              {data.standard.length === 0 ? (
                <p className="text-sm text-muted-foreground">Nenhum item cadastrado.</p>
              ) : (
                <CatalogTable rows={data.standard} />
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium">
                Catálogo de Mudança Normal ({nf(data.normal.length)} itens)
              </CardTitle>
            </CardHeader>
            <CardContent>
              {data.normal.length === 0 ? (
                <p className="text-sm text-muted-foreground">Nenhum item cadastrado.</p>
              ) : (
                <CatalogTable rows={data.normal} />
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium">
                RDMs registradas no período ({nf(data.changeRequests.length)})
              </CardTitle>
            </CardHeader>
            <CardContent>
              {data.changeRequests.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  Nenhuma requisição de mudança criada no período.
                </p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Número</TableHead>
                      <TableHead>Título</TableHead>
                      <TableHead className="w-[130px]">Status</TableHead>
                      <TableHead className="w-[90px]">Prioridade</TableHead>
                      <TableHead className="w-[90px]">Risco</TableHead>
                      <TableHead className="w-[150px]">Criada em</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.changeRequests.map((r) => (
                      <TableRow key={r.id}>
                        <TableCell className="font-medium">{r.change_number || '—'}</TableCell>
                        <TableCell>{r.title || '—'}</TableCell>
                        <TableCell>{r.status || '—'}</TableCell>
                        <TableCell>{r.priority || '—'}</TableCell>
                        <TableCell>{r.risk_level || '—'}</TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {fmtDateTimeBR(r.created)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </>
      ) : null}
    </div>
  )
}
