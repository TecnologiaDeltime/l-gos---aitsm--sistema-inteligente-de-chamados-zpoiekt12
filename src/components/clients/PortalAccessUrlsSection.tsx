import { ExternalLink, Link2, Users, UserCheck, Copy } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useToast } from '@/hooks/use-toast'

// Domínio de produção do sistema — as URLs exibidas devem ser as que o
// cliente final realmente usa (o usuário informou este domínio).
const PRODUCTION_ORIGIN = 'https://logos-itsm.deltime.com.br'

/**
 * Bloco informativo da tela de edição do cliente: URLs de acesso aos portais
 * ligados a este cliente, com botão de copiar cada uma. Apenas exibição —
 * não salva nada no registro do cliente.
 *
 * Os dois portais identificam o cliente pelas credenciais de login (sem slug
 * na URL), portanto a URL é a mesma para todos os clientes.
 */
export function PortalAccessUrlsSection() {
  const { toast } = useToast()

  const portals = [
    {
      key: 'colaborador',
      label: 'Portal do Colaborador',
      description: 'Acesso dos colaboradores do cliente (login próprio)',
      url: `${PRODUCTION_ORIGIN}/portal/colaborador`,
      icon: Users,
      iconCls: 'text-slate-600 dark:text-slate-300',
    },
    {
      key: 'ponto-focal',
      label: 'Portal do Ponto Focal',
      description: 'Acesso do ponto focal do cliente (gestão dos chamados)',
      url: `${PRODUCTION_ORIGIN}/cliente`,
      icon: UserCheck,
      iconCls: 'text-amber-600 dark:text-amber-400',
    },
  ]

  const copyUrl = async (url: string, label: string) => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url)
      } else {
        // Fallback para contextos sem Clipboard API (ex.: HTTP não seguro)
        const el = document.createElement('textarea')
        el.value = url
        el.setAttribute('readonly', '')
        el.style.position = 'fixed'
        el.style.opacity = '0'
        document.body.appendChild(el)
        el.select()
        document.execCommand('copy')
        document.body.removeChild(el)
      }
      toast({ title: 'URL copiada!', description: `${label}: ${url}` })
    } catch {
      toast({
        title: 'Não foi possível copiar',
        description: 'Copie manualmente a URL exibida.',
        variant: 'destructive',
      })
    }
  }

  return (
    <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 space-y-3 bg-slate-50/60 dark:bg-slate-900/40">
      <div>
        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
          <Link2 className="h-4 w-4 text-slate-500" />
          URLs de Acesso aos Portais
        </h3>
        <p className="text-xs text-slate-500">
          Links para enviar aos usuários deste cliente. O acesso é identificado pelo login de cada
          usuário (não há código do cliente na URL).
        </p>
      </div>

      <div className="space-y-2">
        {portals.map(({ key, label, description, url, icon: Icon, iconCls }) => (
          <div
            key={key}
            className="flex flex-col gap-2 rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="min-w-0 flex items-start gap-2.5">
              <Icon className={`h-4 w-4 mt-0.5 shrink-0 ${iconCls}`} aria-hidden="true" />
              <div className="min-w-0">
                <p className="text-sm font-medium text-slate-900 dark:text-slate-100">{label}</p>
                <p className="text-[11px] text-slate-500">{description}</p>
                <a
                  href={url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-0.5 inline-flex items-center gap-1 text-xs text-blue-600 dark:text-blue-400 hover:underline break-all"
                  title={`Abrir ${label} em nova aba`}
                >
                  {url}
                  <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                </a>
              </div>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="shrink-0 self-start sm:self-center"
              onClick={() => copyUrl(url, label)}
              aria-label={`Copiar URL do ${label}`}
            >
              <Copy className="mr-1.5 h-3.5 w-3.5" /> Copiar
            </Button>
          </div>
        ))}
      </div>
    </div>
  )
}
