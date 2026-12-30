import { useEffect, useState } from 'react'
import { Copy, ExternalLink, Link2, Plug } from 'lucide-react'
import pb from '@/lib/pocketbase/client'
import { getBiExportUrl } from '@/lib/bi-export-url'
import { NEXUS_URL_FALLBACK, fetchNexusUrl, normalizeNexusUrl } from '@/lib/nexus-url'
import { VISITAS_URL_FALLBACK, fetchVisitasUrl, normalizeVisitasUrl } from '@/lib/visitas-url'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useToast } from '@/hooks/use-toast'
import { usePermissions } from '@/hooks/use-permissions'
import { IntegrationEmbedCard } from '@/components/integrations/IntegrationEmbedCard'

/** Página de configuração das integrações (/integracoes): Nexus e Gestão Visitas Técnicas N2. */
const PAGE_TITLE = 'Configuração de integração'

export default function IntegracoesPage() {
  const { canView, canEdit } = usePermissions()
  const { toast } = useToast()

  // Nexus
  const [nexusUrl, setNexusUrl] = useState<string>(NEXUS_URL_FALLBACK)
  const [nexusRecordId, setNexusRecordId] = useState<string | null>(null)
  const [nexusLoading, setNexusLoading] = useState(true)

  // Gestão Visitas Técnicas N2
  const [visitasUrl, setVisitasUrl] = useState<string>(VISITAS_URL_FALLBACK)
  const [visitasRecordId, setVisitasRecordId] = useState<string | null>(null)
  const [visitasLoading, setVisitasLoading] = useState(true)

  // Permissões de edição da URL (itens do módulo 'integracoes', semeados nas
  // migrações 0740 e 0745). Administrador tem sempre.
  const canEditNexusUrl = canEdit('integracoes.integrations_nexus_config')
  const canEditVisitasUrl = canEdit('integracoes.integrations_visitas_config')

  useEffect(() => {
    let cancelled = false
    fetchNexusUrl()
      .then(({ url, recordId }) => {
        if (cancelled) return
        setNexusUrl(normalizeNexusUrl(url))
        setNexusRecordId(recordId)
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setNexusLoading(false)
      })
    fetchVisitasUrl()
      .then(({ url, recordId }) => {
        if (cancelled) return
        setVisitasUrl(normalizeVisitasUrl(url))
        setVisitasRecordId(recordId)
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setVisitasLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [])

  /** Salva um campo de URL no registro global de system_settings (create/update). */
  const saveSettingsField = async (
    recordId: string | null,
    setRecordId: (id: string) => void,
    field: string,
    value: string,
  ): Promise<void> => {
    const payload: Record<string, string> = { key: 'global', [field]: value }
    if (recordId) {
      await pb.collection('system_settings').update(recordId, payload)
    } else {
      const created = await pb.collection('system_settings').create(payload)
      setRecordId(created.id)
    }
  }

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
              Endereços das integrações do Lógos AITSM com ferramentas externas
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            asChild
            size="lg"
            aria-label="Abrir Sistema Nexus em nova aba"
            className="gap-2 min-h-[44px]"
          >
            <a href={nexusUrl || NEXUS_URL_FALLBACK} target="_blank" rel="noopener noreferrer">
              <ExternalLink className="h-4 w-4" aria-hidden="true" />
              Abrir Sistema Nexus
            </a>
          </Button>
          <Button
            asChild
            size="lg"
            aria-label="Abrir Gestão Visitas Técnicas N2 em nova aba"
            className="gap-2 min-h-[44px]"
          >
            <a href={visitasUrl || VISITAS_URL_FALLBACK} target="_blank" rel="noopener noreferrer">
              <ExternalLink className="h-4 w-4" aria-hidden="true" />
              Abrir Gestão Visitas Técnicas N2
            </a>
          </Button>
        </div>
      </div>

      {/* Card do Nexus */}
      <IntegrationEmbedCard
        title="Sistema Nexus"
        description="Plataforma interna da organização integrada ao Lógos AITSM."
        url={nexusUrl}
        urlFallback={NEXUS_URL_FALLBACK}
        loading={nexusLoading}
        canEdit={canEditNexusUrl}
        settingsField="integrations_nexus_url"
        onSave={(value) => {
          const normalized = normalizeNexusUrl(value)
          return saveSettingsField(
            nexusRecordId,
            setNexusRecordId,
            'integrations_nexus_url',
            value,
          ).then(() => {
            setNexusUrl(normalized)
          })
        }}
      />

      {/* Card da Gestão Visitas Técnicas N2 */}
      <IntegrationEmbedCard
        title="Gestão Visitas Técnicas N2"
        description="Sistema de gestão de visitas técnicas de Nível 2 integrado ao Lógos AITSM."
        url={visitasUrl}
        urlFallback={VISITAS_URL_FALLBACK}
        loading={visitasLoading}
        canEdit={canEditVisitasUrl}
        settingsField="integrations_visitas_url"
        onSave={(value) => {
          const normalized = normalizeVisitasUrl(value)
          return saveSettingsField(
            visitasRecordId,
            setVisitasRecordId,
            'integrations_visitas_url',
            value,
          ).then(() => {
            setVisitasUrl(normalized)
          })
        }}
      />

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
