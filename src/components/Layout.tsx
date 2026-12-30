import { useState, useEffect } from 'react'
import { Outlet, Link, useLocation, useNavigate } from 'react-router-dom'
import {
  LayoutDashboard,
  Ticket,
  PlusCircle,
  Building2,
  FileText,
  Users,
  Inbox,
  Mail,
  Tags,
  BarChart3,
  FileBarChart,
  BookOpen,
  Boxes,
  Server,
  Settings,
  Bell,
  LogOut,
  Menu,
  Shield,
  ShieldAlert,
  ShieldCheck,
  User,
  CheckCheck,
  CheckSquare,
  Upload,
  FileCheck,
  MapPin,
  Star,
  CalendarClock,
  Gauge,
  ShieldOff,
  Workflow,
  ListTree,
  Clock,
  Hourglass,
  Timer,
  ChevronDown,
  ChevronRight,
  GitBranch,
  Bug,
  Search,
  CheckCircle2,
  RefreshCw,
  DollarSign,
  FileSearch,
  Volume2,
  VolumeX,
  Lock,
  Palette,
  Sun,
  Moon,
  Sparkles,
  PanelLeftClose,
  PanelLeftOpen,
  Bot,
  Activity,
  Tv,
  MessageSquare,
  History,
  FolderKanban,
  Send,
  Presentation,
  Lightbulb,
  Camera,
  HelpCircle,
  Smartphone,
  Trash2,
  PencilLine,
  Scale,
  CalendarCheck2,
  Radar,
  Headset,
  Plug,
} from 'lucide-react'
import { useAuth } from '@/hooks/use-auth'
import { getUserAvatarUrl } from '@/lib/avatar'
import { useTheme } from '@/hooks/use-theme'
import { normalizeThemeVariant, getDisplayLogoUrl } from '@/services/design-settings'
import { usePermissions } from '@/hooks/use-permissions'
import { useIsMobile } from '@/hooks/use-mobile'
import { useAlertMute } from '@/hooks/use-alert-mute'
import { useToast } from '@/hooks/use-toast'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { Button } from '@/components/ui/button'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Sheet, SheetContent, SheetTrigger } from '@/components/ui/sheet'
import {
  getNotifications,
  markNotificationRead,
  NotificationRecord,
} from '@/services/notifications'
import { AppFooter } from '@/components/AppFooter'
import { BackButton } from '@/components/BackButton'
import { Breadcrumbs } from '@/components/Breadcrumbs'
import { GlobalSearch } from '@/components/GlobalSearch'
import { AiAssistantDrawer } from '@/components/AiAssistantDrawer'
import { NewTicketToast } from '@/components/NewTicketToast'
import { RefreshIndicator } from '@/components/RefreshIndicator'
import pb from '@/lib/pocketbase/client'
import { autoRegisterMenuItems } from '@/lib/permissions-registry'
import { fetchNexusUrl, normalizeNexusUrl } from '@/lib/nexus-url'
import { fetchVisitasUrl, normalizeVisitasUrl } from '@/lib/visitas-url'
import { LogosMonogram } from '@/components/brand/LogosLogo'
import { ChatTopBarIcon } from '@/components/chat/ChatTopBarIcon'

