import { useEffect, useMemo, useState } from 'react'
import {
  Bot,
  CalendarClock,
  CircleSlash,
  FileSpreadsheet,
  FileText,
  History,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Zap,
} from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { ChartContainer, type ChartConfig } from '@/components/ui/chart'
import { PieChart, Pie, Cell, Tooltip, ResponsiveContainer } from 'recharts'
import { usePermissions } from '@/hooks/use-permissions'
import {
  ACCURACY_WINDOW_HOURS,
  fetchAgentDashboardData,
  fetchAgentTimeline,
  formatRelativeTime,
  type AgentStats,
  type AgentTimelineEntry,
} from '@/services/audit-logs'
import { AgentAvatar } from './AgentAvatar'
import { exportAgentsPdf, exportAgentsXlsx } from '@/lib/agents-report-export'
import { toast } from '@/hooks/use-toast'
import { cn } from '@/lib/utils'

// ============================================================================
// Painel de Agentes do Dashboard — deriva agentes/automações do audit_logs
// (origin agente/automacao). Permissão: dashboard.agents_dashboard_view.
// ============================================================================

type PeriodKey = '24h' | '7d' | '30d' | 'custom'

const PERIOD_OPTIONS: Array<{ key: PeriodKey; label: string; hours: number | null }> = [
  { key: '24h', label: '24 horas', hours: 24 },
  { key: '7d', label: '7 dias', hours: 24 * 7 },
  { key: '30d', label: '30 dias', hours: 24 * 30 },
  { key: 'custom', label: 'Personalizado', hours: null },
]

const ACTION_TYPE_LABELS: Record<string, string> = {
  criacao: 'Criação',
  atualizacao: 'Edição',
  exclusao: 'Exclusão',
}

const DONUT_COLORS = [
  'hsl(var(--chart-1))',
  'hsl(var(--chart-2))',
  'hsl(var(--chart-3))',
  'hsl(var(--chart-4))',
  'hsl(var(--chart-5))',
  '#8b5cf6',
  '#14b8a6',
  '#f43f5e',
]

function isoDaysAgo(hours: number): string {
  return new Date(Date.now() - hours * 3600_000).toISOString()
}

function formatDateTime(iso: string): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function StatusBadge({ online }: { online: boolean }) {
  return online ? (
    <Badge className="bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30 hover:bg-emerald-500/15 gap-1">
      <Zap className="h-3 w-3" /> Ligado
    </Badge>
  ) : (
    <Badge variant="outline" className="text-muted-foreground border-border gap-1">
      <CircleSlash className="h-3 w-3" /> Desligado
    </Badge>
  )
}

