import { useEffect, useState, useCallback } from 'react'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Switch } from '@/components/ui/switch'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { useToast } from '@/hooks/use-toast'
import { Loader2, MessageCircle, PlugZap, Save, Users, Clock } from 'lucide-react'
import {
  WHATSAPP_CONNECTION_STATE,
  WHATSAPP_EVENT_CATALOG,
  getWhatsappChannelConfig,
  getWhatsappEventConfigs,
  getWhatsappQueue,
  saveWhatsappChannelConfig,
  saveWhatsappEventConfig,
  enqueueWhatsappNotification,
  renderWhatsappTemplate,
  whatsappEventLabel,
  type WhatsappEventConfig,
  type WhatsappQueueItem,
} from '@/services/whatsapp-notifications'

const VARIABLES = [
  '{{ticket}}',
  '{{cliente}}',
  '{{status}}',
  '{{prioridade}}',
  '{{prazo}}',
  '{{operador}}',
  '{{periodo}}',
  '{{cutoff}}',
  '{{janela}}',
  '{{link}}',
]

const STATUS_BADGE: Record<string, string> = {
  pendente: 'bg-amber-500/15 text-amber-600 border-amber-500/30',
  simulada: 'bg-sky-500/15 text-sky-600 border-sky-500/30',
  enviada: 'bg-emerald-500/15 text-emerald-600 border-emerald-500/30',
  erro: 'bg-red-500/15 text-red-600 border-red-500/30',
}

interface Props {
  canConfigure: boolean
  canEdit: boolean
}

