import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, Copy, ExternalLink, Link2, Plug, Save, ShieldAlert } from 'lucide-react'
import pb from '@/lib/pocketbase/client'
import { getBiExportUrl } from '@/lib/bi-export-url'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { useToast } from '@/hooks/use-toast'
import { usePermissions } from '@/hooks/use-permissions'
import { cn } from '@/lib/utils'
import { NEXUS_URL_FALLBACK, fetchNexusUrl, normalizeNexusUrl } from '@/lib/nexus-url'

/** Página de configuração da integração Nexus (/integracoes). */
const PAGE_TITLE = 'Configuração de integração'

export default function IntegracoesPage() {
  const { canView, canEdit } = usePermissions()
  const { toast } = useToast()
  const [nexusUrl, setNexusUrl] = useState<string>(NEXUS_URL_FALLBACK)
  const [loadingUrl, setLoadingUrl] = useState(true)
  const [saving, setSaving] = useState(false)
  const [iframeLoaded, setIframeLoaded] = useState(false)
  const [embedBlocked, setEmbedBlocked] = useState(false)
  // Valor do campo de edição (separa da URL em uso para não recarregar o iframe a cada tecla)
  const [editValue, setEditValue] = useState<string>(NEXUS_URL_FALLBACK)
  const [recordId, setRecordId] = useState<string | null>(null)
  // X-Frame-Options/CSP frame-ancestors: o onload do iframe NÃO dispara quando o
  // destino bloqueia o embed (a página é recusada antes de carregar). Um timer de
  // cortesia decide: onload ausente dentro da janela => provável bloqueio.
  const embedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Permissão de edição da URL do Nexus (item integrations_nexus_config do
  // módulo 'integracoes', semeado pela migração 0740). Administrador tem sempre.
  const canEditNexusUrl = canEdit('integracoes.integrations_nexus_config')

  useEffect(() => {
    let cancelled = false
    fetchNexusUrl()
      .then(({ url, recordId: id }) => {
        if (cancelled) return
        const normalized = normalizeNexusUrl(url)
        setNexusUrl(normalized)
        setEditValue(normalized)
        setRecordId(id)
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

  /** Salva a URL em system_settings e aplica imediatamente (iframe + nova aba). */
  const handleSaveUrl = async () => {
    if (!canEditNexusUrl || saving) return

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
    const finalValue = raw || NEXUS_URL_FALLBACK

    setSaving(true)
    try {
      const payload = { key: 'global', integrations_nexus_url: finalValue }
      if (recordId) {
        await pb.collection('system_settings').update(recordId, payload)
      } else {
        const created = await pb.collection('system_settings').create(payload)
        setRecordId(created.id)
      }

      const normalized = normalizeNexusUrl(finalValue)
      setNexusUrl(normalized)
      setEditValue(normalized)
      toast({
        title: 'URL do Nexus atualizada',
        description: `Endereço salvo: ${normalized}`,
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
  const nexusHref = normalizeNexusUrl(nexusUrl || NEXUS_URL_FALLBACK)

  // Sem permissão integrations_view: aviso (a rota já é gated em App.tsx)
  if (!canView('integracoes.integrations_view') && !canView('integrations_view')) {
    return (
      <div className="p-6 md:p-8 space-y-4 max-w-3xl mx-auto">
        <div className="flex items-center gap-3">
          <Plug className="h-6 w-6 text-primary" aria-hidden="true" />
          <h1 className="text-2xl font-semibold">{PAGE_TITLE}</h1>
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
            <h1 className="text-xl md:text-2xl font-semibold truncate">{PAGE_TITLE}</h1>
            <p className="text-sm text-muted-foreground">
              Configuração do endereço de acesso ao Sistema Nexus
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
          {/* Configuração da URL — editável só por quem tem a permissão própria */}
          <div className="space-y-2">
            <Label htmlFor="nexus_url" className="text-sm font-medium flex items-center gap-2">
              <Link2 className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
              Endereço do Sistema Nexus
            </Label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input
                id="nexus_url"
                type="url"
                inputMode="url"
                autoComplete="off"
                placeholder={NEXUS_URL_FALLBACK}
                value={editValue}
                onChange={(e) => setEditValue(e.target.value)}
                readOnly={!canEditNexusUrl}
                aria-readonly={!canEditNexusUrl}
                disabled={loadingUrl}
                className="font-mono flex-1"
              />
              {canEditNexusUrl && (
                <Button onClick={handleSaveUrl} disabled={saving || loadingUrl} className="gap-2">
                  <Save className="h-4 w-4" aria-hidden="true" />
                  {saving ? 'Salvando…' : 'Salvar'}
                </Button>
              )}
            </div>
            {canEditNexusUrl ? (
              <p className="text-xs text-muted-foreground">
                Ao salvar, o endereço passa a valer imediatamente no painel abaixo e no botão de
                nova aba. Vazio volta a usar o padrão {NEXUS_URL_FALLBACK}.
              </p>
            ) : (
              <p className="text-xs text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                <ShieldAlert className="h-3.5 w-3.5 flex-shrink-0" aria-hidden="true" />
                Somente leitura: seu perfil não tem a permissão "Configurar URL do Sistema Nexus"
                (concedida em Perfis de Acesso).
              </p>
            )}
          </div>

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
            Endereço em uso:{' '}
            <span className="font-mono break-all">{nexusUrl || NEXUS_URL_FALLBACK}</span> (campo{' '}
            <span className="font-mono">integrations_nexus_url</span> das configurações do sistema)
          </p>
        </CardContent>
      </Card>

      {/* Card de exportação de BI */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Exportação de dados para BI</CardTitle>
          <CardDescription>
            Endpoint JSON para rotinas de BI (Power BI, Metabase, Looker, etc.) buscarem os dados do
            Lógos AITSM semanalmente. Autenticação por token de API.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label className="text-sm font-medium flex items-center gap-2">
              <Link2 className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
              URL do endpoint de exportação
            </Label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input
                readOnly
                value={getBiExportUrl()}
                aria-label="URL do endpoint de exportação de BI"
                className="font-mono flex-1 text-xs"
              />
              <Button
                variant="outline"
                className="gap-2"
                onClick={() => {
                  navigator.clipboard.writeText(getBiExportUrl())
                  toast({ title: 'URL copiada', description: getBiExportUrl() })
                }}
              >
                <Copy className="h-4 w-4" aria-hidden="true" />
                Copiar URL
              </Button>
            </div>
          </div>
          <div className="text-xs text-muted-foreground space-y-1">
            <p>
              <strong className="text-foreground">Como usar:</strong> envie o cabeçalho{' '}
              <code className="font-mono text-foreground">Authorization: Bearer &lt;token&gt;</code>{' '}
              na requisição GET. Também aceita{' '}
              <code className="font-mono text-foreground">?token=&lt;token&gt;</code> na URL.
            </p>
            <p>
              <strong className="text-foreground">Período:</strong> parâmetros opcionais{' '}
              <code className="font-mono text-foreground">?from=AAAA-MM-DD&amp;to=AAAA-MM-DD</code>{' '}
              filtram apenas os chamados pela data de criação. As demais seções (clientes,
              contratos, períodos de horas e equipamentos) vêm sempre completas — a rotina de BI
              deve tratar a resposta como um snapshot. O comportamento é ecoado em{' '}
              <code className="font-mono text-foreground">resumo.periodo_filtro.aplica_a</code>.
            </p>
            <p>
              <strong className="text-foreground">Seções do JSON:</strong> chamados, clientes,
              contratos, periodos_horas e equipamentos (ativos do CMDB, com nome do cliente e da
              filial resolvidos), com contagens em <code className="font-mono">resumo</code>.
            </p>
            <p>
              <strong className="text-foreground">Token:</strong> gerado automaticamente e semeado
              no campo <span className="font-mono">bi_export_token</span> das configurações do
              sistema — solicite ao administrador do backend (nunca é exibido nesta tela).
            </p>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
