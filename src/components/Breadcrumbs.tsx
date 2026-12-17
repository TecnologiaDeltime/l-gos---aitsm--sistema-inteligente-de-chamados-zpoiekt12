import { useMemo } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { ChevronRight, Home } from 'lucide-react'
import { ROOT_ROUTES } from '@/components/BackButton'

interface Crumb {
  label: string
  to?: string
}

/**
 * Grupos do menu lateral (Layout.tsx) com o prefixo de rota que pertence a cada
 * um e a rota "raiz" do grupo (usada como link do primeiro elo do breadcrumb).
 */
const NAV_GROUPS: { label: string; prefixes: string[]; root: string }[] = [
  {
    label: 'Dashboard',
    prefixes: ['/dashboard', '/operator-dashboard', '/dashboard-gerencial', '/apresentacao', '/tv'],
    root: '/dashboard',
  },
  {
    label: 'Tickets',
    prefixes: ['/tickets', '/chamados', '/atendimento', '/chat', '/catalogo', '/categorias'],
    root: '/tickets',
  },
  {
    label: 'Cliente',
    prefixes: [
      '/clients',
      '/contracts',
      '/horas-clientes',
      '/consumo-contratos',
      '/dashboard-contratos',
    ],
    root: '/clients',
  },
  { label: 'CMDB', prefixes: ['/cmdb', '/vault', '/inventario', '/laudos'], root: '/cmdb' },
  { label: 'Gestão de Mudanças', prefixes: ['/changes'], root: '/changes' },
  { label: 'Gestão de Problemas', prefixes: ['/problems'], root: '/problems' },
  { label: 'Gestão de Projetos', prefixes: ['/projetos'], root: '/projetos' },
  { label: 'Base de Conhecimento', prefixes: ['/knowledge-base'], root: '/knowledge-base' },
  { label: 'Gestão de Visitas', prefixes: ['/visitas-n2'], root: '/visitas-n2/dashboard' },
  {
    label: 'Relatórios',
    prefixes: ['/reports', '/recurrent-activities'],
    root: '/reports/implemented-features',
  },
  { label: 'Administração', prefixes: ['/operators', '/admin', '/profiles'], root: '/operators' },
  {
    label: 'Configurações',
    prefixes: ['/settings', '/queues', '/blocking', '/notifications', '/automations'],
    root: '/settings',
  },
  { label: 'Sugestões', prefixes: ['/suggestions'], root: '/suggestions' },
  { label: 'Pesquisa de Satisfação', prefixes: ['/satisfaction'], root: '/satisfaction' },
  { label: 'Equipes', prefixes: ['/team'], root: '/team' },
  { label: 'Ajuda', prefixes: ['/ajuda'], root: '/ajuda' },
  { label: 'Integrações', prefixes: ['/integracoes'], root: '/integracoes' },
]

