import { useState, useEffect } from 'react'
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Copy,
  Info,
  KeyRound,
  RefreshCw,
  Save,
  Send,
  Server,
  Layers,
  ShieldCheck,
  Inbox,
} from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Badge } from '@/components/ui/badge'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useToast } from '@/hooks/use-toast'
import pb from '@/lib/pocketbase/client'
import {
  zabbixMonitoringService,
  zabbixWebhookUrl,
  ZabbixSettings,
  ZabbixIngestLogEntry,
  ZabbixSimulationResult,
} from '@/services/zabbix-monitoring'

interface SimpleItem {
  id: string
  name: string
}

interface ZabbixSettingsTabProps {
  canConfigure?: boolean
}

const SEVERITY_LABELS: Record<number, string> = {
  0: 'Not classified',
  1: 'Information',
  2: 'Warning',
  3: 'Average',
  4: 'High',
  5: 'Disaster',
}

const RESULT_BADGE: Record<string, { label: string; className: string }> = {
  ticket_created: {
    label: 'Chamado criado',
    className: 'bg-emerald-500/15 text-emerald-600 border-emerald-500/30',
  },
  deduplicated: {
    label: 'Deduplicado',
    className: 'bg-amber-500/15 text-amber-600 border-amber-500/30',
  },
  resolved_accompaniment: {
    label: 'Resolved: acompanhamento',
    className: 'bg-sky-500/15 text-sky-600 border-sky-500/30',
  },
  resolved_without_ticket: {
    label: 'Resolved sem chamado',
    className: 'bg-muted text-muted-foreground',
  },
  resolved_no_system_user: {
    label: 'Resolved sem usuário',
    className: 'bg-red-500/10 text-red-600 border-red-500/30',
  },
  deduplicated_no_system_user: {
    label: 'Deduplicado sem usuário',
    className: 'bg-red-500/10 text-red-600 border-red-500/30',
  },
}

function formatDate(value: string): string {
  if (!value) return '—'
  try {
    return new Date(value).toLocaleString('pt-BR')
  } catch {
    return value
  }
}

