import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import pb from '@/lib/pocketbase/client'
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command'
import {
  Ticket as TicketIcon,
  Building2,
  User,
  Package,
  FileText,
  Users,
  LifeBuoy,
  GitBranch,
  AlertTriangle,
  Search,
  Loader2,
} from 'lucide-react'
import { usePermissions } from '@/hooks/use-permissions'

/**
 * Busca Global (Ctrl+K) do Lógos AITSM.
 *
 * - Overlay Command (cmdk) aberto pelo cabeçalho do Layout ou por Ctrl+K;
 * - Consulta as coleções do PocketBase com filtro ~ (contains), 5 resultados
 *   por tipo, debounce de 300ms;
 * - Só consulta módulos que o usuário logado pode ler (canReadModule);
 * - Resultado clicável navega para a ficha da entidade pelas rotas existentes;
 * - Usa tokens do tema (funciona no escuro Amber Alert e no claro Marrom & Branco).
 */

interface BaseResult {
  id: string
  title: string
  subtitle?: string
  path: string
}

interface SearchResult extends BaseResult {
  group: string
}

interface GroupConfig {
  key: string
  label: string
  icon: React.ComponentType<{ className?: string }>
  canSearch: boolean
  run: (q: string) => Promise<SearchResult[]>
}

const Q = (q: string) => q.replace(/"/g, '')

export function GlobalSearch({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
}) {
  const navigate = useNavigate()
  const { canReadModule, canView } = usePermissions()
  // A própria busca é um item de permissão do catálogo (settings: global_search_view).
  // O Layout também faz o gating pelo mesmo item — aqui é defesa em profundidade.
  const searchEnabled = canView('global_search_view')
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<SearchResult[]>([])
  const [loading, setLoading] = useState(false)
  const [searched, setSearched] = useState('')
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const reqIdRef = useRef(0)

  // Um só "run" por coleção: filtros ~ com limit 5, escape de aspas.
  const runPb = useCallback(
    async (
      collection: string,
      filterParts: string[],
      map: (rec: any) => SearchResult | null,
      expand?: string,
    ): Promise<SearchResult[]> => {
      const filter = filterParts.filter(Boolean).join(' && ')
      try {
        const list = await pb.collection(collection).getList(1, 5, {
          filter,
          sort: '-updated',
          expand,
        })
        return (list.items || []).map(map).filter((r): r is SearchResult => !!r)
      } catch {
        // Coleção pode não existir/estar acessível — grupo simplesmente não aparece.
        return []
      }
    },
    [],
  )

  const groups: GroupConfig[] = useMemo(
    () => [
      {
        key: 'tickets',
        label: 'Chamados',
        icon: TicketIcon,
        canSearch: canReadModule('tickets'),
        run: (q) =>
          runPb(
            'tickets',
            [`number ~ "${Q(q)}" || title ~ "${Q(q)}"`],
            (t) => ({
              id: t.id,
              group: 'Chamados',
              title: t.number ? `#${t.number} — ${t.title || ''}` : t.title,
              subtitle: t.expand?.company?.trade_name || t.requester_name,
              path: `/tickets/${t.id}`,
            }),
            'company',
          ),
      },
      {
        key: 'companies',
        label: 'Clientes',
        icon: Building2,
        canSearch: canReadModule('clients'),
        run: (q) =>
          runPb(
            'companies',
            [`trade_name ~ "${Q(q)}" || legal_name ~ "${Q(q)}" || code ~ "${Q(q)}"`],
            (c) => ({
              id: c.id,
              group: 'Clientes',
              title: c.trade_name || c.legal_name,
              subtitle: c.code ? `Código ${c.code}` : undefined,
              path: `/clients/${c.id}/edit`,
            }),
          ),
      },
      {
        key: 'contacts',
        label: 'Contatos & Pontos Focais',
        icon: User,
        canSearch: canReadModule('clients'),
        run: (q) =>
          runPb(
            'client_contacts',
            [`full_name ~ "${Q(q)}" || email ~ "${Q(q)}"`],
            (ct) => ({
              id: ct.id,
              group: 'Contatos & Pontos Focais',
              title: ct.full_name,
              subtitle: ct.is_focal_point
                ? `Ponto focal${ct.expand?.client?.trade_name ? ` — ${ct.expand.client.trade_name}` : ''}`
                : ct.expand?.client?.trade_name || ct.email,
              path: `/clients/${ct.client}/edit`,
            }),
            'client',
          ),
      },
      {
        key: 'assets',
        label: 'Ativos (CMDB)',
        icon: Package,
        canSearch: canReadModule('cmdb'),
        run: (q) =>
          runPb(
            'configuration_items',
            [
              `name ~ "${Q(q)}" || serial_number ~ "${Q(q)}" || brand ~ "${Q(q)}" || model ~ "${Q(q)}" || location ~ "${Q(q)}"`,
            ],
            (a) => ({
              id: a.id,
              group: 'Ativos (CMDB)',
              title: a.name,
              subtitle: [a.brand, a.model, a.serial_number && `Patrimônio/Série ${a.serial_number}`]
                .filter(Boolean)
                .join(' · '),
              path: `/cmdb/assets/${a.id}`,
            }),
            'company',
          ),
      },
      {
        key: 'contracts',
        label: 'Contratos',
        icon: FileText,
        canSearch: canReadModule('clients'),
        run: (q) =>
          runPb(
            'contracts',
            [`number ~ "${Q(q)}" || type ~ "${Q(q)}"`],
            (ct) => ({
              id: ct.id,
              group: 'Contratos',
              title: ct.number || ct.type,
              subtitle: ct.expand?.company?.trade_name || ct.status,
              path: `/contracts/${ct.id}`,
            }),
            'company',
          ),
      },
      {
        key: 'operators',
        label: 'Operadores',
        icon: Users,
        canSearch: canReadModule('operators'),
        run: (q) =>
          runPb('users', [`name ~ "${Q(q)}" || email ~ "${Q(q)}"`], (op) => ({
            id: op.id,
            group: 'Operadores',
            title: op.name || op.email,
            subtitle: op.email,
            path: `/operators`,
          })),
      },
      {
        key: 'knowledge',
        label: 'Base de Conhecimento',
        icon: LifeBuoy,
        canSearch: canReadModule('knowledge'),
        run: (q) =>
          runPb('knowledge_articles', [`title ~ "${Q(q)}" || summary ~ "${Q(q)}"`], (k) => ({
            id: k.id,
            group: 'Base de Conhecimento',
            title: k.title,
            subtitle: k.summary,
            path: `/knowledge-base?article=${k.id}`,
          })),
      },
      {
        key: 'problems',
        label: 'Problemas',
        icon: AlertTriangle,
        canSearch: canReadModule('problems'),
        run: (q) =>
          runPb(
            'problems',
            [`number ~ "${Q(q)}" || title ~ "${Q(q)}"`],
            (p) => ({
              id: p.id,
              group: 'Problemas',
              title: p.number ? `#${p.number} — ${p.title}` : p.title,
              subtitle: p.expand?.company?.trade_name || p.status,
              path: `/problems/${p.id}`,
            }),
            'company',
          ),
      },
      {
        key: 'changes',
        label: 'Mudanças',
        icon: GitBranch,
        canSearch: canReadModule('changes'),
        run: (q) =>
          runPb(
            'changes',
            [`number ~ "${Q(q)}" || title ~ "${Q(q)}"`],
            (c) => ({
              id: c.id,
              group: 'Mudanças',
              title: c.number ? `#${c.number} — ${c.title}` : c.title,
              subtitle: c.expand?.company?.trade_name || c.status,
              path: `/changes/${c.id}`,
            }),
            'company',
          ),
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps -- canReadModule é closure nova a cada render (use-permissions sem memo);
    // depender dela aqui recria groups/visibleGroups por render e realimenta o efeito de busca.
    [runPb],
  )

  const visibleGroups = useMemo(() => groups.filter((g) => g.canSearch), [groups])

  // Ref estável p/ o efeito de busca (defesa extra: visibleGroups nunca realimenta o efeito).
  const visibleGroupsRef = useRef(visibleGroups)
  useEffect(() => {
    visibleGroupsRef.current = visibleGroups
  }, [visibleGroups])

  // Debounce de 300ms + corrida entre requisições (reqId evita resultado velho).
  useEffect(() => {
    if (!open) return
    const q = query.trim()
    if (q.length < 2) {
      // Resets "no-op": setState com referência nova a cada passada causava loop
      // infinito de render (tela em branco ao abrir a busca) — só limpa quando há algo a limpar.
      setResults((prev) => (prev.length > 0 ? [] : prev))
      setLoading(false)
      setSearched((prev) => (prev ? '' : prev))
      return
    }

    setLoading(true)
    if (debounceRef.current) clearTimeout(debounceRef.current)

    debounceRef.current = setTimeout(async () => {
      const reqId = ++reqIdRef.current
      setSearched(q)
      const settled = await Promise.all(
        visibleGroupsRef.current.map((g) => g.run(q).catch(() => [])),
      )
      if (reqId !== reqIdRef.current) return
      setResults(settled.flat())
      setLoading(false)
    }, 300)

    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current)
    }
  }, [query, open])

  // Ctrl+K abre/foca a busca (o campo já vem focado ao abrir o CommandDialog).
  // O atalho é registrado globalmente (fora do gating de permissão do render),
  // mas só efetivamente abre para quem tem o item global_search_view.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        onOpenChange(!open)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onOpenChange])

  const go = (path: string) => {
    onOpenChange(false)
    setQuery('')
    setResults([])
    navigate(path)
  }

  // Agrupa os resultados pela ordem dos grupos visíveis.
  const grouped = useMemo(() => {
    const map = new Map<string, SearchResult[]>()
    for (const r of results) {
      const arr = map.get(r.group) || []
      arr.push(r)
      map.set(r.group, arr)
    }
    return visibleGroups
      .map((g) => ({ config: g, items: map.get(g.label) || [] }))
      .filter((g) => g.items.length > 0)
  }, [results, visibleGroups])

  const hasResults = grouped.length > 0

  if (!searchEnabled) return null

  return (
    <CommandDialog
      open={open}
      onOpenChange={onOpenChange}
      shouldFilter={false}
      className="max-w-2xl"
    >
      <CommandInput
        placeholder="Buscar chamados, clientes, ativos, contratos…"
        value={query}
        onValueChange={setQuery}
      />
      <CommandList aria-label="Resultados da busca global">
        {loading && (
          <div className="flex items-center gap-2 px-4 py-3 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Buscando…
          </div>
        )}
        {!loading && !hasResults && searched && (
          <CommandEmpty>Nenhum resultado para “{searched}”.</CommandEmpty>
        )}
        {!loading && !searched && (
          <div className="px-4 py-6 text-center text-sm text-muted-foreground">
            <Search className="mx-auto mb-2 h-6 w-6 opacity-50" />
            Digite ao menos 2 caracteres para buscar em todo o sistema.
          </div>
        )}
        {grouped.map(({ config, items }) => (
          <CommandGroup key={config.key} heading={config.label}>
            {items.map((r) => (
              <CommandItem
                key={`${config.key}-${r.id}`}
                value={`${config.key}-${r.id}`}
                onSelect={() => go(r.path)}
                className="gap-3"
              >
                <config.icon className="h-4 w-4 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm text-foreground">{r.title}</span>
                  {r.subtitle && (
                    <span className="block truncate text-xs text-muted-foreground">
                      {r.subtitle}
                    </span>
                  )}
                </span>
              </CommandItem>
            ))}
          </CommandGroup>
        ))}
      </CommandList>
      <div className="border-t border-border px-4 py-2 text-xs text-muted-foreground">
        <kbd className="rounded border border-border bg-muted px-1 py-0.5 text-[10px]">↑↓</kbd>{' '}
        navegar ·{' '}
        <kbd className="rounded border border-border bg-muted px-1 py-0.5 text-[10px]">Enter</kbd>{' '}
        abrir ·{' '}
        <kbd className="rounded border border-border bg-muted px-1 py-0.5 text-[10px]">Esc</kbd>{' '}
        fechar
      </div>
    </CommandDialog>
  )
}