/** Rótulo por rota exata — mesmos rótulos do menu lateral e das páginas. */
const PATH_LABELS: Record<string, string> = {
  // Atendimento / Tickets
  '/atendimento': 'Atendimento Omnichannel',
  '/chat': 'Chat de Operadores',
  '/chat/historico': 'Histórico de Chat',
  '/tickets/new': 'Abrir Chamado',
  '/tickets/scheduled': 'Tickets Programados',
  '/tickets/retained': 'Chamados Retidos',
  '/tickets/approvals': 'Aprovações',
  '/chamados/novo': 'Abrir Chamado',
  '/catalogo': 'Catálogo de Atividades',
  '/categorias': 'Catálogo de Atividades',
  '/activity-catalog': 'Catálogo de Atividades',
  // Dashboard
  '/dashboard': 'Painel de Tickets',
  '/dashboard/agentes': 'Painel de Agentes',
  '/operator-dashboard': 'Painel do Operador',
  '/dashboard-gerencial': 'Dashboard Gerencial',
  '/apresentacao': 'Apresentação Executiva',
  '/tv': 'Modo TV (Painel Monitor)',
  // Cliente
  '/clients': 'Cadastro de Clientes',
  '/clients/new': 'Novo Cliente',
  '/contracts': 'Contrato',
  '/contracts/dashboard': 'Dashboard de Contratos',
  '/contracts/new': 'Novo Contrato',
  '/contracts/consumption': 'Consumo de Contratos',
  '/horas-clientes': 'Horas Clientes',
  '/consumo-contratos': 'Consumo de Contratos',
  '/dashboard-contratos': 'Dashboard de Contratos',
  // CMDB
  '/cmdb': 'CMDB',
  '/cmdb/assets': 'Ativos',
  '/cmdb/assets/new': 'Novo Ativo',
  '/cmdb/configuration-items': 'Itens de Configuração',
  '/cmdb/configuration-items/new': 'Novo Item de Configuração',
  '/cmdb/import': 'Importar Ativos',
  '/cmdb/types': 'Tipos de Configuração',
  '/vault': 'Cofre de Senhas',
  '/inventario': 'Inventário de Aparelhos',
  '/laudos': 'Laudos Fotográficos',
  // Mudanças
  '/changes': 'Dashboard de Mudanças',
  '/changes/list': 'Requisições de Mudança (RDM)',
  '/changes/new': 'Nova Mudança',
  '/changes/my': 'Minhas Mudanças',
  '/changes/pending': 'Mudanças Pendentes de Aprovação',
  '/changes/calendar': 'Calendário de Mudanças',
  '/changes/committee': 'Comitê de Mudanças',
  '/changes/types': 'Tipos de Mudança',
  '/changes/templates': 'Catálogo de Mudança Padrão',
  '/changes/normal-templates': 'Catálogo de Mudança Normal',
  '/changes/reports': 'Relatórios',
  '/changes/settings': 'Configurações',
  // Problemas
  '/problems': 'Dashboard de Problemas',
  '/problems/list': 'Lista de Problemas',
  '/problems/new': 'Novo Problema',
  '/problems/my': 'Meus Problemas',
  '/problems/investigation': 'Problemas em Investigação',
  '/problems/effectiveness': 'Análise de Efetividade',
  '/problems/pending': 'Problemas Pendentes',
  '/problems/closed': 'Problemas Encerrados',
  '/problems/known-errors': 'Base de Erros Conhecidos',
  '/problems/reports': 'Relatórios',
  '/problems/settings': 'Configurações',
  // Projetos
  '/projetos': 'Painel de Projetos',
  '/projetos/novo': 'Novo Projeto',
  // Base de Conhecimento
  '/knowledge-base': 'Artigos da Base',
  // Relatórios
  '/recurrent-activities': 'Atividades Recorrentes',
  '/reports/implemented-features': 'Funcionalidades Implantadas',
  '/reports/alert-audit': 'Auditoria de Alertas',
  '/reports/monthly-client': 'Relatório Mensal do Cliente',
  '/reports/clients': 'Extração de Clientes',
  '/reports/operator-hours': 'Horas por Operador',
  '/reports/tickets': 'Relatório de Chamados',
  '/reports/approvals': 'Relatório de Aprovações',
  '/reports/ticket-interactions': 'Interações nos Chamados',
  '/reports/worked-hours': 'Horas Trabalhadas',
  '/reports/horas-excluidas': 'Horas Excluídas',
  '/reports/horas-alteradas': 'Horas Alteradas',
  '/reports/comparativo-horas': 'Comparativo de Horas',
  '/reports/assets': 'Relatório de Ativos',
  '/reports/asset-automations': 'Automações de Ativos',
  '/reports/zabbix': 'Relatório de Chamados Zabbix',
  '/reports/changes': 'Relatório de Mudanças',
  '/reports/fechamento-periodo': 'Fechamento de Período',
  // Administração
  '/operators': 'Operadores',
  '/admin/operators': 'Operadores',
  '/admin/operador-allocation': 'Alocação de Operadores',
  '/profiles': 'Perfis de Acesso',
  '/admin/profiles': 'Perfis de Acesso',
  '/settings/profiles': 'Perfis de Acesso',
  '/team': 'Equipes',
  '/team/new': 'Nova Equipe',
  // Configurações
  '/settings': 'Configurações Gerais',
  '/settings/sla': 'Configurações de SLA',
  '/settings/ticket-templates': 'Modelos de Chamados',
  '/queues': 'Filas',
  '/blocking': 'Bloqueio de Clientes',
  '/notifications': 'Notificações',
  '/automations': 'Central de Automações',
  // Outros
  '/satisfaction': 'Pesquisa de Satisfação',
  '/suggestions': 'Sugestões',
  '/ajuda': 'Central de Ajuda',
  // Integrações (tela de configuração da integração Nexus)
  '/integracoes': 'Configuração de integração',
}

/** Variantes com ?tab= — mesmos rótulos dos itens de menu que apontam para abas. */
const QUERY_LABELS: Record<string, string> = {
  '/settings?tab=portal': 'Portal do Cliente (Gestão)',
  '/settings?tab=auto_assign': 'Distribuição Automática',
  '/settings?tab=prtg': 'Monitoramento & PRTG',
  '/settings?tab=client_notif': 'Notificações de Clientes',
  '/settings?tab=security': 'Segurança & Sessão',
  '/settings?tab=email_alerts': 'Alertas por E-mail',
  '/settings?tab=email': 'Caixa de E-mail & IMAP',
  '/settings?tab=design': 'Design & Cores',
  '/knowledge-base?tab=drafts': 'Rascunhos de IA',
  '/knowledge-base?tab=curation': 'Cura e Atualização (IA)',
}

/**
 * Telas de detalhe/edição (rota com id): rótulo legível em português, sem link —
 * o título da própria página complementa o caminho.
 */