export function ZabbixSettingsTab({ canConfigure = true }: ZabbixSettingsTabProps) {
  const { toast } = useToast()
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)
  const [settings, setSettings] = useState<ZabbixSettings>({
    zabbix_enabled: false,
    zabbix_webhook_token: '',
    zabbix_default_priority: 'Média',
    zabbix_default_queue: '',
    zabbix_default_category: '',
    zabbix_default_company: '',
    zabbix_dedup_hours: 24,
  })

  // Listas para seleção
  const [queues, setQueues] = useState<SimpleItem[]>([])
  const [categories, setCategories] = useState<SimpleItem[]>([])
  const [companies, setCompanies] = useState<SimpleItem[]>([])

  // Log de ingestão
  const [ingestLog, setIngestLog] = useState<ZabbixIngestLogEntry[]>([])
  const [logLoading, setLogLoading] = useState(false)

  // Estado de simulação
  const [testHost, setTestHost] = useState('SRV-DC01.corp.local')
  const [testTrigger, setTestTrigger] = useState('Alta utilização de CPU (> 95%)')
  const [testSeverity, setTestSeverity] = useState('4')
  const [testEventValue, setTestEventValue] = useState<'PROBLEM' | 'RESOLVED'>('PROBLEM')
  const [testMessage, setTestMessage] = useState('CPU utilization is too high on host')
  const [testResult, setTestResult] = useState<ZabbixSimulationResult | null>(null)

  useEffect(() => {
    loadAll()
  }, [])

  const loadAll = async () => {
    try {
      setLoading(true)
      const [st, qList, cList, compList, log] = await Promise.all([
        zabbixMonitoringService.getSettings(),
        pb.collection('queues').getFullList<SimpleItem>({ sort: 'name', requestKey: null }),
        pb.collection('tkt_categories').getFullList<SimpleItem>({ sort: 'name', requestKey: null }),
        pb.collection('companies').getFullList<any>({ sort: 'trade_name', requestKey: null }),
        zabbixMonitoringService.getIngestLog(25).catch(() => []),
      ])

      const mappedCompanies: SimpleItem[] = (compList || []).map((c: any) => ({
        id: c.id,
        name: c.trade_name || c.legal_name || c.name || 'Empresa',
      }))

      setSettings(st)
      setQueues(qList)
      setCategories(cList)
      setCompanies(mappedCompanies)
      setIngestLog(log)
    } catch (e: any) {
      toast({
        title: 'Erro ao carregar configurações',
        description: e.message || 'Falha ao buscar dados da integração Zabbix.',
        variant: 'destructive',
      })
    } finally {
      setLoading(false)
    }
  }

  const refreshLog = async () => {
    try {
      setLogLoading(true)
      setIngestLog(await zabbixMonitoringService.getIngestLog(25))
    } catch (e: any) {
      toast({
        title: 'Erro ao recarregar log',
        description: e.message || 'Falha ao buscar o log de ingestão.',
        variant: 'destructive',
      })
    } finally {
      setLogLoading(false)
    }
  }

  const handleSave = async () => {
    if (!canConfigure) return
    try {
      setSaving(true)
      const updated = await zabbixMonitoringService.saveSettings(settings)
      setSettings(updated)
      toast({
        title: 'Configurações salvas com sucesso',
        description: 'Os parâmetros da integração Zabbix foram atualizados no sistema.',
      })
    } catch (e: any) {
      toast({
        title: 'Erro ao salvar',
        description: e.message || 'Não foi possível salvar as configurações.',
        variant: 'destructive',
      })
    } finally {
      setSaving(false)
    }
  }

  const generateRandomToken = () => {
    if (!canConfigure) return
    const rand =
      Math.random().toString(36).substring(2, 12) + Math.random().toString(36).substring(2, 12)
    setSettings((prev) => ({ ...prev, zabbix_webhook_token: `zbx_${rand}` }))
  }

  const webhookUrl = zabbixWebhookUrl(settings.zabbix_webhook_token || '')

  const handleCopyWebhookUrl = () => {
    navigator.clipboard.writeText(webhookUrl)
    toast({
      title: 'URL copiada!',
      description: 'A URL do Webhook com o token foi copiada para a área de transferência.',
    })
  }

  const handleCopyToken = () => {
    if (!settings.zabbix_webhook_token) return
    navigator.clipboard.writeText(settings.zabbix_webhook_token)
    toast({
      title: 'Token copiado!',
      description: 'O token de autenticação do webhook Zabbix foi copiado.',
    })
  }

  const handleRunTest = async () => {
    try {
      setTesting(true)
      setTestResult(null)
      const res = await zabbixMonitoringService.simulateWebhookEvent({
        token: settings.zabbix_webhook_token,
        host: testHost,
        triggerName: testTrigger,
        severity: Number(testSeverity) || 0,
        eventValue: testEventValue,
        message: testEventValue === 'RESOLVED' ? 'Trigger normalizada' : testMessage,
      })
      setTestResult(res)
      if (res.ok) {
        toast({
          title: 'Simulação executada com sucesso',
          description: `Ação realizada: ${res.action} (${res.message || 'OK'})`,
        })
        refreshLog()
      } else {
        toast({
          title: 'Aviso na simulação',
          description: res.error || res.message || 'O webhook não concluiu a ação.',
          variant: 'destructive',
        })
      }
    } catch (e: any) {
      toast({
        title: 'Erro ao disparar simulação',
        description: e.message || 'Falha de comunicação com o endpoint de webhook.',
        variant: 'destructive',
      })
    } finally {
      setTesting(false)
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center p-12 text-muted-foreground">
        <RefreshCw className="w-5 h-5 animate-spin mr-2" />
        Carregando parâmetros da integração Zabbix...
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {/* Header e Status Principal */}
      <Card>
        <CardHeader className="flex flex-row items-start justify-between gap-4 pb-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Server className="w-5 h-5 text-amber-500" />
              <CardTitle className="text-xl">Integração com Monitoramento Zabbix</CardTitle>
              {settings.zabbix_enabled ? (
                <Badge variant="default" className="bg-emerald-600 hover:bg-emerald-700">
                  Ativo
                </Badge>
              ) : (
                <Badge variant="secondary">Inativo</Badge>
              )}
            </div>
            <CardDescription>
              Abertura automática de chamados, deduplicação por host + trigger e acompanhamento de
              eventos resolved a partir dos alertas disparados pelo Zabbix.
            </CardDescription>
          </div>
          {canConfigure && (
            <Button onClick={handleSave} disabled={saving} className="gap-2">
              <Save className="w-4 h-4" />
              {saving ? 'Salvando...' : 'Salvar Alterações'}
            </Button>
          )}
        </CardHeader>

        <CardContent className="space-y-6">
          <div className="flex items-center justify-between p-4 border rounded-lg bg-muted/30">
            <div className="space-y-0.5">
              <div className="text-base font-medium flex items-center gap-2">
                <Activity className="w-4 h-4 text-primary" />
                Habilitar Abertura Automática por Alertas do Zabbix
              </div>
              <p className="text-sm text-muted-foreground">
                Quando ativado, os eventos PROBLEM recebidos no webhook abrem chamados
                automaticamente ou agrupam no chamado em aberto; eventos RESOLVED registram
                acompanhamento sem fechar.
              </p>
            </div>
            <Switch
              disabled={!canConfigure}
              checked={settings.zabbix_enabled}
              onCheckedChange={(val) => setSettings((prev) => ({ ...prev, zabbix_enabled: val }))}
            />
          </div>

          {/* URL e Token do Webhook */}
          <div className="space-y-3 p-4 border rounded-lg bg-card">
            <div className="flex items-center justify-between">
              <Label className="text-sm font-semibold flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-amber-500" />
                URL do Webhook (Cole no Media Type / Webhook do Zabbix)
              </Label>
              {canConfigure && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={generateRandomToken}
                  className="h-8 text-xs text-muted-foreground hover:text-foreground"
                >
                  <RefreshCw className="w-3.5 h-3.5 mr-1" />
                  Gerar novo token
                </Button>
              )}
            </div>

            <div className="flex items-center gap-2">
              <Input
                readOnly
                value={webhookUrl}
                className="font-mono text-xs bg-muted/50 cursor-pointer"
                onClick={handleCopyWebhookUrl}
                onFocus={(e) => e.currentTarget.select()}
                aria-label="URL do webhook Zabbix"
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleCopyWebhookUrl}
                className="gap-1.5 shrink-0"
              >
                <Copy className="w-4 h-4" />
                Copiar URL
              </Button>
            </div>

            <div className="flex items-center gap-2">
              <Input
                readOnly
                value={settings.zabbix_webhook_token || '(token não gerado — salve para gerar)'}
                className="font-mono text-xs bg-muted/50 cursor-pointer"
                onClick={handleCopyToken}
                onFocus={(e) => e.currentTarget.select()}
                aria-label="Token do webhook Zabbix"
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleCopyToken}
                disabled={!settings.zabbix_webhook_token}
                className="gap-1.5 shrink-0"
              >
                <Copy className="w-4 h-4" />
                Copiar Token
              </Button>
            </div>

            <p className="text-xs text-muted-foreground flex items-center gap-1.5">
              <Info className="w-3.5 h-3.5 text-blue-500 shrink-0" />
              No Zabbix, crie um <strong>Media Type</strong> do tipo Webhook (ou uma Ação com
              operação de mensagem via script) enviando POST JSON para esta URL, com o token em{' '}
              <code>?token=</code> ou no header <code>X-Zabbix-Token</code>.
            </p>
          </div>
        </CardContent>
      </Card>

      {/* Destino Padrão e Anti-Duplicidade */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <Card>
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <Layers className="w-4 h-4 text-primary" />
              Destino e Parâmetros Padrão do Chamado
            </CardTitle>
            <CardDescription>
              Fila, categoria, prioridade e cliente atribuídos aos chamados automáticos gerados pelo
              Zabbix.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label className="text-xs">Fila de Atendimento Padrão</Label>
              <Select
                disabled={!canConfigure}
                value={settings.zabbix_default_queue || 'none'}
                onValueChange={(val) =>
                  setSettings((p) => ({ ...p, zabbix_default_queue: val === 'none' ? '' : val }))
                }
              >
                <SelectTrigger>
                  <SelectValue placeholder="Selecione a fila de destino" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Nenhuma fila (Triagem geral)</SelectItem>
                  {queues.map((q) => (
                    <SelectItem key={q.id} value={q.id}>
                      {q.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label className="text-xs">Categoria / Atividade Padrão</Label>
              <Select
                disabled={!canConfigure}
                value={settings.zabbix_default_category || 'none'}
                onValueChange={(val) =>
                  setSettings((p) => ({ ...p, zabbix_default_category: val === 'none' ? '' : val }))
                }
              >
                <SelectTrigger>
                  <SelectValue placeholder="Selecione a categoria" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Sem categoria pré-definida</SelectItem>
                  {categories.map((a) => (
                    <SelectItem key={a.id} value={a.id}>
                      {a.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label className="text-xs">Prioridade do Chamado Automático</Label>
              <Select
                disabled={!canConfigure}
                value={settings.zabbix_default_priority}
                onValueChange={(val: any) =>
                  setSettings((p) => ({ ...p, zabbix_default_priority: val }))
                }
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Baixa">Baixa (usa severidade do evento)</SelectItem>
                  <SelectItem value="Média">Média (Recomendado)</SelectItem>
                  <SelectItem value="Alta">Alta</SelectItem>
                  <SelectItem value="Crítica">Crítica</SelectItem>
                </SelectContent>
              </Select>
              <p className="text-[11px] text-muted-foreground">
                A severidade do evento (0–5) é mapeada automaticamente: 4–5 → Crítica, 3 → Alta, 2 →
                Média, 0–1 → Baixa. A prioridade padrão acima sobrepõe o mapeamento quando definida.
              </p>
            </div>

            <div className="space-y-2">
              <Label className="text-xs">Cliente Padrão (Fallback)</Label>
              <Select
                disabled={!canConfigure}
                value={settings.zabbix_default_company || 'none'}
                onValueChange={(val) =>
                  setSettings((p) => ({ ...p, zabbix_default_company: val === 'none' ? '' : val }))
                }
              >
                <SelectTrigger>
                  <SelectValue placeholder="Selecione o cliente de fallback" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Primeira empresa do sistema</SelectItem>
                  {companies.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-primary" />
              Anti-Duplicidade
            </CardTitle>
            <CardDescription>
              Controle de alertas repetidos do mesmo host + trigger.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            <div className="space-y-2">
              <Label className="text-xs">Janela de Deduplicação de Alertas (em horas)</Label>
              <div className="flex items-center gap-3">
                <Input
                  type="number"
                  min={1}
                  max={720}
                  disabled={!canConfigure}
                  value={settings.zabbix_dedup_hours}
                  onChange={(e) =>
                    setSettings((p) => ({
                      ...p,
                      zabbix_dedup_hours: Math.max(1, Number(e.target.value) || 1),
                    }))
                  }
                  className="w-28"
                />
                <span className="text-xs text-muted-foreground">horas de janela</span>
              </div>
              <p className="text-xs text-muted-foreground">
                Alertas repetidos do mesmo host + trigger dentro deste período não abrem novo
                chamado; em vez disso, registram uma nova interação no chamado em aberto.
              </p>
            </div>

            <div className="p-3 border rounded-lg bg-blue-500/10 border-blue-500/20 text-xs text-blue-900 dark:text-blue-200 space-y-1">
              <div className="font-semibold flex items-center gap-1.5">
                <Info className="w-3.5 h-3.5" /> Atribuição Automática Integrada
              </div>
              <p>
                Os chamados gerados são automaticamente direcionados aos operadores da fila pelo{' '}
                <strong>Agente de Distribuição Automática</strong> e seus membros recebem
                notificação in-app em tempo real.
              </p>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Log de Ingestão */}
      <Card>
        <CardHeader className="flex flex-row items-start justify-between gap-4">
          <div className="space-y-1">
            <CardTitle className="text-base flex items-center gap-2">
              <Inbox className="w-4 h-4 text-primary" />
              Log de Ingestão Zabbix (últimos eventos recebidos)
            </CardTitle>
            <CardDescription>
              Todo evento recebido no webhook é registrado aqui, com resultado (chamado criado,
              deduplicado, resolved) e chamado vinculado.
            </CardDescription>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={refreshLog}
            disabled={logLoading}
            className="gap-1.5 shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${logLoading ? 'animate-spin' : ''}`} />
            Atualizar
          </Button>
        </CardHeader>
        <CardContent>
          <div className="border rounded-lg overflow-hidden max-h-80 overflow-y-auto">
            <table className="w-full text-xs">
              <thead className="bg-muted text-muted-foreground border-b sticky top-0">
                <tr>
                  <th className="py-2 px-3 text-left font-medium">Data/Hora</th>
                  <th className="py-2 px-3 text-left font-medium">Host</th>
                  <th className="py-2 px-3 text-left font-medium">Trigger</th>
                  <th className="py-2 px-3 text-left font-medium">Severidade</th>
                  <th className="py-2 px-3 text-left font-medium">Resultado</th>
                  <th className="py-2 px-3 text-left font-medium">Chamado</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {ingestLog.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-4 text-center text-muted-foreground">
                      Nenhum evento recebido ainda. Use o simulador abaixo ou configure o Zabbix.
                    </td>
                  </tr>
                ) : (
                  ingestLog.map((entry) => {
                    const badge = RESULT_BADGE[entry.result]
                    return (
                      <tr key={entry.id} className="hover:bg-muted/40">
                        <td className="py-2 px-3 whitespace-nowrap">{formatDate(entry.created)}</td>
                        <td className="py-2 px-3 font-medium">
                          {entry.host || '—'}
                          {entry.host_ip ? (
                            <span className="text-muted-foreground"> ({entry.host_ip})</span>
                          ) : null}
                        </td>
                        <td className="py-2 px-3 text-muted-foreground max-w-48 truncate">
                          {entry.trigger_name || '—'}
                        </td>
                        <td className="py-2 px-3 whitespace-nowrap">
                          {SEVERITY_LABELS[entry.severity] || entry.severity}
                        </td>
                        <td className="py-2 px-3">
                          {badge ? (
                            <Badge variant="outline" className={`text-[10px] ${badge.className}`}>
                              {badge.label}
                            </Badge>
                          ) : (
                            <span className="text-muted-foreground">{entry.result || '—'}</span>
                          )}
                        </td>
                        <td className="py-2 px-3 whitespace-nowrap">
                          {entry.ticket_number ? `#${entry.ticket_number}` : '—'}
                        </td>
                      </tr>
                    )
                  })
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      {/* Simulação e Teste de Evento */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <Send className="w-4 h-4 text-amber-500" />
            Enviar Evento de Teste (Simulador Zabbix)
          </CardTitle>
          <CardDescription>
            Simule o envio de um evento do Zabbix para testar a criação de chamado, deduplicação e o
            acompanhamento de eventos resolved.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="space-y-1">
              <Label className="text-xs">Host</Label>
              <Input
                value={testHost}
                onChange={(e) => setTestHost(e.target.value)}
                className="h-8 text-xs"
                placeholder="Ex: SRV-DC01.corp.local"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Trigger</Label>
              <Input
                value={testTrigger}
                onChange={(e) => setTestTrigger(e.target.value)}
                className="h-8 text-xs"
                placeholder="Ex: Alta utilização de CPU"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Severidade (0–5)</Label>
              <Select value={testSeverity} onValueChange={setTestSeverity}>
                <SelectTrigger className="h-8 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="0">0 — Not classified</SelectItem>
                  <SelectItem value="1">1 — Information</SelectItem>
                  <SelectItem value="2">2 — Warning</SelectItem>
                  <SelectItem value="3">3 — Average</SelectItem>
                  <SelectItem value="4">4 — High</SelectItem>
                  <SelectItem value="5">5 — Disaster</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-xs">Tipo de Evento</Label>
              <Select value={testEventValue} onValueChange={(val: any) => setTestEventValue(val)}>
                <SelectTrigger className="h-8 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="PROBLEM">
                    PROBLEM (Cria chamado ou adiciona interação)
                  </SelectItem>
                  <SelectItem value="RESOLVED">RESOLVED (Registra acompanhamento)</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Mensagem</Label>
              <Input
                value={testMessage}
                onChange={(e) => setTestMessage(e.target.value)}
                className="h-8 text-xs"
                placeholder="Ex: CPU utilization is too high"
              />
            </div>
          </div>

          <div className="flex items-center justify-between pt-2">
            <div className="text-xs text-muted-foreground flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 text-amber-500" />
              O teste executa o webhook real com o token atual (salve antes de testar um token
              novo).
            </div>
            <Button type="button" disabled={testing} onClick={handleRunTest} className="gap-2">
              <Send className="w-4 h-4" />
              {testing ? 'Disparando...' : 'Enviar Evento de Teste'}
            </Button>
          </div>

          {/* Resultado da Simulação */}
          {testResult && (
            <div
              className={`p-4 rounded-lg border text-xs space-y-1 ${
                testResult.ok
                  ? 'bg-emerald-500/10 border-emerald-500/30'
                  : 'bg-red-500/10 border-red-500/30'
              }`}
            >
              <div className="font-semibold flex items-center gap-2">
                {testResult.ok ? (
                  <>
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                    Resposta do Webhook: Sucesso ({testResult.action})
                  </>
                ) : (
                  <>
                    <AlertTriangle className="w-4 h-4 text-red-600" />
                    Resposta do Webhook: Atenção / Erro
                  </>
                )}
              </div>
              <p className="text-muted-foreground">{testResult.message || testResult.error}</p>
              {testResult.ticket_number && (
                <div className="font-medium pt-1">
                  Número do Chamado:{' '}
                  <span className="text-foreground font-bold">#{testResult.ticket_number}</span>
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