export function WhatsappNotificationsTab({ canConfigure, canEdit }: Props) {
  const { toast } = useToast()
  const readOnly = !canConfigure && !canEdit

  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [channelEnabled, setChannelEnabled] = useState(false)
  const [channelId, setChannelId] = useState('')
  const [eventConfigs, setEventConfigs] = useState<WhatsappEventConfig[]>([])
  const [templates, setTemplates] = useState<Record<string, string>>({})
  const [queue, setQueue] = useState<WhatsappQueueItem[]>([])
  const [queueLoading, setQueueLoading] = useState(true)
  const [simulating, setSimulating] = useState(false)

  const loadQueue = useCallback(async () => {
    setQueueLoading(true)
    const q = await getWhatsappQueue(200)
    setQueue(q)
    setQueueLoading(false)
  }, [])

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const [cfg, evts, q] = await Promise.all([
        getWhatsappChannelConfig(),
        getWhatsappEventConfigs(),
        getWhatsappQueue(200),
      ])
      if (cancelled) return
      setChannelEnabled(cfg.enabled)
      setChannelId(cfg.id)
      setEventConfigs(evts)
      const t: Record<string, string> = {}
      for (const def of WHATSAPP_EVENT_CATALOG) {
        const found = evts.find((e) => e.event_key === def.key)
        t[def.key] = found?.template ?? def.defaultTemplate
      }
      setTemplates(t)
      setQueue(q)
      setQueueLoading(false)
      setLoading(false)
    })()
    return () => {
      cancelled = true
    }
  }, [])

  const handleToggleChannel = async (checked: boolean) => {
    setChannelEnabled(checked)
    setSaving(true)
    try {
      await saveWhatsappChannelConfig(checked)
      toast({
        title: checked ? 'Canal WhatsApp ativado' : 'Canal WhatsApp desativado',
        description: checked
          ? 'Eventos habilitados serão enfileirados (ainda sem envio real — canal desconectado).'
          : 'Nenhuma notificação será enfileirada.',
      })
    } catch (_) {
      setChannelEnabled(!checked)
      toast({
        title: 'Erro ao salvar',
        description: 'Não foi possível salvar o estado do canal.',
        variant: 'destructive',
      })
    } finally {
      setSaving(false)
    }
  }

  const handleToggleEvent = async (eventKey: string, checked: boolean) => {
    setEventConfigs((prev) => {
      const found = prev.find((e) => e.event_key === eventKey)
      if (found) {
        return prev.map((e) => (e.event_key === eventKey ? { ...e, enabled: checked } : e))
      }
      const def = WHATSAPP_EVENT_CATALOG.find((e) => e.key === eventKey)
      return [
        ...prev,
        {
          id: '',
          event_key: eventKey,
          label: def?.label,
          enabled: checked,
          template: templates[eventKey] || def?.defaultTemplate || '',
          created: '',
          updated: '',
        },
      ]
    })
    setSaving(true)
    try {
      await saveWhatsappEventConfig(eventKey, { enabled: checked })
    } catch (_) {
      toast({
        title: 'Erro ao salvar evento',
        description: 'Não foi possível salvar o estado do evento ' + whatsappEventLabel(eventKey),
        variant: 'destructive',
      })
    } finally {
      setSaving(false)
    }
  }

  const handleSaveTemplate = async (eventKey: string) => {
    setSaving(true)
    try {
      await saveWhatsappEventConfig(eventKey, { template: templates[eventKey] || '' })
      toast({ title: 'Template salvo', description: whatsappEventLabel(eventKey) })
    } catch (_) {
      toast({
        title: 'Erro ao salvar template',
        description: 'Não foi possível salvar o template do evento.',
        variant: 'destructive',
      })
    } finally {
      setSaving(false)
    }
  }

  const handleSimulate = async () => {
    setSimulating(true)
    try {
      const def = WHATSAPP_EVENT_CATALOG[0]
      const rendered = renderWhatsappTemplate(templates[def.key] || def.defaultTemplate, {
        ticket: '#TESTE-0001',
        cliente: 'Cliente de Exemplo',
        status: 'Novo',
        prioridade: 'Média',
        prazo: '—',
        operador: 'Operador de Teste',
        titulo: 'Simulação de notificação',
      })
      const item = await enqueueWhatsappNotification({
        event_key: def.key,
        ticket_number: '#TESTE-0001',
        recipient: '—',
        recipient_name: 'Teste manual',
        message: rendered,
        simulate: true,
      })
      if (item) {
        setQueue((prev) => [item, ...prev].slice(0, 200))
        toast({
          title: 'Notificação simulada enfileirada',
          description: 'Nada é enviado de verdade — o canal está desconectado.',
        })
      } else {
        toast({
          title: 'Erro ao enfileirar',
          description: 'Não foi possível criar o registro na fila.',
          variant: 'destructive',
        })
      }
    } finally {
      setSimulating(false)
    }
  }

  const isEventEnabled = (key: string) => !!eventConfigs.find((e) => e.event_key === key)?.enabled

  return (
    <div className="space-y-6">
      {/* Estado de conexão do canal */}
      <Alert className="border-amber-500/40 bg-amber-500/5">
        <PlugZap className="h-4 w-4 text-amber-500" />
        <AlertTitle className="text-amber-600 dark:text-amber-400">
          Canal WhatsApp — {WHATSAPP_CONNECTION_STATE.label}
        </AlertTitle>
        <AlertDescription className="text-muted-foreground">
          A conexão real do WhatsApp é feita pelo administrador da organização via Conectores.
          Enquanto não estiver conectada, os eventos habilitados apenas entram na fila com status
          "pendente — sem conexão" e nada é enviado de verdade.
        </AlertDescription>
      </Alert>

      {/* Toggle geral do canal */}
      <Card className="itsm-card">
        <CardHeader className="border-b border-slate-200 dark:border-slate-800">
          <CardTitle className="flex items-center gap-2 text-base font-semibold">
            <MessageCircle className="h-4 w-4 text-emerald-500" />
            Notificações por WhatsApp
          </CardTitle>
          <CardDescription>
            Ativa o canal de notificações de eventos de chamados por WhatsApp.
          </CardDescription>
        </CardHeader>
        <CardContent className="pt-4 space-y-4">
          <div className="flex items-center justify-between gap-4">
            <Label htmlFor="whatsapp-channel-toggle" className="text-sm font-medium">
              Canal de notificações por WhatsApp
            </Label>
            <div className="flex items-center gap-2">
              {saving && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
              <Switch
                id="whatsapp-channel-toggle"
                checked={channelEnabled}
                disabled={readOnly || (channelEnabled && !channelId && loading)}
                onCheckedChange={handleToggleChannel}
              />
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Badge variant="outline" className="border-red-500/30 text-red-600 bg-red-500/10">
              ● Desconectado
            </Badge>
            <span className="text-xs text-muted-foreground">
              Aguardando conexão pelo administrador da organização (Conectores)
            </span>
          </div>
        </CardContent>
      </Card>

      {/* Eventos notificáveis */}
      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-24 w-full" />
          ))}
        </div>
      ) : (
        <div className="space-y-3">
          {WHATSAPP_EVENT_CATALOG.map((def) => (
            <Card key={def.key} className="itsm-card">
              <CardContent className="p-4 space-y-3">
                <div className="flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-sm font-medium">{def.label}</p>
                    <p className="text-xs text-muted-foreground font-mono">{def.key}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    {!isEventEnabled(def.key) && (
                      <Badge variant="outline" className="text-muted-foreground">
                        desligado
                      </Badge>
                    )}
                    <Switch
                      id={`whatsapp-event-${def.key}`}
                      aria-label={`Notificar ${def.label} por WhatsApp`}
                      checked={isEventEnabled(def.key)}
                      disabled={readOnly}
                      onCheckedChange={(v) => handleToggleEvent(def.key, v)}
                    />
                  </div>
                </div>
                <div className="space-y-2">
                  <Label
                    htmlFor={`whatsapp-template-${def.key}`}
                    className="text-xs font-medium text-muted-foreground"
                  >
                    Template da mensagem
                  </Label>
                  <Textarea
                    id={`whatsapp-template-${def.key}`}
                    value={templates[def.key] ?? ''}
                    onChange={(e) =>
                      setTemplates((prev) => ({ ...prev, [def.key]: e.target.value }))
                    }
                    disabled={readOnly}
                    rows={3}
                    className="font-mono text-xs"
                  />
                  <div className="flex flex-wrap items-center gap-1.5">
                    {VARIABLES.map((v) => (
                      <button
                        key={v}
                        type="button"
                        disabled={readOnly}
                        onClick={() =>
                          setTemplates((prev) => ({
                            ...prev,
                            [def.key]: (prev[def.key] || '') + v,
                          }))
                        }
                        className="text-[10px] font-mono px-1.5 py-0.5 rounded border border-border bg-secondary/60 hover:bg-secondary disabled:opacity-50"
                      >
                        {v}
                      </button>
                    ))}
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="ml-auto h-7 text-xs"
                      disabled={readOnly || saving}
                      onClick={() => handleSaveTemplate(def.key)}
                    >
                      <Save className="h-3 w-3 mr-1" />
                      Salvar template
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Fila de saída */}
      <Card className="itsm-card">
        <CardHeader className="border-b border-slate-200 dark:border-slate-800">
          <CardTitle className="flex items-center gap-2 text-base font-semibold">
            <Users className="h-4 w-4 text-primary" />
            Fila de saída de notificações
          </CardTitle>
          <CardDescription>
            Eventos de chamados enfileirados. Nada é enviado de verdade — canal desconectado.
          </CardDescription>
        </CardHeader>
        <CardContent className="pt-4 space-y-4">
          <div className="flex items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={simulating || readOnly}
              onClick={handleSimulate}
            >
              {simulating ? (
                <Loader2 className="h-3 w-3 mr-1.5 animate-spin" />
              ) : (
                <MessageCircle className="h-3 w-3 mr-1.5" />
              )}
              Simular notificação
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={loadQueue}
              disabled={queueLoading}
            >
              {queueLoading ? <Loader2 className="h-3 w-3 mr-1.5 animate-spin" /> : null}
              Atualizar
            </Button>
          </div>

          {queueLoading && queue.length === 0 ? (
            <div className="space-y-2">
              {[1, 2, 3].map((i) => (
                <Skeleton key={i} className="h-12 w-full" />
              ))}
            </div>
          ) : queue.length === 0 ? (
            <p className="text-sm text-muted-foreground py-4 text-center">
              Nenhuma notificação na fila ainda. Elas aparecem aqui quando eventos habilitados
              ocorrerem nos chamados.
            </p>
          ) : (
            <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
              {queue.map((item) => (
                <div
                  key={item.id}
                  className="rounded-lg border border-border bg-secondary/40 p-3 space-y-1"
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2 min-w-0">
                      <Badge
                        variant="outline"
                        className={`text-[10px] ${STATUS_BADGE[item.status] || 'text-muted-foreground'}`}
                      >
                        {item.status}
                      </Badge>
                      <span className="text-xs font-medium">
                        {whatsappEventLabel(item.event_key)}
                      </span>
                      {item.ticket_number && (
                        <span className="text-xs font-mono text-muted-foreground">
                          {item.ticket_number}
                        </span>
                      )}
                    </div>
                    <span className="text-[10px] text-muted-foreground flex items-center gap-1">
                      <Clock className="h-3 w-3" />
                      {new Date(item.created).toLocaleString('pt-BR')}
                    </span>
                  </div>
                  {item.recipient_name && item.recipient_name !== 'Teste manual' && (
                    <p className="text-xs text-muted-foreground">
                      Destinatário: {item.recipient_name}
                      {item.recipient && item.recipient !== '—' ? ` (${item.recipient})` : ''}
                    </p>
                  )}
                  <pre className="text-xs whitespace-pre-wrap text-foreground/80 font-sans">
                    {item.message}
                  </pre>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
