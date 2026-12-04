import { useCallback, useEffect, useState } from 'react'
import pb from '@/lib/pocketbase/client'
import { useToast } from '@/hooks/use-toast'
import { usePermissions } from '@/hooks/use-permissions'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Switch } from '@/components/ui/switch'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { Save, Clock, Bell, Mail } from 'lucide-react'
import type { RecordModel } from 'pocketbase'

interface SlaAlertSettings {
  id: string
  enabled: boolean
  popup_enabled: boolean
  email_enabled: boolean
  minutes_before_expiry: number
  interval_minutes: number
}

const DEFAULTS = {
  enabled: true,
  popup_enabled: true,
  email_enabled: true,
  minutes_before_expiry: 30,
  interval_minutes: 5,
}

export default function SlaSettings() {
  const { toast } = useToast()
  const { canConfigure: hasCanConfigure } = usePermissions()
  const canConfigure = hasCanConfigure('sla_due_alert_config')

  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [settings, setSettings] = useState<SlaAlertSettings | null>(null)
  const [minutesStr, setMinutesStr] = useState('30')

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const rec = await pb.collection('sla_alert_settings').getFirstListItem('scope = "global"')
      setSettings(rec as unknown as SlaAlertSettings)
      setMinutesStr(String(rec.minutes_before_expiry ?? 30))
    } catch {
      // Nenhum registro global ainda: usa padrões (o cron trata ausência como ligado/30min)
      setSettings(null)
      setMinutesStr('30')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const save = async () => {
    if (!canConfigure) return
    const minutes = parseInt(minutesStr, 10)
    if (isNaN(minutes) || minutes < 5 || minutes > 1440) {
      toast({
        title: 'Valor inválido',
        description: 'O limiar deve estar entre 5 e 1440 minutos.',
        variant: 'destructive',
      })
      return
    }
    setSaving(true)
    try {
      if (settings) {
        await pb.collection('sla_alert_settings').update(settings.id, {
          enabled: settings.enabled,
          popup_enabled: settings.popup_enabled,
          email_enabled: settings.email_enabled,
          minutes_before_expiry: minutes,
        })
      } else {
        await pb.collection('sla_alert_settings').create({
          scope: 'global',
          ...DEFAULTS,
          minutes_before_expiry: minutes,
        })
      }
      toast({
        title: 'Configurações salvas',
        description: 'O alerta de SLA prestes a vencer foi atualizado.',
      })
      await load()
    } catch (err) {
      toast({
        title: 'Erro ao salvar',
        description: err instanceof Error ? err.message : 'Erro desconhecido',
        variant: 'destructive',
      })
    } finally {
      setSaving(false)
    }
  }

  const disabled = !canConfigure || saving

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <Clock className="h-5 w-5 text-amber-600" />
            <CardTitle>Alerta de SLA prestes a vencer</CardTitle>
          </div>
          <CardDescription>
            A cada verificação, chamados abertos cujo prazo de resposta ou solução está a menos de{' '}
            {settings?.minutes_before_expiry ?? 30} minutos do vencimento geram notificação no sino
            e e-mail para o operador atribuído e gestores. Chamados com SLA pausado não são
            notificados e cada vencimento notifica apenas uma vez.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          {loading ? (
            <div className="space-y-3">
              <Skeleton className="h-8 w-full" />
              <Skeleton className="h-8 w-2/3" />
            </div>
          ) : (
            <>
              {!canConfigure && (
                <p className="text-sm text-muted-foreground">
                  Você não tem permissão para configurar este alerta (requer o item{' '}
                  <code className="rounded bg-muted px-1">sla_due_alert_config</code> — liberado
                  para Administrador e Qualidade).
                </p>
              )}

              <div className="flex items-center justify-between rounded-lg border p-4">
                <div className="space-y-0.5">
                  <Label htmlFor="sla-due-enabled" className="text-sm font-medium">
                    Alerta habilitado
                  </Label>
                  <p className="text-sm text-muted-foreground">
                    Liga ou desliga o alerta de SLA prestes a vencer.
                  </p>
                </div>
                <Switch
                  id="sla-due-enabled"
                  checked={settings?.enabled ?? true}
                  onCheckedChange={(v) =>
                    canConfigure && setSettings((s) => (s ? { ...s, enabled: v } : s))
                  }
                  disabled={disabled}
                />
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                <div className="flex items-center justify-between rounded-lg border p-4">
                  <div className="space-y-0.5">
                    <Label
                      htmlFor="sla-due-popup"
                      className="flex items-center gap-2 text-sm font-medium"
                    >
                      <Bell className="h-4 w-4" /> Notificação in-app
                    </Label>
                    <p className="text-sm text-muted-foreground">
                      Cria entrada no sino (Central de Alertas).
                    </p>
                  </div>
                  <Switch
                    id="sla-due-popup"
                    checked={settings?.popup_enabled ?? true}
                    onCheckedChange={(v) =>
                      canConfigure && setSettings((s) => (s ? { ...s, popup_enabled: v } : s))
                    }
                    disabled={disabled}
                  />
                </div>

                <div className="flex items-center justify-between rounded-lg border p-4">
                  <div className="space-y-0.5">
                    <Label
                      htmlFor="sla-due-email"
                      className="flex items-center gap-2 text-sm font-medium"
                    >
                      <Mail className="h-4 w-4" /> E-mail
                    </Label>
                    <p className="text-sm text-muted-foreground">
                      Envia e-mail para os destinatários do alerta.
                    </p>
                  </div>
                  <Switch
                    id="sla-due-email"
                    checked={settings?.email_enabled ?? true}
                    onCheckedChange={(v) =>
                      canConfigure && setSettings((s) => (s ? { ...s, email_enabled: v } : s))
                    }
                    disabled={disabled}
                  />
                </div>
              </div>

              <div className="space-y-2 max-w-xs">
                <Label htmlFor="sla-due-minutes">Limiar de antecedência (minutos)</Label>
                <Input
                  id="sla-due-minutes"
                  type="number"
                  inputMode="numeric"
                  min={5}
                  max={1440}
                  value={minutesStr}
                  onChange={(e) => canConfigure && setMinutesStr(e.target.value)}
                  disabled={disabled}
                />
                <p className="text-xs text-muted-foreground">
                  Notificar quando faltar este tanto ou menos (5–1440 min; padrão 30).
                </p>
              </div>

              {canConfigure && (
                <Button onClick={save} disabled={saving}>
                  <Save className="mr-2 h-4 w-4" />
                  {saving ? 'Salvando…' : 'Salvar configurações'}
                </Button>
              )}
            </>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