function AgentDetailDialog({
  agent,
  periodStartIso,
  periodEndIso,
  onClose,
}: {
  agent: AgentStats
  periodStartIso: string
  periodEndIso: string
  onClose: () => void
}) {
  const [entries, setEntries] = useState<AgentTimelineEntry[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const perPage = 30

  const load = async (p: number) => {
    setLoading(true)
    setError(null)
    try {
      const res = await fetchAgentTimeline(agent.name, periodStartIso, periodEndIso, p, perPage)
      setEntries(res.items)
      setTotal(res.totalItems)
      setPage(p)
    } catch (e: any) {
      setError(e?.message || 'Erro ao carregar a linha do tempo')
    } finally {
      setLoading(false)
    }
  }

  // Carrega a primeira página da linha do tempo ao abrir o diálogo.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {
    load(1)
  }, [])

  const totalPages = Math.max(1, Math.ceil(total / perPage))

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-2xl max-h-[85dvh] overflow-hidden flex flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-3">
            <AgentAvatar name={agent.name} size="sm" online={agent.online} />
            <span className="truncate">{agent.name}</span>
            <StatusBadge online={agent.online} />
          </DialogTitle>
          <DialogDescription>
            {agent.origin === 'automacao' ? 'Automação' : 'Agente'} · Última ação:{' '}
            {agent.lastActionAt ? formatDateTime(agent.lastActionAt) : 'sem registros no período'} (
            {agent.lastActionAt ? formatRelativeTime(agent.lastActionAt) : '—'})
          </DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-3 gap-3 text-center">
          <div className="rounded-lg border bg-muted/30 p-3">
            <p className="text-xl font-bold text-foreground tabular-nums">{agent.totalActions}</p>
            <p className="text-xs text-muted-foreground">Ações no período</p>
          </div>
          <div className="rounded-lg border bg-muted/30 p-3">
            <p className="text-xl font-bold text-foreground tabular-nums">
              {agent.performancePct.toFixed(1)}%
            </p>
            <p className="text-xs text-muted-foreground">Atuação</p>
          </div>
          <div className="rounded-lg border bg-muted/30 p-3">
            <p className="text-xl font-bold text-foreground tabular-nums">
              {agent.accuracyPct.toFixed(1)}%
            </p>
            <p className="text-xs text-muted-foreground">Acurácia</p>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto min-h-0 mt-2">
          <h4 className="text-sm font-semibold text-foreground flex items-center gap-1.5 mb-2">
            <History className="h-4 w-4 text-primary" /> Linha do tempo das ações
          </h4>
          {loading ? (
            <div className="py-10 flex items-center justify-center text-muted-foreground text-sm gap-2">
              <Loader2 className="h-4 w-4 animate-spin" /> Carregando ações...
            </div>
          ) : error ? (
            <div className="py-8 text-center text-sm text-red-600 dark:text-red-400">
              {error}
              <Button variant="outline" size="sm" className="ml-2" onClick={() => load(page)}>
                Tentar novamente
              </Button>
            </div>
          ) : entries.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">
              Nenhuma ação registrada para este agente no período.
            </p>
          ) : (
            <ol className="relative border-l border-border ml-2 space-y-4 pr-1">
              {entries.map((e) => (
                <li key={e.id} className="ml-4">
                  <span className="absolute -left-[5px] mt-1.5 h-2.5 w-2.5 rounded-full bg-primary" />
                  <p className="text-xs font-semibold text-foreground">
                    {ACTION_TYPE_LABELS[e.actionType] || e.action || e.actionType || 'Ação'}
                    {e.entityLabel ? <span className="font-normal"> — {e.entityLabel}</span> : null}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {formatDateTime(e.created)}
                    {e.entityCollection ? ` · ${e.entityCollection}` : ''}
                  </p>
                  {e.description ? (
                    <p className="text-xs text-muted-foreground/80 mt-0.5 line-clamp-2">
                      {e.description}
                    </p>
                  ) : null}
                </li>
              ))}
            </ol>
          )}
        </div>

        {total > perPage && !loading && (
          <div className="flex items-center justify-between pt-2 border-t border-border text-xs text-muted-foreground">
            <span>
              Página {page} de {totalPages} · {total} ações
            </span>
            <div className="flex gap-1">
              <Button
                variant="outline"
                size="sm"
                className="h-7"
                disabled={page <= 1}
                onClick={() => load(page - 1)}
              >
                Anterior
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="h-7"
                disabled={page >= totalPages}
                onClick={() => load(page + 1)}
              >
                Próxima
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}

export function AgentsDashboardSection() {
  const permissions = usePermissions()
  const hasAccess = permissions.canAccessItem('dashboard', 'agents_dashboard_view')

  const [period, setPeriod] = useState<PeriodKey>('24h')
  const [customDays, setCustomDays] = useState(7)
  const [data, setData] = useState<Awaited<ReturnType<typeof fetchAgentDashboardData>> | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [selected, setSelected] = useState<AgentStats | null>(null)
  const [exporting, setExporting] = useState<'pdf' | 'xlsx' | null>(null)
  const { startIso, endIso } = useMemo(() => {
    const opt = PERIOD_OPTIONS.find((p) => p.key === period)!
    const hours = opt.hours ?? customDays * 24
    return { startIso: isoDaysAgo(hours), endIso: new Date().toISOString() }
  }, [period, customDays])

  const load = async (isBackground = false) => {
    if (!isBackground) setLoading(true)
    setError(null)
    try {
      const res = await fetchAgentDashboardData(startIso, endIso)
      setData(res)
    } catch (e: any) {
      console.error('Falha ao carregar painel de agentes:', e)
      setError(e?.message || 'Erro ao carregar ações de agentes')
    } finally {
      setLoading(false)
    }
  }

  const donutData = useMemo(() => {
    if (!data) return []
    return data.agents.slice(0, 8).map((a, i) => ({
      name: a.name,
      value: a.totalActions,
      fill: DONUT_COLORS[i % DONUT_COLORS.length],
    }))
  }, [data])

  const chartConfig: ChartConfig = useMemo(() => {
    const cfg: ChartConfig = {}
    donutData.forEach((d, i) => {
      cfg[d.name] = { label: d.name, color: DONUT_COLORS[i % DONUT_COLORS.length] }
    })
    return cfg
  }, [donutData])

  useEffect(() => {
    load(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startIso, endIso])

  if (!hasAccess) {
    return (
      <Card className="itsm-card">
        <CardContent className="p-8 text-center text-sm text-muted-foreground">
          Você não possui permissão para visualizar o Painel de Agentes
          (dashboard.agents_dashboard_view). Solicite acesso a um administrador.
        </CardContent>
      </Card>
    )
  }

  const agents = data?.agents ?? []

  // Exportação usa os dados JÁ CARREGADOS (respeitam o filtro de período).
  const periodOpt = PERIOD_OPTIONS.find((p) => p.key === period)!
  const periodLabel = periodOpt.hours
    ? `Últimas ${periodOpt.hours}h`
    : `Personalizado (${customDays} ${customDays === 1 ? 'dia' : 'dias'})`

  const handleExport = async (kind: 'pdf' | 'xlsx') => {
    if (!data || exporting) return
    setExporting(kind)
    try {
      const input = {
        data,
        periodLabel,
        periodStartIso: startIso,
        periodEndIso: endIso,
      }
      const fileName = kind === 'pdf' ? await exportAgentsPdf(input) : exportAgentsXlsx(input)
      toast({
        title: 'Exportação concluída',
        description: `${fileName} gerado com sucesso.`,
      })
    } catch (e: any) {
      console.error('Falha ao exportar relatório de agentes:', e)
      toast({
        variant: 'destructive',
        title: 'Falha na exportação',
        description: e?.message || 'Não foi possível gerar o relatório.',
      })
    } finally {
      setExporting(null)
    }
  }

  return (
    <section className="space-y-4" aria-label="Painel de Agentes">
      {/* Cabeçalho + filtro de período */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold text-foreground flex items-center gap-2">
            <Bot className="h-5 w-5 text-primary" /> Agentes & Automações
          </h3>
          <p className="text-xs text-muted-foreground mt-0.5">
            Derivado do Log de Auditoria (origin agente/automação). Acurácia = ações sem correção
            humana em até {ACCURACY_WINDOW_HOURS}h.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex gap-1" role="group" aria-label="Período de análise">
            {PERIOD_OPTIONS.map((p) => (
              <Button
                key={p.key}
                size="sm"
                variant={period === p.key ? 'default' : 'outline'}
                className="h-7 text-xs px-2"
                aria-pressed={period === p.key}
                onClick={() => setPeriod(p.key)}
              >
                {p.label}
              </Button>
            ))}
          </div>
          {period === 'custom' && (
            <label className="flex items-center gap-1 text-xs text-muted-foreground">
              Dias:
              <input
                type="number"
                min={1}
                max={180}
                value={customDays}
                onChange={(e) => setCustomDays(Math.max(1, Number(e.target.value) || 1))}
                className="w-16 rounded-md border bg-background px-2 py-1 text-xs text-foreground"
                aria-label="Quantidade de dias do período personalizado"
              />
            </label>
          )}
          <Button
            variant="outline"
            size="sm"
            className="h-7 text-xs"
            disabled={loading || agents.length === 0 || exporting !== null}
            onClick={() => handleExport('pdf')}
            aria-label="Exportar relatório dos agentes em PDF"
          >
            {exporting === 'pdf' ? (
              <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />
            ) : (
              <FileText className="h-3.5 w-3.5 mr-1" />
            )}
            PDF
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="h-7 text-xs"
            disabled={loading || agents.length === 0 || exporting !== null}
            onClick={() => handleExport('xlsx')}
            aria-label="Exportar relatório dos agentes em Excel"
          >
            {exporting === 'xlsx' ? (
              <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />
            ) : (
              <FileSpreadsheet className="h-3.5 w-3.5 mr-1" />
            )}
            Excel
          </Button>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-red-600 dark:text-red-400 text-sm flex items-center justify-between">
          <span>Não foi possível carregar as ações de agentes: {error}</span>
          <Button variant="outline" size="sm" onClick={() => load(false)}>
            Tentar novamente
          </Button>
        </div>
      )}

      {/* Resumo */}
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <Card className="itsm-card">
          <CardContent className="p-4">
            <Bot className="h-5 w-5 text-primary" />
            <p className="text-2xl font-bold text-foreground tabular-nums mt-2">{agents.length}</p>
            <p className="text-xs text-muted-foreground">Agentes identificados</p>
          </CardContent>
        </Card>
        <Card className="itsm-card">
          <CardContent className="p-4">
            <Zap className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
            <p className="text-2xl font-bold text-foreground tabular-nums mt-2">
              {data?.onlineCount ?? 0}
            </p>
            <p className="text-xs text-muted-foreground">Ligados agora</p>
          </CardContent>
        </Card>
        <Card className="itsm-card">
          <CardContent className="p-4">
            <CalendarClock className="h-5 w-5 text-amber-600 dark:text-amber-400" />
            <p className="text-2xl font-bold text-foreground tabular-nums mt-2">
              {data?.totalActions ?? 0}
            </p>
            <p className="text-xs text-muted-foreground">Ações no período</p>
          </CardContent>
        </Card>
        <Card className="itsm-card">
          <CardContent className="p-4">
            <ShieldCheck className="h-5 w-5 text-sky-600 dark:text-sky-400" />
            <p className="text-2xl font-bold text-foreground tabular-nums mt-2">
              {agents.length > 0
                ? (agents.reduce((s, a) => s + a.accuracyPct, 0) / agents.length).toFixed(1)
                : '0.0'}
              %
            </p>
            <p className="text-xs text-muted-foreground">Acurácia média</p>
          </CardContent>
        </Card>
      </div>

      {/* Distribuição de atuação + lista de agentes */}
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="itsm-card lg:col-span-1">
          <CardContent className="p-4">
            <h4 className="text-sm font-semibold text-foreground mb-2">Distribuição de atuação</h4>
            {donutData.length === 0 ? (
              <p className="py-10 text-center text-sm text-muted-foreground">
                Sem ações de agentes no período.
              </p>
            ) : (
              <ChartContainer config={chartConfig} className="h-[220px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={donutData}
                      dataKey="value"
                      nameKey="name"
                      innerRadius="55%"
                      outerRadius="85%"
                      paddingAngle={2}
                      isAnimationActive={false}
                    >
                      {donutData.map((d) => (
                        <Cell key={d.name} fill={d.fill} />
                      ))}
                    </Pie>
                    <Tooltip
                      content={({ active, payload }) => {
                        if (!active || !payload?.length) return null
                        const d = payload[0]
                        const totalVal = donutData.reduce((s, x) => s + x.value, 0)
                        const pct =
                          totalVal > 0 ? ((Number(d.value) / totalVal) * 100).toFixed(1) : '0'
                        return (
                          <div className="rounded-lg border bg-card p-2 text-xs shadow-lg">
                            <p className="font-semibold">{d.name}</p>
                            <p>
                              {d.value} ações ({pct}%)
                            </p>
                          </div>
                        )
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </ChartContainer>
            )}
            {donutData.length > 0 && (
              <ul className="mt-2 space-y-1">
                {donutData.map((d) => (
                  <li
                    key={d.name}
                    className="flex items-center gap-2 text-xs text-muted-foreground"
                  >
                    <span
                      className="h-2.5 w-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: d.fill }}
                      aria-hidden="true"
                    />
                    <span className="truncate" title={d.name}>
                      {d.name}
                    </span>
                    <span className="ml-auto tabular-nums">
                      {data && data.totalActions > 0
                        ? ((d.value / data.totalActions) * 100).toFixed(1)
                        : '0.0'}
                      %
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card className="itsm-card lg:col-span-2">
          <CardContent className="p-4">
            <h4 className="text-sm font-semibold text-foreground mb-3">
              Agentes ({agents.length})
            </h4>
            {loading ? (
              <div className="py-12 flex items-center justify-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="h-5 w-5 animate-spin" /> Carregando agentes...
              </div>
            ) : agents.length === 0 ? (
              <div className="py-12 text-center">
                <Bot className="h-10 w-10 mx-auto text-muted-foreground/40" aria-hidden="true" />
                <p className="mt-3 text-sm font-medium text-foreground">
                  Nenhum agente atuou neste período
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Quando agentes ou automações executarem ações (origin agente/automação no Log de
                  Auditoria), elas aparecerão aqui. Tente ampliar o período do filtro.
                </p>
              </div>
            ) : (
              <ul className="space-y-2">
                {agents.map((a) => (
                  <li key={a.name}>
                    <button
                      type="button"
                      className={cn(
                        'w-full text-left rounded-lg border p-3 flex items-center gap-3 transition-colors',
                        'hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-primary outline-none',
                      )}
                      onClick={() => setSelected(a)}
                      aria-label={`Ver detalhes de ${a.name}`}
                    >
                      <AgentAvatar name={a.name} online={a.online} />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-semibold text-foreground truncate">
                            {a.name}
                          </span>
                          <StatusBadge online={a.online} />
                          {a.origin === 'automacao' && (
                            <Badge variant="outline" className="text-[10px] px-1.5">
                              Automação
                            </Badge>
                          )}
                        </div>
                        <p className="text-xs text-muted-foreground mt-0.5">
                          Última ação:{' '}
                          {a.lastActionAt
                            ? `${formatDateTime(a.lastActionAt)} (${formatRelativeTime(a.lastActionAt)})`
                            : 'sem registros'}
                        </p>
                      </div>
                      <div className="flex gap-4 text-right shrink-0">
                        <div>
                          <p className="text-sm font-bold text-foreground tabular-nums">
                            {a.performancePct.toFixed(1)}%
                          </p>
                          <p className="text-[10px] text-muted-foreground">Atuação</p>
                        </div>
                        <div>
                          <p className="text-sm font-bold text-foreground tabular-nums">
                            {a.accuracyPct.toFixed(1)}%
                          </p>
                          <p className="text-[10px] text-muted-foreground">Acurácia</p>
                        </div>
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>

      {selected && (
        <AgentDetailDialog
          agent={selected}
          periodStartIso={startIso}
          periodEndIso={endIso}
          onClose={() => setSelected(null)}
        />
      )}
    </section>
  )
}
