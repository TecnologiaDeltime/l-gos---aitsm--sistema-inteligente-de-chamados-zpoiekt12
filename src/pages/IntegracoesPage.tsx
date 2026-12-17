import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, ExternalLink, Plug } from 'lucide-react'
import pb from '@/lib/pocketbase/client'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { usePermissions } from '@/hooks/use-permissions'
import { cn } from '@/lib/utils'

const NEXUS_URL_FALLBACK = 'https://nexus.deltime.com.br'

/**
 * Lê a URL do Sistema Nexus de system_settings (registro key="global",
 * campo integrations_nexus_url). Fallback fixo para o endereço padrão.
 */
async function fetchNexusUrl(): Promise<string> {
  try {
    const records = await pb.collection('system_settings').getList<any>(1, 1, {
      filter: 'key = "global"',
      requestKey: null,
    })
    const raw = (records.items[0]?.integrations_nexus_url || '').trim()
    if (raw) return raw
  } catch (e) {
    console.warn('Erro ao ler integrations_nexus_url de system_settings:', e)
  }
  return NEXUS_URL_FALLBACK
}

/** Normaliza a URL do Nexus para uso em iframe/ancora (acrescenta https:// se faltar). */
function normalizeUrl(raw: string): string {
  const trimmed = (raw || '').trim()
  if (!trimmed) return NEXUS_URL_FALLBACK
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`
}

export default function IntegracoesPage() {
  const { canView } = usePermissions()
  const [nexusUrl, setNexusUrl] = useState<string>(NEXUS_URL_FALLBACK)
  const [loadingUrl, setLoadingUrl] = useState(true)
  const [iframeLoaded, setIframeLoaded] = useState(false)
  const [embedBlocked, setEmbedBlocked] = useState(false)
  // X-Frame-Options/CSP frame-ancestors: o onload do iframe NÃO dispara quando o
  // destino bloqueia o embed (a página é recusada antes de carregar). Um timer de
  // cortesia decide: onload ausente dentro da janela => provável bloqueio.
  const embedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    let cancelled = false
    fetchNexusUrl()
      .then((url) => {
        if (!cancelled) setNexusUrl(normalizeUrl(url))
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoadingUrl(false)
      })
    return () => {
      cancelled = true
    }
  }, [])

  // Detecção de bloqueio de embed: se o iframe não disparar onload em ~6s,
  // assumimos que o destino recusou o embed (X-Frame-Options / CSP).
  useEffect(() => {
    setIframeLoaded(false)
    setEmbedBlocked(false)
    if (!nexusUrl) return
    embedTimerRef.current = setTimeout(() => {
      setEmbedBlocked(true)
    }, 6000)
    return () => {
      if (embedTimerRef.current) clearTimeout(embedTimerRef.current)
    }
  }, [nexusUrl])

  const handleIframeLoad = () => {
    if (embedTimerRef.current) clearTimeout(embedTimerRef.current)
    setIframeLoaded(true)
    setEmbedBlocked(false)
  }

  // Abertura em nova aba via <a target="_blank"> (âncora real): navegação de
  // link não é tratada como popup pelo navegador, ao contrário de window.open
  // chamado dentro do handler de clique, que bloqueadores podem cancelar.
  const nexusHref = normalizeUrl(nexusUrl || NEXUS_URL_FALLBACK)

  // Sem permissão integrations_view: aviso (a rota já é gated em App.tsx)
  if (!canView('integracoes.integrations_view') && !canView('integrations_view')) {
    return (
      <div className="p-6 md:p-8 space-y-4 max-w-3xl mx-auto">
        <div className="flex items-center gap-3">
          <Plug className="h-6 w-6 text-primary" aria-hidden="true" />
          <h1 className="text-2xl font-semibold">Integrações</h1>
        </div>
        <p className="text-sm text-muted-foreground">
          Seu perfil de acesso não tem permissão para abrir esta tela. Solicite ao administrador do
          sistema a liberação do módulo correspondente em <strong>Perfis de Acesso</strong>.
        </p>
      </div>
    )
  }

  return (
    <div className="p-4 md:p-6 space-y-6 max-w-6xl mx-auto">
      {/* Cabeçalho */}
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 border border-primary/20">
            <Plug className="h-5 w-5 text-primary" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h1 className="text-xl md:text-2xl font-semibold truncate">Integrações</h1>
            <p className="text-sm text-muted-foreground">
              Acesso ao Sistema Nexus e outras integrações da organização
            </p>
          </div>
        </div>
        <Button
          asChild
          size="lg"
          aria-label="Abrir Sistema Nexus em nova aba"
          className={cn(
            'gap-2 min-h-[44px]',
            embedBlocked &&
              'ring-2 ring-amber-500 ring-offset-2 ring-offset-background animate-pulse',
          )}
        >
          <a href={nexusHref} target="_blank" rel="noopener noreferrer">
            <ExternalLink className="h-4 w-4" aria-hidden="true" />
            Abrir Sistema Nexus em nova aba
          </a>
        </Button>
      </div>

      {/* Card do Nexus */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Sistema Nexus</CardTitle>
          <CardDescription>
            Plataforma interna da organização integrada ao Lógos AITSM.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {loadingUrl ? (
            <Skeleton className="h-[480px] w-full rounded-md" aria-label="Carregando Nexus" />
          ) : (
            <div className="relative">
              <iframe
                src={nexusUrl}
                title="Sistema Nexus"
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
                    O Sistema Nexus não permite ser exibido aqui (bloqueio de incorporação do
                    navegador por segurança). Use o botão{' '}
                    <strong className="text-amber-600 dark:text-amber-500">
                      Abrir Sistema Nexus em nova aba
                    </strong>{' '}
                    acima para acessá-lo.
                  </p>
                  <Button asChild variant="outline" className="gap-2">
                    <a href={nexusHref} target="_blank" rel="noopener noreferrer">
                      <ExternalLink className="h-4 w-4" aria-hidden="true" />
                      Abrir em nova aba
                    </a>
                  </Button>
                </div>
              )}
            </div>
          )}
          <p className="text-xs text-muted-foreground">
            Endereço configurado:{' '}
            <span className="font-mono break-all">{nexusUrl || NEXUS_URL_FALLBACK}</span> (campo{' '}
            <span className="font-mono">integrations_nexus_url</span> das configurações do sistema)
          </p>
        </CardContent>
      </Card>
    </div>
  )
}
