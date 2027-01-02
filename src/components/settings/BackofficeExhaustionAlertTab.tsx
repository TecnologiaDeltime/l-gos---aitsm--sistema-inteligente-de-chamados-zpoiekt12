import { useState, useEffect } from 'react'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { Label } from '@/components/ui/label'
import { useToast } from '@/hooks/use-toast'
import pb from '@/lib/pocketbase/client'
import { CheckCircle2, Layers, RefreshCw, ShieldAlert } from 'lucide-react'

interface BackofficeExhaustionAlertTabProps {
  canConfigure: boolean
}

export function BackofficeExhaustionAlertTab({ canConfigure }: BackofficeExhaustionAlertTabProps) {
  const { toast } = useToast()
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [recordId, setRecordId] = useState<string | null>(null)
  const [enabled, setEnabled] = useState(true)

  const isReadOnly = !canConfigure

  useEffect(() => {
    loadSettings()
  }, [])

  const loadSettings = async () => {
    setLoading(true)
    try {
      const records = await pb.collection('system_settings').getList<any>(1, 1, {
        filter: 'key = "global"',
      })
      if (records.items.length > 0) {
        const item = records.items[0]
        setRecordId(item.id)
        setEnabled(item.backoffice_exhaustion_alert_enabled ?? true)
      }
    } catch (err: any) {
      console.error('Erro ao carregar configuração do alerta Backoffice x Nível 1:', err)
    } finally {
      setLoading(false)
    }
  }

  const handleSave = async () => {
    if (isReadOnly) return
    setSaving(true)
    try {
      const payload: Record<string, any> = {
        key: 'global',
        backoffice_exhaustion_alert_enabled: enabled,
      }

      if (recordId) {
        await pb.collection('system_settings').update(recordId, payload)
      } else {
        const created = await pb.collection('system_settings').create(payload)
        setRecordId(created.id)
      }

      toast({
        title: 'Configuração salva',
        description:
          'O alerta de excesso de horas do Backoffice sobre o Nível 1 foi ' +
          (enabled ? 'ativado' : 'desativado') +
          '.',
      })
    } catch (err: any) {
      toast({
        title: 'Erro ao salvar',
        description: err.message || 'Falha ao salvar a configuração do alerta.',
        variant: 'destructive',
      })
    } finally {
      setSaving(false)
    }
  }

  if (loading) {
    return (
      <Card className="itsm-card">
        <CardContent className="p-8 text-center text-slate-500">
          Carregando configuração do alerta Backoffice x Nível 1...
        </CardContent>
      </Card>
    )
  }

  return (
    <div className="space-y-6 max-w-4xl">
      <Card className="itsm-card">
        <CardHeader className="border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-lg bg-amber-500/10 text-amber-600 dark:text-amber-400">
              <Layers className="h-6 w-6" />
            </div>
            <div>
              <CardTitle className="text-base font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                Alerta: Backoffice excedeu as horas do Nível 1
              </CardTitle>
              <CardDescription className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                O Backoffice é subárea do Nível 1: o consumo da fila debita da franquia de horas do
                Nível 1. Verificação automática a cada 10 minutos nos contratos ativos.
              </CardDescription>
            </div>
          </div>
        </CardHeader>

        <CardContent className="p-6 space-y-6">
          <div className="flex items-center justify-between p-4 rounded-lg bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-800">
            <div className="space-y-0.5">
              <Label className="text-sm font-medium text-slate-900 dark:text-slate-100">
                Ativar alerta de excesso Backoffice x Nível 1
              </Label>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Dispara e-mail quando a alocação ou o consumo acumulado da fila Backoffice
                ultrapassar a franquia de horas do Nível 1
              </p>
            </div>
            <Switch checked={enabled} onCheckedChange={setEnabled} disabled={isReadOnly} />
          </div>

          <div className="p-4 rounded-lg bg-amber-500/5 border border-amber-500/20 space-y-1.5">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-amber-800 dark:text-amber-400">
              Como funciona
            </h4>
            <ul className="text-xs text-slate-600 dark:text-slate-300 space-y-1.5 list-disc pl-5">
              <li>
                <strong>Condição de alocação:</strong> horas alocadas ao Backoffice maiores que a
                franquia do Nível 1 do contrato.
              </li>
              <li>
                <strong>Condição de consumo:</strong> horas acumuladas da fila Backoffice maiores
                que a franquia do Nível 1 (a subárea drenou toda a franquia do nível).
              </li>
              <li>
                <strong>Dedupe:</strong> um e-mail por contrato por estouro; se a situação
                normalizar e estourar de novo, um novo e-mail é enviado.
              </li>
              <li>
                <strong>Template e destinatários:</strong> gerenciados na Central de Alertas (chave{' '}
                <span className="font-mono">backoffice_exhaustion_level1</span>), com os mesmos
                destinatários do alerta preventivo de horas.
              </li>
            </ul>
          </div>

          {!isReadOnly && (
            <div className="flex justify-end pt-2">
              <Button
                onClick={handleSave}
                disabled={saving}
                className="bg-amber-600 hover:bg-amber-700 text-white gap-2"
              >
                {saving ? (
                  <RefreshCw className="h-4 w-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="h-4 w-4" />
                )}
                Salvar Configuração
              </Button>
            </div>
          )}

          {isReadOnly && (
            <div className="flex items-center gap-2 p-3 text-xs text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 rounded border border-amber-200 dark:border-amber-800">
              <ShieldAlert className="h-4 w-4 flex-shrink-0" />
              Seu perfil possui permissão apenas de visualização para esta configuração.
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
