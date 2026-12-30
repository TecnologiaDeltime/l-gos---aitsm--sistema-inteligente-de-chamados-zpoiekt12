import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, ExternalLink, Link2, Save, ShieldAlert } from 'lucide-react'
import pb from '@/lib/pocketbase/client'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { useToast } from '@/hooks/use-toast'
import { cn } from '@/lib/utils'

export interface IntegrationEmbedCardProps {
  /** Nome da integração exibido no card e nos rótulos (ex.: "Sistema Nexus"). */
  title: string
  /** Descrição curta do card. */
  description: string
  /** URL em uso (normalizada). */
  url: string
  /** Fallback exibido no placeholder e usado quando o campo fica vazio. */
  urlFallback: string
  /** Carregando a leitura inicial de system_settings. */
  loading: boolean
  /** Se o perfil pode editar a URL (permissão de configuração da integração). */
  canEdit: boolean
  /** Nome do campo de system_settings (exibido no rodapé do card). */
  settingsField: string
  /** Grava a URL em system_settings (create/update do registro global). */
  onSave: (value: string) => Promise<void>
}

/**
 * Card de configuração de uma integração externa embutível (padrão Nexus):
 * campo da URL editável só com a permissão própria, iframe tentando embutir o
 * sistema e detecção de bloqueio de embed (X-Frame-Options/CSP) com aviso
 * amigável e o botão de abrir em nova aba em destaque.
 */
export function IntegrationEmbedCard({
  title,
  description,
  url,
  urlFallback,
  loading,
  canEdit,
  settingsField,
  onSave,
}: IntegrationEmbedCardProps) {
  const { toast } = useToast()
  const [saving, setSaving] = useState(false)
  const [iframeLoaded, setIframeLoaded] = useState(false)
  const [embedBlocked, setEmbedBlocked] = useState(false)
  // Valor do campo de edição (separa da URL em uso para não recarregar o iframe a cada tecla)
  const [editValue, setEditValue] = useState<string>(urlFallback)
  const editInitializedRef = useRef(false)
  // X-Frame-Options/CSP frame-ancestors: o onload do iframe NÃO dispara quando o
  // destino bloqueia o embed (a página é recusada antes de carregar). Um timer de
  // cortesia decide: onload ausente dentro da janela => provável bloqueio.
  const embedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    if (loading || editInitializedRef.current) return
    editInitializedRef.current = true
    setEditValue(url)
  }, [loading, url])

  // Detecção de bloqueio de embed: se o iframe não disparar onload em ~6s,
  // assumimos que o destino recusou o embed (X-Frame-Options / CSP).
  useEffect(() => {
    setIframeLoaded(false)
    setEmbedBlocked(false)
    if (!url) return
    embedTimerRef.current = setTimeout(() => {
      setEmbedBlocked(true)
    }, 6000)
    return () => {
      if (embedTimerRef.current) clearTimeout(embedTimerRef.current)
    }
  }, [url])

  const handleIframeLoad = () => {
    if (embedTimerRef.current) clearTimeout(embedTimerRef.current)
    setIframeLoaded(true)
    setEmbedBlocked(false)
  }

  /** Salva a URL em system_settings e aplica imediatamente (iframe + nova aba). */
  const handleSaveUrl = async () => {
    if (!canEdit || saving) return

    const raw = editValue.trim()
    if (raw && !/^https?:\/\//i.test(raw)) {
      toast({
        title: 'URL inválida',
        description: 'O endereço deve começar com http:// ou https://.',
        variant: 'destructive',
      })
      return
    }
    // Campo vazio = volta ao fallback padrão
    const finalValue = raw || urlFallback

    setSaving(true)
    try {
      await onSave(finalValue)
      toast({
        title: `URL da integração ${title} atualizada`,
        description: `Endereço salvo: ${finalValue}`,
      })
    } catch (err: any) {
      toast({
        title: 'Erro ao salvar URL',
        description: err?.message || 'Falha ao gravar o endereço nas configurações do sistema.',
        variant: 'destructive',
      })
    } finally {
      setSaving(false)
    }
  }

  // Abertura em nova aba via <a target="_blank"> (âncora real): navegação de
  // link não é tratada como popup pelo navegador, ao contrário de window.open
  // chamado dentro do handler de clique, que bloqueadores podem cancelar.
  const href = url || urlFallback
  const inputId = `integration_url_${settingsField}`

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* Configuração da URL — editável só por quem tem a permissão própria */}
        <div className="space-y-2">
          <Label htmlFor={inputId} className="text-sm font-medium flex items-center gap-2">
            <Link2 className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
            Endereço da integração {title}
          </Label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Input
              id={inputId}
              type="url"
              inputMode="url"
              autoComplete="off"
              placeholder={urlFallback}
              value={editValue}
              onChange={(e) => setEditValue(e.target.value)}
              readOnly={!canEdit}
              aria-readonly={!canEdit}
              disabled={loading}
              className="font-mono flex-1"
            />
            {canEdit && (
              <Button onClick={handleSaveUrl} disabled={saving || loading} className="gap-2">
                <Save className="h-4 w-4" aria-hidden="true" />
                {saving ? 'Salvando…' : 'Salvar'}
              </Button>
            )}
          </div>
          {canEdit ? (
            <p className="text-xs text-muted-foreground">
              Ao salvar, o endereço passa a valer imediatamente no painel abaixo e no botão de nova
              aba. Vazio volta a usar o padrão {urlFallback}.
            </p>
          ) : (
            <p className="text-xs text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
              <ShieldAlert className="h-3.5 w-3.5 flex-shrink-0" aria-hidden="true" />
              Somente leitura: seu perfil não tem a permissão de configuração desta integração
              (concedida em Perfis de Acesso).
            </p>
          )}
        </div>

        {loading ? (
          <Skeleton className="h-[480px] w-full rounded-md" aria-label={`Carregando ${title}`} />
        ) : (
          <div className="relative">
            <iframe
              src={href}
              title={title}
              className={cn(
                'w-full h-[70vh] min-h-[480px] rounded-md border border-border bg-white',
                (embedBlocked || iframeLoaded) && 'hidden',
              )}
              onLoad={handleIframeLoad}
              referrerPolicy="no-referrer-when-downgrade"
            />
            {embedBlocked && !iframeLoaded && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 rounded-md border border-dashed border-amber-500/40 bg-muted/40 p-6 text-center">
                <AlertTriangle className="h-8 w-8 text-amber-500" aria-hidden="true" />
                <p className="text-sm font-medium text-foreground max-w-md">
                  O {title} não permite ser exibido aqui (bloqueio de incorporação do navegador por
                  segurança). Use o botão{' '}
                  <strong className="text-amber-600 dark:text-amber-500">
                    Abrir {title} em nova aba
                  </strong>{' '}
                  acima para acessá-lo.
                </p>
                <Button asChild variant="outline" className="gap-2">
                  <a href={href} target="_blank" rel="noopener noreferrer">
                    <ExternalLink className="h-4 w-4" aria-hidden="true" />
                    Abrir em nova aba
                  </a>
                </Button>
              </div>
            )}
          </div>
        )}
        <p className="text-xs text-muted-foreground">
          Endereço em uso: <span className="font-mono break-all">{href}</span> (campo{' '}
          <span className="font-mono">{settingsField}</span> das configurações do sistema)
        </p>
      </CardContent>
    </Card>
  )
}