export default function Layout() {
  const { user, signOut } = useAuth()
  const { theme, toggleTheme, designSettings } = useTheme()
  const permissions = usePermissions()
  const navigate = useNavigate()
  const location = useLocation()
  const isMobile = useIsMobile()
  const { isMuted, toggleMute, loading: muteLoading } = useAlertMute()
  const { toast } = useToast()

  const [notifications, setNotifications] = useState<NotificationRecord[]>([])
  const [globalSearchOpen, setGlobalSearchOpen] = useState(false)
  const [mobileOpen, setMobileOpen] = useState(false)
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('logos_sidebar_collapsed')
      return saved === 'true'
    } catch {
      return false
    }
  })

  const toggleSidebarCollapse = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev
      try {
        localStorage.setItem('logos_sidebar_collapsed', String(next))
      } catch {
        /* intentionally ignored */
      }
      return next
    })
  }

  const [clientMenuOpen, setClientMenuOpen] = useState(false)
  const [chamadosMenuOpen, setChamadosMenuOpen] = useState(false)
  const [dashboardMenuOpen, setDashboardMenuOpen] = useState(false)
  const [changesMenuOpen, setChangesMenuOpen] = useState(false)
  const [problemsMenuOpen, setProblemsMenuOpen] = useState(false)
  const [suggestionsMenuOpen, setSuggestionsMenuOpen] = useState(false)

  const [visitsN2MenuOpen, setVisitsN2MenuOpen] = useState(false)
  const [configuracoesMenuOpen, setConfiguracoesMenuOpen] = useState(false)
  const [relatoriosMenuOpen, setRelatoriosMenuOpen] = useState(false)
  const [cmdbMenuOpen, setCmdbMenuOpen] = useState(false)
  const [adminMenuOpen, setAdminMenuOpen] = useState(false)
  const [knowledgeMenuOpen, setKnowledgeMenuOpen] = useState(false)
  const [projectsMenuOpen, setProjectsMenuOpen] = useState(false)
  const [helpMenuOpen, setHelpMenuOpen] = useState(false)
  const [integracoesMenuOpen, setIntegracoesMenuOpen] = useState(false)
  // URL do Sistema Nexus (system_settings.integrations_nexus_url) para o item Nexus do menu
  const [nexusUrl, setNexusUrl] = useState<string>(() => normalizeNexusUrl(''))
  // URL da Gestão Visitas Técnicas N2 (system_settings.integrations_visitas_url)
  const [visitasUrl, setVisitasUrl] = useState<string>(() => normalizeVisitasUrl(''))

  useEffect(() => {
    let cancelled = false
    fetchNexusUrl()
      .then(({ url }) => {
        if (!cancelled) setNexusUrl(normalizeNexusUrl(url))
      })
      .catch(() => {})
    fetchVisitasUrl()
      .then(({ url }) => {
        if (!cancelled) setVisitasUrl(normalizeVisitasUrl(url))
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (user) {
      getNotifications(user.id)
        .then(setNotifications)
        .catch(() => {})
    }
  }, [user])

  const unreadCount = notifications.filter((n) => !n.read).length

  const handleMarkRead = (id: string) => {
    markNotificationRead(id).then(() => {
      setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)))
    })
  }

  const knowledgeSubmenuItems = [
    {
      label: 'Artigos da Base',
      path: '/knowledge-base',
      icon: BookOpen,
      show: permissions.canAccessItem('knowledge', 'knowledge_base'),
    },
    {
      label: 'Rascunhos de IA',
      path: '/knowledge-base?tab=drafts',
      icon: Sparkles,
      show: permissions.canAccessItem('knowledge', 'knowledge_drafts'),
    },
    {
      label: 'Cura e Atualização (IA)',
      path: '/knowledge-base?tab=curation',
      icon: RefreshCw,
      show: permissions.canAccessItem('knowledge', 'knowledge_curation'),
    },
  ]

  const knowledgeGroupVisible =
    !permissions.isModuleHidden('knowledge') && knowledgeSubmenuItems.some((i) => i.show)

  const projectsSubmenuItems = [
    {
      label: 'Painel de Projetos',
      path: '/projetos',
      icon: FolderKanban,
      show: permissions.canAccessItem('projects', 'projects_list'),
    },
    {
      label: 'Novo Projeto',
      path: '/projetos/novo',
      icon: PlusCircle,
      show: permissions.canAccessItem('projects', 'projects_create'),
    },
  ]

  const projectsGroupVisible =
    !permissions.isModuleHidden('projects') && projectsSubmenuItems.some((i) => i.show)

  const navItems = [
    {
      label: 'Pesquisa de Satisfação',
      path: '/satisfaction',
      icon: Star,
      show: permissions.canAccessItem('visits', 'visits_satisfaction'),
    },
  ]

  const clientSubmenuItems = [
    {
      label: 'Cadastro de Clientes',
      path: '/clients',
      icon: Building2,
      show: permissions.canAccessItem('clients', 'clients_cadastro'),
    },
    {
      label: 'Contrato',
      path: '/contracts',
      icon: FileText,
      show: permissions.canAccessItem('clients', 'clients_contrato'),
    },
    {
      label: 'Horas Clientes',
      path: '/horas-clientes',
      icon: Hourglass,
      show: permissions.canAccessItem('clients', 'clients_horas'),
    },
    {
      label: 'Consumo de Contratos',
      path: '/contracts/consumption',
      icon: Gauge,
      show: permissions.canAccessItem('clients', 'clients_consumo'),
    },
    {
      label: 'Dashboard de Contratos',
      path: '/contracts/dashboard',
      icon: CalendarClock,
      show: permissions.canAccessItem('clients', 'clients_dashboard'),
    },
  ]

  const clientGroupVisible =
    !permissions.isModuleHidden('clients') && clientSubmenuItems.some((i) => i.show)

  const chamadosSubmenuItems = [
    {
      label: 'Atendimento Omnichannel',
      path: '/atendimento',
      icon: Sparkles,
      show: permissions.canAccessItem('atendimento', 'atendimento_omnichannel'),
    },
    {
      label: 'Central de Atendimento via Chat',
      path: '/chat-central',
      icon: Headset,
      show: permissions.canAccessItem('atendimento', 'chat_attendance_view'),
    },
    {
      label: 'Chat de Operadores',
      path: '/chat',
      icon: MessageSquare,
      show: permissions.canAccessItem('chat', 'chat_operadores'),
    },
    {
      label: 'Histórico de Chat',
      path: '/chat/historico',
      icon: History,
      show:
        permissions.canAccessItem('chat', 'chat_operadores') &&
        permissions.canAccessItem('chat', 'chat_historico'),
    },
    {
      label: 'Fila de Tickets',
      path: '/tickets',
      icon: Ticket,
      show: permissions.canAccessItem('tickets', 'tickets_fila'),
    },
    {
      label: 'Tickets Programados',
      path: '/tickets/scheduled',
      icon: CalendarClock,
      show: permissions.canAccessItem('tickets', 'tickets_scheduled'),
    },
    {
      label: 'Chamados Retidos',
      path: '/tickets/retained',
      icon: ShieldAlert,
      show:
        permissions.canAccessItem('tickets', 'tickets_retained') &&
        (permissions.isAdmin || permissions.isGestor),
    },
    {
      label: 'Abrir Chamado',
      path: '/chamados/novo',
      icon: PlusCircle,
      show:
        permissions.canAccessItem('tickets', 'tickets_novo') &&
        permissions.canWriteModule('tickets'),
    },
    {
      label: 'Catálogo de Atividades',
      path: '/catalogo',
      icon: ListTree,
      show:
        permissions.canAccessItem('tickets', 'tickets_catalogo') && permissions.canManageCategories,
    },
    {
      label: 'Aprovações',
      path: '/tickets/approvals',
      icon: ShieldCheck,
      show: permissions.canAccessItem('tickets', 'tickets_aprovacoes'),
    },
  ]

  const dashboardSubmenuItems = [
    {
      label: 'Painel do Operador',
      path: '/operator-dashboard',
      icon: LayoutDashboard,
      show: permissions.canAccessItem('dashboard', 'meu_painel'),
    },
    {
      label: 'Dashboard Gerencial',
      path: '/dashboard-gerencial',
      icon: LayoutDashboard,
      show: permissions.canAccessItem('dashboard', 'dashboard_gerencial'),
    },
    {
      label: 'Painel de Tickets',
      path: '/dashboard',
      icon: LayoutDashboard,
      show: permissions.canAccessItem('dashboard', 'painel_tickets'),
    },
    {
      label: 'Modo TV (Painel Monitor)',
      path: '/tv',
      icon: Tv,
      show: permissions.canAccessItem('dashboard', 'modo_tv'),
    },
    {
      label: 'Apresentação Executiva',
      path: '/apresentacao',
      icon: Presentation,
      show: permissions.canAccessItem('dashboard', 'apresentacao_executiva'),
    },
    {
      label: 'Painel de Agentes',
      path: '/dashboard/agentes',
      icon: Bot,
      description: 'Agentes e automações: situação, última ação, atuação e acurácia',
      show: permissions.canAccessItem('dashboard', 'agents_dashboard_view'),
    },
  ]

  const dashboardGroupVisible =
    !permissions.isModuleHidden('dashboard') && dashboardSubmenuItems.some((i) => i.show)

  const chamadosGroupVisible =
    !permissions.isModuleHidden('tickets') && chamadosSubmenuItems.some((i) => i.show)

  // Grupo CMDB: ativos, itens de configuração, cofre, inventário de aparelhos e laudos.
  // Inventário e Laudos entram aqui por decisão do usuário (antes eram grupos próprios);
  // as permissões continuam a dos módulos de origem (inventory e laudos).
  const cmdbSubmenuItems = [
    {
      label: 'Ativos',
      path: '/cmdb/assets',
      icon: Server,
      show: permissions.canAccessItem('cmdb', 'cmdb_assets'),
    },
    {
      label: 'Itens de Configuração',
      path: '/cmdb/configuration-items',
      icon: Boxes,
      show: permissions.canAccessItem('cmdb', 'cmdb_items'),
    },
    {
      label: 'Cofre de Senhas',
      path: '/vault',
      icon: Lock,
      show: permissions.canAccessVault,
    },
    {
      label: 'Inventário de Aparelhos',
      path: '/inventario',
      icon: Smartphone,
      show:
        permissions.canAccessItem('inventory', 'inventario_consultar') ||
        permissions.canAccessItem('inventory', 'inventario_gerenciar'),
    },
    {
      label: 'Laudos Fotográficos',
      path: '/laudos',
      icon: Camera,
      show:
        permissions.canAccessItem('laudos', 'laudos_enviar') ||
        permissions.canAccessItem('laudos', 'laudos_gerenciar'),
    },
  ]
  const cmdbGroupVisible =
    !permissions.isModuleHidden('cmdb') && cmdbSubmenuItems.some((i) => i.show)

  const changesSubmenuItems = [
    {
      label: 'Dashboard de Mudanças',
      path: '/changes',
      icon: LayoutDashboard,
      show: permissions.canAccessItem('changes', 'changes_dashboard'),
    },
    {
      label: 'Requisições de Mudança (RDM)',
      path: '/changes/list',
      icon: FileText,
      show: permissions.canAccessItem('changes', 'changes_list'),
    },
    {
      label: 'Minhas Mudanças',
      path: '/changes/my',
      icon: User,
      show: permissions.canAccessItem('changes', 'changes_my'),
    },
    {
      label: 'Mudanças Pendentes de Aprovação',
      path: '/changes/pending',
      icon: Clock,
      show: permissions.canAccessItem('changes', 'changes_pending'),
    },
    {
      label: 'Calendário de Mudanças',
      path: '/changes/calendar',
      icon: CalendarClock,
      show: permissions.canAccessItem('changes', 'changes_calendar'),
    },
    {
      label: 'Comitê de Mudanças',
      path: '/changes/committee',
      icon: Users,
      show: permissions.canAccessItem('changes', 'changes_committee'),
    },
    {
      label: 'Tipos de Mudança',
      path: '/changes/types',
      icon: Tags,
      show:
        permissions.canAccessItem('changes', 'changes_types') &&
        permissions.canWriteModule('changes'),
    },
    {
      label: 'Catálogo de Mudança Padrão',
      path: '/changes/templates',
      icon: FileCheck,
      show:
        permissions.canAccessItem('changes', 'changes_templates') &&
        permissions.canWriteModule('changes'),
    },
    {
      label: 'Catálogo de Mudança Normal',
      path: '/changes/normal-templates',
      icon: FileCheck,
      show:
        permissions.canAccessItem('changes', 'changes_normal_templates') &&
        permissions.canWriteModule('changes'),
    },
    {
      label: 'Relatórios',
      path: '/changes/reports',
      icon: BarChart3,
      show: permissions.canAccessItem('changes', 'changes_reports'),
    },
    {
      label: 'Configurações',
      path: '/changes/settings',
      icon: Settings,
      show:
        permissions.canAccessItem('changes', 'changes_settings') &&
        permissions.canWriteModule('settings'),
    },
  ]
  const changesGroupVisible =
    !permissions.isModuleHidden('changes') && changesSubmenuItems.some((i) => i.show)

  const problemsSubmenuItems = [
    {
      label: 'Dashboard de Problemas',
      path: '/problems',
      icon: LayoutDashboard,
      show: permissions.canAccessItem('problems', 'problems_dashboard'),
    },
    {
      label: 'Lista de Problemas',
      path: '/problems/list',
      icon: Bug,
      show: permissions.canAccessItem('problems', 'problems_list'),
    },
    {
      label: 'Novo Problema',
      path: '/problems/new',
      icon: PlusCircle,
      show: permissions.canAccessItem('problems', 'problems_new'),
    },
    {
      label: 'Meus Problemas',
      path: '/problems/my',
      icon: User,
      show: permissions.canAccessItem('problems', 'problems_my'),
    },
    {
      label: 'Problemas em Investigação',
      path: '/problems/investigation',
      icon: Search,
      show: permissions.canAccessItem('problems', 'problems_investigation'),
    },
    {
      label: 'Análise de Efetividade',
      path: '/problems/effectiveness',
      icon: Gauge,
      show: permissions.canAccessItem('problems', 'problems_effectiveness'),
    },
    {
      label: 'Problemas Pendentes',
      path: '/problems/pending',
      icon: Clock,
      show: permissions.canAccessItem('problems', 'problems_pending'),
    },
    {
      label: 'Problemas Encerrados',
      path: '/problems/closed',
      icon: CheckCircle2,
      show: permissions.canAccessItem('problems', 'problems_closed'),
    },
    {
      label: 'Base de Erros Conhecidos',
      path: '/problems/known-errors',
      icon: BookOpen,
      show: permissions.canAccessItem('problems', 'problems_known_errors'),
    },
    {
      label: 'Relatórios',
      path: '/problems/reports',
      icon: BarChart3,
      show: permissions.canAccessItem('problems', 'problems_reports'),
    },
    {
      label: 'Configurações',
      path: '/problems/settings',
      icon: Settings,
      show: permissions.canAccessItem('problems', 'problems_settings'),
    },
  ]
  const problemsGroupVisible =
    !permissions.isModuleHidden('problems') && problemsSubmenuItems.some((i) => i.show)

  const visitsN2SubmenuItems = [
    {
      label: 'Dashboard de Visitas',
      path: '/visitas-n2/dashboard',
      icon: LayoutDashboard,
      show: permissions.canAccessItem('visits', 'visits_n2_dashboard'),
    },
    {
      label: 'Calendário de Visitas',
      path: '/visitas-n2/calendar',
      icon: CalendarClock,
      show: permissions.canAccessItem('visits', 'visits_n2_calendar'),
    },
    {
      label: 'Lista de Visitas',
      path: '/visitas-n2/list',
      icon: Ticket,
      show: permissions.canAccessItem('visits', 'visits_n2_list'),
    },
    {
      label: 'Nova Visita',
      path: '/visitas-n2/new',
      icon: PlusCircle,
      show: permissions.canAccessItem('visits', 'visits_n2_new'),
    },
    {
      label: 'Minhas Visitas',
      path: '/visitas-n2/my',
      icon: User,
      show: permissions.canAccessItem('visits', 'visits_n2_my'),
    },
    {
      label: 'Despesas',
      path: '/visitas-n2/expenses',
      icon: FileCheck,
      show: permissions.canAccessItem('visits', 'visits_n2_expenses'),
    },
    {
      label: 'Ordens de Serviço',
      path: '/visitas-n2/service-orders',
      icon: FileText,
      show: permissions.canAccessItem('visits', 'visits_n2_service_orders'),
    },
    {
      label: 'Assinaturas',
      path: '/visitas-n2/signatures',
      icon: CheckCheck,
      show: permissions.canAccessItem('visits', 'visits_n2_signatures'),
    },
    {
      label: 'Checklists de Visita',
      path: '/visitas-n2/checklists',
      icon: ListTree,
      show: permissions.canAccessItem('visits', 'visits_n2_checklists'),
    },
    {
      label: 'Visitas Recorrentes',
      path: '/visitas-n2/recurring',
      icon: RefreshCw,
      show: permissions.canAccessItem('visits', 'visits_n2_recurring'),
    },
    {
      label: 'Disponibilidade de Operadores',
      path: '/visitas-n2/availability',
      icon: Clock,
      show: permissions.canAccessItem('visits', 'visits_n2_availability'),
    },
    {
      label: 'Taxas de KM',
      path: '/visitas-n2/km-rates',
      icon: Gauge,
      show: permissions.canAccessItem('visits', 'visits_n2_km_rates'),
    },
    {
      label: 'Relatórios',
      path: '/visitas-n2/reports',
      icon: BarChart3,
      show: permissions.canAccessItem('visits', 'visits_n2_reports'),
    },
  ]
  const visitsN2GroupVisible =
    !permissions.isModuleHidden('visits') && visitsN2SubmenuItems.some((i) => i.show)

  const suggestionsSubmenuItems = [
    {
      label: 'Sugestões',
      path: '/suggestions',
      icon: Lightbulb,
      show:
        permissions.canAccessItem('suggestions', 'suggestions_enviar') ||
        permissions.canAccessItem('suggestions', 'suggestions_gerenciar'),
    },
  ]
  const suggestionsGroupVisible =
    !permissions.isModuleHidden('suggestions') && suggestionsSubmenuItems.some((i) => i.show)

  // Central de Ajuda: grupo próprio, visível a todos os logados (permissão 'help' nasce concedida)
  const helpSubmenuItems = [
    {
      label: 'Central de Ajuda',
      path: '/ajuda',
      icon: HelpCircle,
      show: permissions.canAccessItem('help', 'help_central'),
    },
  ]
  const helpGroupVisible =
    !permissions.isModuleHidden('help') && helpSubmenuItems.some((i) => i.show)

  // Integrações: acesso ao Sistema Nexus e à Gestão Visitas Técnicas N2.
  // Os itens abrem DIRETO a URL em nova aba (system_settings
  // integrations_nexus_url / integrations_visitas_url, com fallback);
  // a tela de configuração fica em /integracoes.
  const integracoesSubmenuItems = [
    {
      label: 'Nexus',
      path: nexusUrl,
      icon: Plug,
      external: true,
      show: permissions.canAccessItem('integracoes', 'integrations_view'),
    },
    {
      label: 'Gestão Visitas Técnicas N2',
      path: visitasUrl,
      icon: CalendarClock,
      external: true,
      show: permissions.canAccessItem('integracoes', 'integrations_view'),
    },
  ]
  const integracoesGroupVisible =
    !permissions.isModuleHidden('integracoes') && integracoesSubmenuItems.some((i) => i.show)

  const adminSubmenuItems = [
    {
      label: 'Operadores',
      path: '/operators',
      icon: Users,
      show:
        permissions.canAccessItem('admin', 'admin_operators') &&
        (permissions.canReadModule('operators') || permissions.isAdmin),
    },
    {
      label: 'Perfis de Acesso',
      path: '/profiles',
      icon: Shield,
      show:
        permissions.canAccessItem('admin', 'admin_profiles') &&
        (permissions.canReadModule('profiles') || permissions.isAdmin),
    },
    {
      label: 'Alocação de Operadores',
      path: '/admin/operador-allocation',
      icon: MapPin,
      show:
        permissions.canAccessItem('admin', 'admin_operator_allocations') &&
        (permissions.canReadModule('operators') || permissions.isAdmin),
    },
  ]
  const adminGroupVisible =
    (!permissions.isModuleHidden('operators') || !permissions.isModuleHidden('profiles')) &&
    adminSubmenuItems.some((i) => i.show)

  const configuracoesSubmenuItems = [
    {
      label: 'Console AITSM (Protótipo)',
      path: '/console-aitsm.html',
      icon: Sparkles,
      show: permissions.canAccessItem('settings', 'settings_aitsm_console'),
      external: true,
    },
    {
      label: 'Perfis de Acesso',
      path: '/profiles',
      icon: Shield,
      show:
        permissions.canAccessItem('admin', 'admin_profiles') &&
        (permissions.canReadModule('profiles') || permissions.isAdmin),
    },
    {
      label: 'Portal do Cliente (Gestão)',
      path: '/settings?tab=portal',
      icon: Settings,
      show: permissions.canAccessItem('settings', 'settings_portal'),
    },
    {
      label: 'Distribuição Automática',
      path: '/settings?tab=auto_assign',
      icon: Bot,
      show: permissions.canAccessItem('settings', 'settings_auto_assign'),
    },
    {
      label: 'Monitoramento & PRTG',
      path: '/settings?tab=prtg',
      icon: Activity,
      show: permissions.canAccessItem('settings', 'settings_prtg_monitoring'),
    },
    {
      label: 'Notificações de Clientes',
      path: '/settings?tab=client_notif',
      icon: Bell,
      show: permissions.canAccessItem('settings', 'settings_client_notif'),
    },
    {
      label: 'Segurança & Sessão',
      path: '/settings?tab=security',
      icon: ShieldCheck,
      show: permissions.canAccessItem('settings', 'settings_security'),
    },
    {
      label: 'Modelos de Chamados',
      path: '/settings/ticket-templates',
      icon: FileText,
      show: permissions.canAccessItem('settings', 'settings_ticket_templates'),
    },
    {
      label: 'Alertas por E-mail',
      path: '/settings?tab=email_alerts',
      icon: Send,
      show:
        permissions.canAccessItem('settings', 'settings_email_alerts') &&
        permissions.canWriteModule('settings'),
    },
    {
      label: 'Caixa de E-mail & IMAP',
      path: '/settings?tab=email',
      icon: Mail,
      show:
        permissions.canAccessItem('settings', 'settings_email') &&
        permissions.canWriteModule('settings'),
    },
    {
      label: 'Configurações de SLA',
      path: '/settings/sla',
      icon: Clock,
      show:
        permissions.canAccessItem('settings', 'settings_sla') &&
        permissions.canWriteModule('settings'),
    },
    {
      label: 'Central de Automações',
      path: '/automations',
      icon: Workflow,
      show:
        permissions.canAccessItem('settings', 'settings_automations') &&
        permissions.canManageAutomations,
    },
    {
      label: 'Filas',
      path: '/queues',
      icon: Inbox,
      show: permissions.canAccessItem('settings', 'settings_queues') && permissions.canManageQueues,
    },
    {
      label: 'Bloqueio de Clientes',
      path: '/blocking',
      icon: ShieldOff,
      show: permissions.canAccessItem('settings', 'settings_blocking') && permissions.isAdmin,
    },
    {
      label: 'Notificações',
      path: '/notifications',
      icon: Bell,
      show:
        permissions.canAccessItem('settings', 'settings_notifications') &&
        !permissions.isModuleHidden('notifications'),
    },
    {
      label: 'Design & Cores',
      path: '/settings?tab=design',
      icon: Palette,
      show:
        permissions.canAccessItem('settings', 'settings_design') &&
        permissions.canWriteModule('settings'),
    },
    {
      label: 'Configurações Gerais',
      path: '/settings',
      icon: Settings,
      show:
        permissions.canAccessItem('settings', 'settings_general') &&
        permissions.canWriteModule('settings'),
    },
  ]
  const relatoriosSubmenuItems = [
    {
      label: 'Funcionalidades Implantadas',
      path: '/reports/implemented-features',
      icon: FileText,
      show: permissions.canAccessItem('reports', 'rep_implemented_features'),
    },
    {
      label: 'Auditoria de Alertas',
      path: '/reports/alert-audit',
      icon: FileSearch,
      show: permissions.canAccessItem('reports', 'rep_alert_audit'),
    },
    {
      label: 'Atividades Recorrentes',
      path: '/recurrent-activities',
      icon: BarChart3,
      show: permissions.canAccessItem('reports', 'rep_recurrent_activities'),
    },
    {
      label: 'Relatório Mensal do Cliente',
      path: '/reports/monthly-client',
      icon: BarChart3,
      show: permissions.canAccessItem('reports', 'rep_monthly_client'),
    },
    {
      label: 'Extração de Clientes',
      path: '/reports/clients',
      icon: BarChart3,
      show: permissions.canAccessItem('reports', 'rep_client_extraction'),
    },
    {
      label: 'Horas por Operador',
      path: '/reports/operator-hours',
      icon: BarChart3,
      show: permissions.canAccessItem('reports', 'rep_operator_hours'),
    },
    {
      label: 'Relatório de Chamados',
      path: '/reports/tickets',
      icon: Ticket,
      show: permissions.canAccessItem('reports', 'rep_tickets'),
    },
    {
      label: 'Relatório de Aprovações',
      path: '/reports/approvals',
      icon: CheckSquare,
      show: permissions.canAccessItem('reports', 'rep_approvals_report'),
    },
    {
      label: 'Interações nos Chamados',
      path: '/reports/ticket-interactions',
      icon: FileText,
      show: permissions.canAccessItem('reports', 'rep_ticket_interactions'),
    },
    {
      label: 'Horas Trabalhadas',
      path: '/reports/worked-hours',
      icon: Timer,
      show: permissions.canAccessItem('reports', 'rep_worked_hours'),
    },
    {
      label: 'Relatório de Ativos',
      path: '/reports/assets',
      icon: Server,
      show: permissions.canAccessItem('reports', 'rep_assets'),
    },
    {
      label: 'Automações de Ativos',
      path: '/reports/asset-automations',
      icon: Shield,
      show: permissions.canAccessItem('reports', 'rep_asset_automation_logs'),
    },
    {
      label: 'Horas Excluídas',
      path: '/reports/horas-excluidas',
      icon: Trash2,
      show: permissions.canAccessItem('reports', 'rep_deleted_hours'),
    },
    {
      label: 'Horas Alteradas',
      path: '/reports/horas-alteradas',
      icon: PencilLine,
      show: permissions.canAccessItem('reports', 'rep_changed_hours'),
    },
    {
      label: 'Comparativo de Horas',
      path: '/reports/comparativo-horas',
      icon: Scale,
      show: permissions.canAccessItem('reports', 'rep_hours_comparison'),
    },
    {
      label: 'Relatório de Chamados Zabbix',
      path: '/reports/zabbix',
      icon: Radar,
      show: permissions.canAccessItem('reports', 'rep_zabbix_report'),
    },
    {
      label: 'Relatório de Mudanças',
      path: '/reports/changes',
      icon: FileCheck,
      show: permissions.canAccessItem('reports', 'rep_changes_report'),
    },
    {
      label: 'Fechamento de Período',
      path: '/reports/fechamento-periodo',
      icon: CalendarCheck2,
      show:
        permissions.canAccessItem('reports', 'period_closing_manage') ||
        permissions.canAccessItem('reports', 'period_closing_approve') ||
        permissions.canAccessItem('reports', 'period_closing_report'),
    },
  ]
  const relatoriosGroupVisible =
    !permissions.isModuleHidden('reports') && relatoriosSubmenuItems.some((i) => i.show)

  // Auto-registro dinâmico de todos os menus na matriz de permissões
  // Garante que qualquer rota/item criado no Layout apareça na matriz sem edição manual!
  autoRegisterMenuItems('dashboard', 'Atendimento', dashboardSubmenuItems)
  autoRegisterMenuItems('tickets', 'Atendimento', chamadosSubmenuItems)
  autoRegisterMenuItems('clients', 'Operações & Gestão', clientSubmenuItems)
  autoRegisterMenuItems('cmdb', 'Operações & Gestão', cmdbSubmenuItems)
  autoRegisterMenuItems('changes', 'Operações & Gestão', changesSubmenuItems)
  autoRegisterMenuItems('problems', 'Operações & Gestão', problemsSubmenuItems)
  autoRegisterMenuItems('visits', 'Operações & Gestão', visitsN2SubmenuItems)
  autoRegisterMenuItems('projects', 'Operações & Gestão', projectsSubmenuItems)
  autoRegisterMenuItems('knowledge', 'Operações & Gestão', knowledgeSubmenuItems)
  autoRegisterMenuItems('reports', 'Relatórios & Qualidade', relatoriosSubmenuItems)
  autoRegisterMenuItems('admin', 'Administração', adminSubmenuItems)
  autoRegisterMenuItems('settings', 'Administração', configuracoesSubmenuItems)
  autoRegisterMenuItems('help', 'Operações & Gestão', helpSubmenuItems)
  autoRegisterMenuItems('integracoes', 'Administração', integracoesSubmenuItems)

  const configuracoesGroupVisible =
    !permissions.isModuleHidden('settings') && configuracoesSubmenuItems.some((i) => i.show)

  const satisfactionIdx = navItems.findIndex((i) => i.path === '/satisfaction')
  const splitIdx = satisfactionIdx !== -1 ? satisfactionIdx : 1
  const navBeforeClient = navItems.slice(0, splitIdx).filter((i) => i.show)
  const navAfterClient = navItems.slice(splitIdx).filter((i) => i.show)

  // Harmonia da barra lateral por modo:
  // Escuro: barra grafite #17181C, texto âmbar #FCD34D, ativo #d97706
  // Claro: barra grafite #17181C, texto branco #FFFFFF, ativo #d97706
  const isLightMode = theme === 'light'
  const customSidebarBg = designSettings?.sidebar_bg_color || '#17181C'
  const customSidebarText =
    designSettings?.sidebar_text_color || (isLightMode ? '#FFFFFF' : '#FCD34D')
  const activeItemColor = '#D97706'

  // Logo do menu principal conforme o tema ativo (com fallback ao logo principal)
  const menuLogoUrl = getDisplayLogoUrl(designSettings, 'menu', isLightMode ? 'light' : 'dark')

  // Auxiliar para saber se uma barra está no modo recolhido (apenas no desktop)
  const isCollapsed = sidebarCollapsed && !isMobile

  const renderSubItem = (sub: any, currentFull?: string, inFlyout = false) => {
    const SubIcon = sub.icon
    const subActive = currentFull
      ? currentFull === sub.path ||
        (location.pathname === sub.path && !location.search && !sub.path.includes('?'))
      : location.pathname === sub.path
    if (sub.external) {
      return (
        <a
          key={sub.path}
          href={sub.path}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => setMobileOpen(false)}
          style={{ color: inFlyout ? undefined : customSidebarText }}
          className="relative flex items-center gap-2.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-all duration-150 hover:bg-sidebar-accent hover:text-sidebar-foreground"
        >
          <SubIcon
            style={{ color: inFlyout ? undefined : customSidebarText || undefined }}
            className="h-3.5 w-3.5 shrink-0 opacity-85 text-amber-500"
          />
          <span className="truncate">{sub.label}</span>
        </a>
      )
    }

    return (
      <Link
        key={sub.path}
        to={sub.path}
        onClick={() => setMobileOpen(false)}
        data-nav-active={subActive ? 'true' : undefined}
        style={
          subActive
            ? {
                color: activeItemColor,
                backgroundColor: 'rgba(217, 119, 6, 0.14)',
              }
            : {
                color: inFlyout ? undefined : customSidebarText,
              }
        }
        className={`relative flex items-center gap-2.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-all duration-150 ${
          subActive
            ? 'bg-primary/20 text-primary font-semibold shadow-xs ring-1 ring-primary/30'
            : 'hover:bg-sidebar-accent hover:text-sidebar-foreground'
        }`}
      >
        <SubIcon
          style={{
            color: subActive
              ? activeItemColor
              : inFlyout
                ? undefined
                : customSidebarText || undefined,
          }}
          className={`h-3.5 w-3.5 shrink-0 ${subActive ? 'text-primary' : 'opacity-85'}`}
        />
        <span className="truncate">{sub.label}</span>
      </Link>
    )
  }

  const renderNavItem = (item: any) => {
    const Icon = item.icon
    const active = location.pathname === item.path

    const itemContent = (
      <Link
        key={item.path}
        to={item.path}
        onClick={() => setMobileOpen(false)}
        data-nav-active={active ? 'true' : undefined}
        style={
          active
            ? {
                color: activeItemColor,
                borderColor: 'rgba(217, 119, 6, 0.35)',
                backgroundColor: 'rgba(217, 119, 6, 0.14)',
              }
            : {
                color: customSidebarText,
              }
        }
        className={`relative flex items-center ${
          isCollapsed ? 'justify-center mx-1.5 px-2 py-2.5' : 'gap-3 mx-2 px-3 py-2'
        } my-0.5 text-[13px] font-medium rounded-lg transition-all duration-200 ${
          active
            ? 'bg-gradient-to-r from-primary/20 via-primary/10 to-transparent text-primary font-semibold shadow-xs shadow-primary/10 ring-1 ring-primary/30'
            : 'hover:bg-sidebar-accent hover:text-sidebar-foreground'
        }`}
      >
        {active && (
          <span
            className="absolute left-0 top-1.5 bottom-1.5 w-1 rounded-r-full bg-primary shadow-[0_0_8px_hsl(var(--primary)/0.8)]"
            style={{
              backgroundColor: activeItemColor,
              boxShadow: `0 0 8px ${activeItemColor}`,
            }}
          />
        )}
        <Icon
          style={{ color: active ? activeItemColor : customSidebarText || undefined }}
          className={`h-4 w-4 shrink-0 transition-colors ${active ? 'text-primary' : 'opacity-85'}`}
        />
        {!isCollapsed && <span className="truncate">{item.label}</span>}
      </Link>
    )

    if (isCollapsed) {
      return (
        <Tooltip key={item.path} delayDuration={100}>
          <TooltipTrigger asChild>{itemContent}</TooltipTrigger>
          <TooltipContent side="right" className="font-medium text-xs">
            {item.label}
          </TooltipContent>
        </Tooltip>
      )
    }

    return itemContent
  }

  // Renderizador unificado de grupos com submenu (suporta modo normal e modo recolhido via Popover Flyout)
  const renderNavGroup = ({
    key,
    label,
    icon: GroupIcon,
    items,
    isOpen,
    onToggle,
  }: {
    key: string
    label: string
    icon: React.ElementType
    items: {
      label: string
      path: string
      icon: React.ElementType
      show: boolean
      external?: boolean
    }[]
    isOpen: boolean
    onToggle: () => void
  }) => {
    const visibleItems = items.filter((i) => i.show)
    if (visibleItems.length === 0) return null

    const hasActiveChild = visibleItems.some((i) => {
      if (i.path.includes('?')) {
        return `${location.pathname}${location.search}` === i.path
      }
      return location.pathname === i.path
    })

    // Modo recolhido: exibe botão de ícone centralizado com Popover lateral contendo a lista do submenu
    if (isCollapsed) {
      return (
        <div key={key} className="my-1 flex justify-center">
          <Popover>
            <PopoverTrigger asChild>
              <button
                type="button"
                data-nav-active={hasActiveChild ? 'true' : undefined}
                style={
                  hasActiveChild
                    ? {
                        color: activeItemColor,
                        backgroundColor: 'rgba(217, 119, 6, 0.18)',
                        boxShadow: `0 0 0 1px rgba(217, 119, 6, 0.35)`,
                      }
                    : {
                        color: customSidebarText,
                      }
                }
                className={`relative flex items-center justify-center h-10 w-10 rounded-lg transition-all duration-200 ${
                  hasActiveChild
                    ? 'text-primary bg-primary/10 font-semibold'
                    : 'text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-foreground'
                }`}
                title={label}
                aria-label={label}
              >
                {hasActiveChild && (
                  <span
                    className="absolute left-0 top-1.5 bottom-1.5 w-1 rounded-r-full bg-primary"
                    style={{
                      backgroundColor: activeItemColor,
                      boxShadow: `0 0 8px ${activeItemColor}`,
                    }}
                  />
                )}
                <GroupIcon
                  className="h-4 w-4 shrink-0"
                  style={{
                    color: hasActiveChild ? activeItemColor : customSidebarText || undefined,
                  }}
                />
              </button>
            </PopoverTrigger>
            <PopoverContent
              side="right"
              align="start"
              sideOffset={8}
              className="w-56 p-2 bg-sidebar border border-sidebar-border shadow-xl rounded-lg backdrop-blur"
              style={{
                backgroundColor: customSidebarBg || '#17181C',
                color: customSidebarText || '#FFFFFF',
              }}
            >
              <div className="px-2.5 py-1.5 text-xs font-semibold uppercase tracking-wider opacity-75 border-b border-sidebar-border/70 mb-1">
                {label}
              </div>
              <div className="space-y-0.5 max-h-72 overflow-y-auto sidebar-scroll">
                {visibleItems.map((sub) => {
                  const currentFull = `${location.pathname}${location.search}`
                  return renderSubItem(sub, currentFull, true)
                })}
              </div>
            </PopoverContent>
          </Popover>
        </div>
      )
    }

    // Modo expandido (padrão)
    return (
      <div key={key} className="my-0.5">
        <div className="flex items-center px-2">
          <button
            onClick={onToggle}
            data-nav-active={hasActiveChild ? 'true' : undefined}
            style={
              hasActiveChild
                ? {
                    color: activeItemColor,
                    backgroundColor: 'rgba(217, 119, 6, 0.14)',
                  }
                : {
                    color: customSidebarText,
                  }
            }
            className={`flex flex-1 items-center gap-3 px-3 py-2 text-[13px] font-medium rounded-lg transition-all duration-200 ${
              hasActiveChild
                ? 'text-primary bg-primary/10 font-semibold'
                : 'text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-foreground'
            }`}
          >
            <GroupIcon
              className="h-4 w-4 shrink-0 text-primary"
              style={{
                color: hasActiveChild ? activeItemColor : customSidebarText || undefined,
              }}
            />
            <span className="truncate">{label}</span>
            {isOpen ? (
              <ChevronDown
                className="ml-auto h-3.5 w-3.5 opacity-75"
                style={{
                  color: hasActiveChild ? activeItemColor : customSidebarText || undefined,
                }}
              />
            ) : (
              <ChevronRight
                className="ml-auto h-3.5 w-3.5 opacity-75"
                style={{
                  color: hasActiveChild ? activeItemColor : customSidebarText || undefined,
                }}
              />
            )}
          </button>
        </div>
        {isOpen && (
          <div className="ml-4 pl-2 my-1 border-l border-sidebar-border/70 space-y-0.5">
            {visibleItems.map((sub) => {
              const currentFull = `${location.pathname}${location.search}`
              return renderSubItem(sub, currentFull)
            })}
          </div>
        )}
      </div>
    )
  }

  const navContent = (
    <div
      className="flex h-full flex-col border-r border-sidebar-border relative backdrop-blur transition-colors duration-200"
      style={{
        backgroundColor: customSidebarBg || undefined,
        color: customSidebarText || undefined,
      }}
    >
      <div
        className={`flex h-16 items-center ${
          isCollapsed ? 'justify-center px-2' : 'justify-between px-3.5'
        } border-b border-sidebar-border/80`}
        style={{
          backgroundColor: customSidebarBg ? `${customSidebarBg}ee` : undefined,
        }}
      >
        <Link
          to="/"
          className={`flex items-center ${isCollapsed ? 'justify-center' : 'gap-2.5'} group overflow-hidden`}
          title="Lógos AITSM"
        >
          {isCollapsed ? (
            <div className="flex items-center justify-center py-1">
              <LogosMonogram className="h-7 w-7 shrink-0 transition-transform group-hover:scale-110" />
            </div>
          ) : menuLogoUrl ? (
            <div className="relative flex items-center max-h-11">
              <img
                src={menuLogoUrl}
                alt="Logotipo"
                className="h-9 w-auto max-w-[170px] object-contain drop-shadow-[0_0_8px_hsl(var(--primary)/0.25)] transition-transform duration-300 group-hover:scale-105"
              />
            </div>
          ) : (
            <div className="flex items-center gap-2 py-1">
              <LogosMonogram className="h-7 w-7 shrink-0" />
              <span
                className="text-base font-bold tracking-tight truncate transition-colors group-hover:opacity-90"
                style={{ color: customSidebarText }}
              >
                Lógos AITSM
              </span>
            </div>
          )}
        </Link>

        {/* Botão de colapso no topo da barra (somente desktop, quando expandida) */}
        {!isMobile && !isCollapsed && (
          <Tooltip delayDuration={150}>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={toggleSidebarCollapse}
                className="p-1.5 rounded-md text-muted-foreground hover:text-foreground hover:bg-sidebar-accent transition-colors"
                aria-label="Recolher barra lateral"
              >
                <PanelLeftClose
                  className="h-4 w-4"
                  style={{ color: customSidebarText || undefined }}
                />
              </button>
            </TooltipTrigger>
            <TooltipContent side="right">
              <p className="text-xs">Recolher barra lateral</p>
            </TooltipContent>
          </Tooltip>
        )}
      </div>

      <nav
        className={`sidebar-scroll flex-1 overflow-y-auto ${isCollapsed ? 'px-1 py-3' : 'py-2'} scroll-smooth`}
      >
        {navBeforeClient.map(renderNavItem)}

        {dashboardGroupVisible &&
          renderNavGroup({
            key: 'dashboard-group',
            label: 'Dashboard',
            icon: LayoutDashboard,
            items: dashboardSubmenuItems,
            isOpen: dashboardMenuOpen,
            onToggle: () => setDashboardMenuOpen(!dashboardMenuOpen),
          })}

        {chamadosGroupVisible &&
          renderNavGroup({
            key: 'chamados-group',
            label: 'Tickets',
            icon: Ticket,
            items: chamadosSubmenuItems,
            isOpen: chamadosMenuOpen,
            onToggle: () => setChamadosMenuOpen(!chamadosMenuOpen),
          })}

        {clientGroupVisible &&
          renderNavGroup({
            key: 'cliente-group',
            label: 'Cliente',
            icon: Building2,
            items: clientSubmenuItems,
            isOpen: clientMenuOpen,
            onToggle: () => setClientMenuOpen(!clientMenuOpen),
          })}

        {cmdbGroupVisible &&
          renderNavGroup({
            key: 'cmdb-group',
            label: 'CMDB',
            icon: Server,
            items: cmdbSubmenuItems,
            isOpen:
              cmdbMenuOpen ||
              location.pathname === '/inventario' ||
              location.pathname === '/laudos',
            onToggle: () => setCmdbMenuOpen(!cmdbMenuOpen),
          })}

        {changesGroupVisible &&
          renderNavGroup({
            key: 'changes-group',
            label: 'Gestão de Mudanças',
            icon: GitBranch,
            items: changesSubmenuItems,
            isOpen: changesMenuOpen,
            onToggle: () => setChangesMenuOpen(!changesMenuOpen),
          })}

        {problemsGroupVisible &&
          renderNavGroup({
            key: 'problems-group',
            label: 'Gestão de Problemas',
            icon: Bug,
            items: problemsSubmenuItems,
            isOpen: problemsMenuOpen,
            onToggle: () => setProblemsMenuOpen(!problemsMenuOpen),
          })}

        {projectsGroupVisible &&
          renderNavGroup({
            key: 'projects-group',
            label: 'Gestão de Projetos',
            icon: FolderKanban,
            items: projectsSubmenuItems,
            isOpen: projectsMenuOpen,
            onToggle: () => setProjectsMenuOpen(!projectsMenuOpen),
          })}

        {knowledgeGroupVisible &&
          renderNavGroup({
            key: 'knowledge-group',
            label: 'Base de Conhecimento',
            icon: BookOpen,
            items: knowledgeSubmenuItems,
            isOpen: knowledgeMenuOpen,
            onToggle: () => setKnowledgeMenuOpen(!knowledgeMenuOpen),
          })}

        {visitsN2GroupVisible &&
          renderNavGroup({
            key: 'visits-n2-group',
            label: 'Gestão de Visitas',
            icon: MapPin,
            items: visitsN2SubmenuItems,
            isOpen: visitsN2MenuOpen,
            onToggle: () => setVisitsN2MenuOpen(!visitsN2MenuOpen),
          })}

        {relatoriosGroupVisible &&
          renderNavGroup({
            key: 'relatorios-group',
            label: 'Relatórios',
            icon: FileBarChart,
            items: relatoriosSubmenuItems,
            isOpen: relatoriosMenuOpen,
            onToggle: () => setRelatoriosMenuOpen(!relatoriosMenuOpen),
          })}

        {navAfterClient.map(renderNavItem)}

        {adminGroupVisible &&
          renderNavGroup({
            key: 'administracao-group',
            label: 'Administração',
            icon: Shield,
            items: adminSubmenuItems,
            isOpen: adminMenuOpen,
            onToggle: () => setAdminMenuOpen(!adminMenuOpen),
          })}

        {configuracoesGroupVisible &&
          renderNavGroup({
            key: 'configuracoes-group',
            label: 'Configurações',
            icon: Settings,
            items: configuracoesSubmenuItems,
            isOpen: configuracoesMenuOpen,
            onToggle: () => setConfiguracoesMenuOpen(!configuracoesMenuOpen),
          })}

        {suggestionsGroupVisible &&
          renderNavGroup({
            key: 'suggestions-group',
            label: 'Sugestões',
            icon: Lightbulb,
            items: suggestionsSubmenuItems,
            isOpen: suggestionsMenuOpen,
            onToggle: () => setSuggestionsMenuOpen(!suggestionsMenuOpen),
          })}

        {helpGroupVisible &&
          renderNavGroup({
            key: 'help-group',
            label: 'Ajuda',
            icon: HelpCircle,
            items: helpSubmenuItems,
            isOpen: helpMenuOpen,
            onToggle: () => setHelpMenuOpen(!helpMenuOpen),
          })}

        {integracoesGroupVisible &&
          renderNavGroup({
            key: 'integracoes-group',
            label: 'Integrações',
            icon: Plug,
            items: integracoesSubmenuItems,
            isOpen: integracoesMenuOpen,
            onToggle: () => setIntegracoesMenuOpen(!integracoesMenuOpen),
          })}
      </nav>

      {/* Rodapé da sidebar */}
      <div
        className={`border-t border-sidebar-border/80 flex items-center ${
          isCollapsed ? 'flex-col justify-center px-1 py-2.5 gap-2' : 'justify-between px-4 py-3'
        }`}
        style={{
          backgroundColor: customSidebarBg ? `${customSidebarBg}cc` : undefined,
        }}
      >
        {isCollapsed ? (
          <>
            <Tooltip delayDuration={150}>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  onClick={toggleSidebarCollapse}
                  className="p-1.5 rounded-md hover:bg-sidebar-accent text-amber-500 transition-colors"
                  aria-label="Expandir barra lateral"
                >
                  <PanelLeftOpen className="h-4 w-4" />
                </button>
              </TooltipTrigger>
              <TooltipContent side="right">
                <p className="text-xs">Expandir barra de opções</p>
              </TooltipContent>
            </Tooltip>
            <span
              className="h-2 w-2 rounded-full animate-pulse"
              title="Online"
              style={{
                backgroundColor: '#10B981',
                boxShadow: '0 0 8px rgba(16, 185, 129, 0.8)',
              }}
            />
          </>
        ) : (
          <>
            <p
              className="text-[10px] font-mono font-medium opacity-80"
              style={{ color: customSidebarText }}
            >
              Lógos AITSM
            </p>
            <span
              className="inline-flex items-center gap-1.5 text-[10px] font-mono font-medium"
              style={{ color: customSidebarText }}
            >
              <span
                className="h-2 w-2 rounded-full animate-pulse"
                style={{
                  backgroundColor: '#10B981',
                  boxShadow: '0 0 8px rgba(16, 185, 129, 0.8)',
                }}
              />
              ONLINE
            </span>
          </>
        )}
      </div>
    </div>
  )

  return (
    <div className="flex min-h-screen bg-background text-foreground selection:bg-primary/30 selection:text-primary l-print-shell">
      {!isMobile && (
        <aside
          className={`sticky top-0 h-screen flex-shrink-0 border-r border-sidebar-border shadow-xl shadow-black/20 z-30 transition-all duration-300 ease-in-out ${
            sidebarCollapsed ? 'w-[68px]' : 'w-64'
          }`}
        >
          {navContent}
        </aside>
      )}

      <div className="flex flex-1 flex-col min-w-0">
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between border-b border-border/80 bg-card/80 backdrop-blur-md px-4 md:px-6 transition-colors duration-300 shadow-xs">
          <div className="flex items-center gap-3">
            <BackButton />
            <Breadcrumbs />
            {permissions.canView('global_search_view') && (
              <div className="flex items-center min-w-0">
                <button
                  type="button"
                  onClick={() => setGlobalSearchOpen(true)}
                  className="hidden md:flex items-center gap-2 rounded-md border border-border bg-muted/40 px-3 py-1.5 text-sm text-muted-foreground hover:bg-muted hover:text-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  aria-label="Abrir busca global (Ctrl+K)"
                >
                  <Search className="h-4 w-4" />
                  <span className="max-w-[220px] truncate">Buscar em todo o sistema…</span>
                  <kbd className="ml-2 hidden lg:inline-flex rounded border border-border bg-background px-1.5 py-0.5 text-[10px] font-mono text-muted-foreground">
                    Ctrl+K
                  </kbd>
                </button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="md:hidden text-muted-foreground hover:text-foreground"
                  onClick={() => setGlobalSearchOpen(true)}
                  aria-label="Abrir busca global"
                >
                  <Search className="h-5 w-5" />
                </Button>
              </div>
            )}
            {isMobile ? (
              <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
                <SheetTrigger asChild>
                  <Button variant="ghost" size="icon" className="hover:bg-sidebar-accent">
                    <Menu className="h-5 w-5" />
                  </Button>
                </SheetTrigger>
                <SheetContent
                  side="left"
                  className="p-0 w-64 border-r border-sidebar-border bg-sidebar"
                >
                  {navContent}
                </SheetContent>
              </Sheet>
            ) : (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={toggleSidebarCollapse}
                    className="relative transition-colors duration-200 text-muted-foreground hover:text-foreground hover:bg-secondary"
                    aria-label={
                      sidebarCollapsed ? 'Expandir barra lateral' : 'Recolher barra lateral'
                    }
                  >
                    {sidebarCollapsed ? (
                      <PanelLeftOpen className="h-5 w-5 text-amber-500 hover:text-amber-400 transition-transform duration-200" />
                    ) : (
                      <PanelLeftClose className="h-5 w-5 hover:text-primary transition-transform duration-200" />
                    )}
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="bottom">
                  <p className="text-xs">
                    {sidebarCollapsed
                      ? 'Expandir barra de opções lateral'
                      : 'Recolher barra de opções lateral (ganhar mais espaço)'}
                  </p>
                </TooltipContent>
              </Tooltip>
            )}
            <div className="flex items-center gap-2.5">
              {(() => {
                const topbarLogoUrl = getDisplayLogoUrl(
                  designSettings,
                  'topbar',
                  theme === 'light' ? 'light' : 'dark',
                )
                return topbarLogoUrl ? (
                  <img
                    src={topbarLogoUrl}
                    alt="Logotipo"
                    className="h-7 w-auto max-w-[120px] object-contain hidden md:block mr-1 opacity-90 hover:opacity-100 transition-opacity"
                  />
                ) : null
              })()}
              <span className="hidden sm:inline-block h-2 w-2 rounded-full bg-primary shadow-[0_0_8px_hsl(var(--primary)/0.8)]" />
              <h1 className="text-base sm:text-lg font-semibold tracking-tight text-foreground">
                {[
                  ...navItems,
                  ...dashboardSubmenuItems,
                  ...clientSubmenuItems,
                  ...cmdbSubmenuItems,
                  ...chamadosSubmenuItems,
                  ...changesSubmenuItems,
                  ...problemsSubmenuItems,
                  ...knowledgeSubmenuItems,
                  ...visitsN2SubmenuItems,
                  ...relatoriosSubmenuItems,
                  ...adminSubmenuItems,
                  ...configuracoesSubmenuItems,
                ].find((i) => i.path === `${location.pathname}${location.search}`)?.label ||
                  [
                    ...navItems,
                    ...dashboardSubmenuItems,
                    ...clientSubmenuItems,
                    ...cmdbSubmenuItems,
                    ...chamadosSubmenuItems,
                    ...changesSubmenuItems,
                    ...problemsSubmenuItems,
                    ...knowledgeSubmenuItems,
                    ...visitsN2SubmenuItems,
                    ...relatoriosSubmenuItems,
                    ...adminSubmenuItems,
                    ...configuracoesSubmenuItems,
                  ].find((i) => i.path === location.pathname)?.label ||
                  'Painel'}{' '}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-3">
            {/* Ícone de chat interno com badge de não lidas (logo antes do alternador de modo) */}
            <ChatTopBarIcon />

            {/* Alternador de Modo Claro / Escuro */}
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={toggleTheme}
                  className="relative transition-colors duration-200 text-muted-foreground hover:text-foreground hover:bg-secondary"
                  aria-label={
                    theme === 'dark'
                      ? 'Alternar para Modo Claro (Marrom e Branco)'
                      : 'Alternar para Modo Escuro (Amber Alert)'
                  }
                >
                  {theme === 'dark' ? (
                    <Sun className="h-5 w-5 text-amber-400 hover:text-amber-300 transition-transform duration-300 hover:rotate-45" />
                  ) : (
                    <Moon className="h-5 w-5 text-amber-700 hover:text-amber-900 transition-transform duration-300 hover:-rotate-12" />
                  )}
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom">
                <p className="text-xs">
                  {theme === 'dark'
                    ? 'Ativar Modo Claro (Marrom & Branco)'
                    : 'Ativar Modo Escuro (Amber Alert)'}
                </p>
              </TooltipContent>
            </Tooltip>

            {/* Timer de atualização automática com opções e botão manual ao lado do sino de notificações */}
            <RefreshIndicator />

            {/* Botão de silenciar voz e alertas de tela ao lado do sino de notificações */}
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  disabled={muteLoading}
                  onClick={async () => {
                    await toggleMute()
                    if (!isMuted) {
                      toast({
                        title: 'Notificações Silenciadas',
                        description: 'A voz e os popups de alerta foram desativados para você.',
                      })
                    } else {
                      toast({
                        title: 'Notificações Ativadas',
                        description: 'A voz e os popups de alerta foram reativados.',
                      })
                    }
                  }}
                  className={`relative transition-colors duration-200 ${
                    isMuted
                      ? 'text-red-500 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                  aria-label={isMuted ? 'Ativar notificações' : 'Silenciar notificações'}
                >
                  {isMuted ? (
                    <VolumeX className="h-5 w-5 text-red-500 animate-in fade-in zoom-in-75 duration-200" />
                  ) : (
                    <Volume2 className="h-5 w-5" />
                  )}
                  {isMuted && (
                    <span className="absolute -bottom-0.5 -right-0.5 flex h-2 w-2 rounded-full bg-red-500" />
                  )}
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom">
                <p className="text-xs">
                  {isMuted
                    ? 'Ativar notificações (Voz e popups silenciados)'
                    : 'Silenciar notificações (Desativa voz e popups)'}
                </p>
              </TooltipContent>
            </Tooltip>

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" className="relative">
                  <Bell className="h-5 w-5 text-muted-foreground" />
                  {unreadCount > 0 && (
                    <span className="absolute top-1.5 right-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-red-500 text-[10px] font-bold text-white">
                      {unreadCount}
                    </span>
                  )}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-80">
                <DropdownMenuLabel className="flex justify-between items-center">
                  <span>Notificações</span>
                  {unreadCount > 0 && (
                    <span className="text-xs text-primary font-normal">{unreadCount} novas</span>
                  )}
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onClick={() => navigate('/notifications')}
                  className="text-primary text-xs justify-center"
                >
                  Ver todas as notificações
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <div className="max-h-64 overflow-y-auto divide-y divide-border">
                  {notifications.length === 0 ? (
                    <p className="p-4 text-center text-xs text-muted-foreground">
                      Sem notificações
                    </p>
                  ) : (
                    notifications.map((n) => (
                      <div
                        key={n.id}
                        onClick={() => {
                          handleMarkRead(n.id)
                          if (n.title.startsWith('Nova sugestão: ')) navigate('/suggestions')
                        }}
                        title={
                          n.title.startsWith('Nova sugestão: ')
                            ? 'Abrir fila de gestão de sugestões'
                            : undefined
                        }
                        className={`p-3 text-xs cursor-pointer hover:bg-secondary transition-colors duration-150 ${
                          !n.read ? 'bg-primary/10 font-medium' : ''
                        }`}
                      >
                        <div className="flex justify-between items-center">
                          <p className="font-semibold text-foreground">{n.title}</p>
                          {!n.read && <CheckCheck className="h-3 w-3 text-primary" />}
                        </div>
                        <p className="text-muted-foreground mt-0.5">{n.message}</p>
                      </div>
                    ))
                  )}
                </div>
              </DropdownMenuContent>
            </DropdownMenu>

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" className="flex items-center gap-2 p-1.5">
                  <Avatar className="h-8 w-8">
                    <AvatarImage
                      src={user?.avatar ? getUserAvatarUrl(user) : undefined}
                      alt="Foto do perfil"
                    />
                    <AvatarFallback className="bg-primary text-primary-foreground font-bold text-xs">
                      {user?.name?.substring(0, 2).toUpperCase() || 'US'}
                    </AvatarFallback>
                  </Avatar>
                  <div className="hidden text-left md:block">
                    <p className="text-xs font-semibold text-foreground">
                      {user?.name || 'Usuário'}
                    </p>
                    <p className="text-[10px] text-muted-foreground capitalize">
                      {user?.role || 'Solicitante'}
                    </p>
                  </div>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuLabel>Minha Conta</DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => navigate('/settings')}>
                  <User className="mr-2 h-4 w-4" />
                  Perfil
                </DropdownMenuItem>
                <DropdownMenuItem onClick={signOut} className="text-red-600">
                  <LogOut className="mr-2 h-4 w-4" />
                  Sair
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>

        <main className="flex-1 overflow-y-auto p-4 md:p-6">
          <Outlet />
        </main>

        {/* Rodapé institucional — presente em todas as telas autenticadas */}
        <AppFooter />
      </div>

      <AiAssistantDrawer />
      <NewTicketToast />
      <GlobalSearch open={globalSearchOpen} onOpenChange={setGlobalSearchOpen} />
    </div>
  )
}