const DETAIL_PATTERNS: { regex: RegExp; label: string }[] = [
  { regex: /^\/tickets\/[^/]+$/, label: 'Detalhe do Chamado' },
  { regex: /^\/clients\/[^/]+\/edit$/, label: 'Edição de Cliente' },
  { regex: /^\/contracts\/[^/]+$/, label: 'Detalhe do Contrato' },
  { regex: /^\/contracts\/[^/]+\/edit$/, label: 'Edição de Contrato' },
  { regex: /^\/projetos\/[^/]+$/, label: 'Detalhe do Projeto' },
  { regex: /^\/cmdb\/assets\/[^/]+$/, label: 'Detalhe do Ativo' },
  { regex: /^\/cmdb\/configuration-items\/[^/]+$/, label: 'Detalhe do Item de Configuração' },
  { regex: /^\/cmdb\/configuration-items\/[^/]+\/edit$/, label: 'Edição do Item de Configuração' },
  { regex: /^\/automations\/[^/]+\/edit$/, label: 'Edição de Automação' },
  { regex: /^\/changes\/[^/]+$/, label: 'Detalhe da Mudança' },
  { regex: /^\/problems\/[^/]+$/, label: 'Detalhe do Problema' },
  { regex: /^\/visitas-n2\/[^/]+$/, label: 'Detalhe da Visita' },
]

function findGroup(pathname: string) {
  return NAV_GROUPS.find((g) =>
    g.prefixes.some((p) => pathname === p || pathname.startsWith(`${p}/`)),
  )
}

/**
 * Trilha de navegação global, logo após o botão de voltar no cabeçalho do Layout.
 * Espelha a hierarquia do menu lateral (Grupo / Item, ex.: CMDB / Ativos) usando
 * os rótulos reais do menu — nunca slugs crus. A fila principal (/tickets), a raiz
 * (/) e as telas fora do Layout (login, portais) não exibem a trilha — mesma
 * regra de ROOT_ROUTES do BackButton.
 */
export function Breadcrumbs() {
  const location = useLocation()

  const crumbs = useMemo<Crumb[]>(() => {
    if (ROOT_ROUTES.has(location.pathname)) return []
    const { pathname, search } = location
    if (!pathname.split('/').filter(Boolean).length) return []

    const group = findGroup(pathname)
    const trail: Crumb[] = []

    // O grupo entra como elo clicável, exceto quando a página atual é a própria
    // raiz do grupo (ex.: /cmdb — a trilha seria "CMDB / CMDB").
    const isGroupRoot = group
      ? pathname === group.root || (pathname === group.prefixes[0] && !search)
      : false
    const hasQueryMatch = Boolean(QUERY_LABELS[`${pathname}${search}`])
    if (group && (!isGroupRoot || hasQueryMatch)) {
      trail.push({ label: group.label, to: group.root })
    }

    // 1) Variante com ?tab= conhecida (itens de menu que apontam para abas)
    const queryLabel = QUERY_LABELS[`${pathname}${search}`]
    if (queryLabel) {
      trail.push({ label: queryLabel })
      return trail
    }

    // 2) Rota exata do mapa (mesmos rótulos do menu lateral)
    const pathLabel = PATH_LABELS[pathname]
    if (pathLabel) {
      trail.push({ label: pathLabel })
      return trail
    }

    // 3) Detalhe/edição por id: um único elo não clicável com rótulo legível
    const detail = DETAIL_PATTERNS.find((p) => p.regex.test(pathname))
    if (detail) {
      trail.push({ label: detail.label })
      return trail
    }

    // 4) Fallback: caminha pelos segmentos; só os prefixos conhecidos viram elo,
    //    o segmento final desconhecido vira "Detalhe" e intermediários são omitidos.
    let acc = ''
    const segs = pathname.split('/').filter(Boolean)
    segs.forEach((seg, idx) => {
      acc += `/${seg}`
      const label = PATH_LABELS[acc]
      if (label) {
        trail.push({ label, to: acc })
      } else if (idx === segs.length - 1) {
        trail.push({ label: 'Detalhe' })
      }
    })
    return trail
  }, [location.pathname, location.search])

  if (crumbs.length === 0) return null

  return (
    <nav aria-label="Trilha de navegação" className="hidden md:block min-w-0">
      <ol className="flex items-center gap-1 text-xs overflow-hidden">
        <li className="flex items-center shrink-0">
          <Link
            to="/tickets"
            className="flex items-center text-muted-foreground transition-colors duration-200 hover:text-foreground"
            aria-label="Início (Fila de Tickets)"
          >
            <Home className="h-3.5 w-3.5" />
          </Link>
        </li>
        {crumbs.map((crumb, idx) => (
          <li key={`${crumb.label}-${idx}`} className="flex items-center gap-1 min-w-0">
            <ChevronRight
              className="h-3 w-3 shrink-0 text-muted-foreground/60"
              aria-hidden="true"
            />
            {idx === crumbs.length - 1 || !crumb.to ? (
              <span className="truncate font-medium text-foreground" aria-current="page">
                {crumb.label}
              </span>
            ) : (
              <Link
                to={crumb.to}
                className="truncate text-muted-foreground transition-colors duration-200 hover:text-foreground"
              >
                {crumb.label}
              </Link>
            )}
          </li>
        ))}
      </ol>
    </nav>
  )
}
