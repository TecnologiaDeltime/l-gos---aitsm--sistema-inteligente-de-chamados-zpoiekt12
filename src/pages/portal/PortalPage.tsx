import React, { useState, useEffect } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import {
  LifeBuoy,
  Plus,
  Clock,
  CheckCircle2,
  CalendarDays,
  Server,
  FileText,
  LogOut,
  Building2,
  ShieldCheck,
  Search,
  Filter,
  RefreshCw,
  Sun,
  Moon,
  AlertCircle,
  Eye,
  ChevronRight,
  TrendingUp,
  MapPin,
  CheckCircle,
  XCircle,
  Wrench,
  ArrowLeft,
  Building,
  AlertTriangle,
  BarChart3,
  Star,
} from 'lucide-react'
import pb from '@/lib/pocketbase/client'
import { useAuth } from '@/hooks/use-auth'
import { usePermissions } from '@/hooks/use-permissions'
import { useTheme } from '@/hooks/use-theme'
import { useToast } from '@/hooks/use-toast'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { getClientPortalData, getClientHoursBalance, PortalData } from '@/services/client-portal'
import { CompanyRecord, getCompanies } from '@/services/companies'
import { TicketRecord } from '@/services/tickets'
import { formatDateTime } from '@/lib/date-format'

// Sub-componentes
import TicketPublicDetailDialog from '@/components/portal/TicketPublicDetailDialog'
import PortalNewTicketDialog from '@/components/portal/PortalNewTicketDialog'
import PortalDashboardTab from '@/components/portal/PortalDashboardTab'
import PortalReportsTab from '@/components/portal/PortalReportsTab'
import PortalApprovalsTab from '@/components/portal/PortalApprovalsTab'
import PortalAssetsTab from '@/components/portal/PortalAssetsTab'
import PortalVisitsTab from '@/components/portal/PortalVisitsTab'
import PortalHoursTab from '@/components/portal/PortalHoursTab'
import PendingReportEvaluationNotification from '@/components/portal/PendingReportEvaluationNotification'
import { ChatWidget } from '@/components/chat/ChatWidget'
import { LogosMonogram } from '@/components/brand/LogosLogo'
import { AppFooter } from '@/components/AppFooter'
import {
  getClientPortalDashboardMetrics,
  PortalDashboardMetrics,
} from '@/services/client-portal-dashboard'
import {
  getReleasedMonthlyReportsForCompany,
  ClientMonthlyReportRecord,
} from '@/services/client-monthly-reports'

export default function PortalPage() {
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const { user, logout } = useAuth()
  const { theme, toggleTheme, designSettings } = useTheme()
  const { toast } = useToast()
  const perms = usePermissions()
  const canViewApprovalsTab = perms.canAccessItem('tickets', 'tickets_approval_portal_history')

  // Verificação estrita de Administrador para o Modo Suporte
  const isAdmin = user?.role === 'admin'

  // Lista de empresas para seleção no modo suporte
  const [availableCompanies, setAvailableCompanies] = useState<CompanyRecord[]>([])

  // Empresa ativa no modo suporte (URL query param ou sessionStorage)
  const initialCompanyFromUrl = searchParams.get('company')
  const initialCompanyFromStorage = isAdmin
    ? sessionStorage.getItem('itsm_portal_support_company')
    : null
  const [supportCompanyId, setSupportCompanyId] = useState<string>(
    isAdmin ? initialCompanyFromUrl || initialCompanyFromStorage || '' : '',
  )

  // Tabs: 'dashboard' é a primeira aba padrão do Portal do Cliente
  const [activeTab, setActiveTab] = useState<
    'dashboard' | 'tickets' | 'approvals' | 'assets' | 'visits' | 'hours' | 'reports'
  >('dashboard')

  // Dados do portal
  const [data, setData] = useState<PortalData | null>(null)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)

  // Métricas do Dashboard e Relatórios Mensais Liberados
  const [dashboardMetrics, setDashboardMetrics] = useState<PortalDashboardMetrics | null>(null)
  const [dashboardLoading, setDashboardLoading] = useState(false)
  const [releasedReports, setReleasedReports] = useState<ClientMonthlyReportRecord[]>([])
  const [reportsLoading, setReportsLoading] = useState(false)

  // Período de horas e Dashboard
  const now = new Date()
  const [selectedMonth, setSelectedMonth] = useState(now.getMonth() + 1)
  const [selectedYear, setSelectedYear] = useState(now.getFullYear())
  const [dashboardMonth, setDashboardMonth] = useState(now.getMonth() + 1)
  const [dashboardYear, setDashboardYear] = useState(now.getFullYear())
  const [hoursData, setHoursData] = useState({
    contractedHours: 0,
    consumedHours: 0,
    balanceHours: 0,
    percentUsed: 0,
    periodName: `${String(now.getMonth() + 1).padStart(2, '0')}/${now.getFullYear()}`,
    hasContract: false,
  })
  const [hoursLoading, setHoursLoading] = useState(false)

  // Modais
  const [selectedTicket, setSelectedTicket] = useState<TicketRecord | null>(null)
  const [newTicketOpen, setNewTicketOpen] = useState(false)
  const [ticketInitialAssetId, setTicketInitialAssetId] = useState<string>('')

  // Filtros de chamados
  const [ticketSearch, setTicketSearch] = useState('')
  const [ticketStatusFilter, setTicketStatusFilter] = useState('todos')

  // Identificação do usuário
  const isFocalPoint =
    user?.role === 'cliente_gestor' || user?.role === 'admin' || user?.role === 'gestor'

  // Efetiva empresa vinculada (no modo suporte usa a selecionada; caso contrário, a empresa do usuário)
  const effectiveCompanyId =
    isAdmin && supportCompanyId
      ? supportCompanyId
      : user?.company || (data?.company?.id as string) || ''

  const companyName = data?.company?.trade_name || data?.company?.legal_name || 'Sua Empresa'

  // Carrega lista de empresas caso seja Administrador
  useEffect(() => {
    if (isAdmin) {
      getCompanies('status = "Ativo" || status = null')
        .then((comps) => {
          setAvailableCompanies(comps)
          // Se ainda não tinha empresa selecionada e tem lista, seleciona a primeira
          if (!supportCompanyId && comps.length > 0) {
            const firstId = comps[0].id
            setSupportCompanyId(firstId)
            sessionStorage.setItem('itsm_portal_support_company', firstId)
          }
        })
        .catch((err) => {
          console.warn('Erro ao carregar lista de empresas para suporte:', err)
        })
    }
  }, [isAdmin])

  // Atualiza query param na URL quando admin altera a empresa
  const handleSelectSupportCompany = (companyId: string) => {
    setSupportCompanyId(companyId)
    sessionStorage.setItem('itsm_portal_support_company', companyId)
    setSearchParams({ company: companyId })
  }

  // Carregar dados
  const loadPortalData = async (isSilent = false) => {
    if (!isSilent) setLoading(true)
    else setRefreshing(true)

    try {
      const targetCompany = isAdmin && supportCompanyId ? supportCompanyId : undefined
      const portalResult = await getClientPortalData(user, targetCompany)
      setData(portalResult)

      // Atualiza o supportCompanyId se o serviço escolheu uma empresa e ainda não tínhamos uma definida
      if (isAdmin && !supportCompanyId && portalResult.company?.id) {
        setSupportCompanyId(portalResult.company.id)
        sessionStorage.setItem('itsm_portal_support_company', portalResult.company.id)
      }

      // Se temos empresa, busca dados de horas, métricas do dashboard e relatórios liberados
      if (portalResult.company?.id) {
        const companyId = portalResult.company.id
        setHoursLoading(true)
        setDashboardLoading(true)
        setReportsLoading(true)

        // Busca saldo de horas
        getClientHoursBalance(companyId, selectedMonth, selectedYear)
          .then((balance) => setHoursData(balance))
          .catch((e) => console.warn('Erro ao carregar saldo de horas:', e))
          .finally(() => setHoursLoading(false))

        // Busca métricas do Dashboard
        getClientPortalDashboardMetrics(companyId, dashboardMonth, dashboardYear)
          .then((metrics) => setDashboardMetrics(metrics))
          .catch((e) => console.warn('Erro ao carregar métricas do dashboard:', e))
          .finally(() => setDashboardLoading(false))

        // Busca relatórios mensais liberados
        getReleasedMonthlyReportsForCompany(companyId)
          .then((reps) => setReleasedReports(reps))
          .catch((e) => console.warn('Erro ao carregar relatórios mensais:', e))
          .finally(() => setReportsLoading(false))
      }
    } catch (err: any) {
      console.error('Erro ao carregar dados do portal:', err)
      toast({
        title: 'Erro ao carregar dados',
        description:
          err?.message || 'Não foi possível carregar as informações do portal do cliente.',
        variant: 'destructive',
      })
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }

  // Recarregar horas quando o período muda
  const handleChangePeriod = async (month: number, year: number) => {
    setSelectedMonth(month)
    setSelectedYear(year)
    if (!data?.company?.id) return

    try {
      setHoursLoading(true)
      const balance = await getClientHoursBalance(data.company.id, month, year)
      setHoursData(balance)
    } catch (err) {
      console.error('Erro ao atualizar período de horas:', err)
    } finally {
      setHoursLoading(false)
    }
  }

  // Recarregar métricas do dashboard quando o mês/ano muda
  const handleChangeDashboardPeriod = async (month: number, year: number) => {
    setDashboardMonth(month)
    setDashboardYear(year)
    if (!data?.company?.id) return

    try {
      setDashboardLoading(true)
      const metrics = await getClientPortalDashboardMetrics(data.company.id, month, year)
      setDashboardMetrics(metrics)
    } catch (err) {
      console.error('Erro ao atualizar período do dashboard:', err)
    } finally {
      setDashboardLoading(false)
    }
  }

  useEffect(() => {
    loadPortalData()
  }, [user, supportCompanyId])

  const handleReturnToInternalSystem = () => {
    navigate('/dashboard')
  }

  const handleLogout = () => {
    logout()
    navigate('/cliente')
  }

  // Filtragem dos chamados
  const tickets = data?.tickets || []
  const filteredTickets = tickets.filter((t) => {
    const matchesSearch =
      t.title.toLowerCase().includes(ticketSearch.toLowerCase()) ||
      t.number.toLowerCase().includes(ticketSearch.toLowerCase()) ||
      t.description?.toLowerCase().includes(ticketSearch.toLowerCase())

    const matchesStatus =
      ticketStatusFilter === 'todos' ||
      (ticketStatusFilter === 'abertos' &&
        t.status !== 'Resolvido' &&
        t.status !== 'Fechado' &&
        t.status !== 'Cancelado') ||
      (ticketStatusFilter === 'concluidos' &&
        (t.status === 'Resolvido' || t.status === 'Fechado')) ||
      t.status === ticketStatusFilter

    return matchesSearch && matchesStatus
  })

  // Contadores
  const pendingApprovalsCount = (data?.approvals || []).filter(
    (a) => a.status === 'Pendente',
  ).length
  const scheduledVisitsCount = (data?.technicalVisits || []).filter(
    (v) => v.status === 'Agendada' || v.status === 'Em Andamento',
  ).length
  const activeTicketsCount = tickets.filter(
    (t) => t.status !== 'Resolvido' && t.status !== 'Fechado' && t.status !== 'Cancelado',
  ).length

  // Relatórios liberados que ainda NÃO foram avaliados pelo cliente
  const unreviewedReports = releasedReports.filter(
    (r) => !r.satisfaction_score || r.satisfaction_score < 1,
  )

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col">
      {/* =========================================================================
          BARRA DE MODO SUPORTE / IMPERSONAÇÃO — EXCLUSIVO ADMINISTRADOR
          ========================================================================= */}
      {isAdmin && (
        <div className="w-full bg-gradient-to-r from-amber-600 via-amber-500 to-amber-600 text-slate-950 px-4 py-2 text-xs font-medium shadow-sm border-b border-amber-700/40 sticky top-0 z-50">
          <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-2.5">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-slate-950 text-amber-300 font-mono font-bold text-[11px] tracking-wider uppercase shadow-xs">
                <Wrench className="h-3.5 w-3.5 text-amber-400" />
                Modo Suporte • Administrador
              </span>
              <span className="text-slate-950 font-semibold hidden md:inline">
                Visualizando o portal exatamente com a visão do cliente para aferir erros e
                manutenção.
              </span>
            </div>

            <div className="flex items-center gap-2 w-full sm:w-auto justify-end flex-wrap">
              {/* Seletor de Empresa para Alternar Rapidamente */}
              <div className="flex items-center gap-1.5 bg-slate-950/10 px-2 py-1 rounded-md border border-slate-950/20">
                <Building className="h-3.5 w-3.5 text-slate-950" />
                <span className="text-[11px] font-bold text-slate-950 hidden sm:inline">
                  Empresa:
                </span>
                <Select
                  value={supportCompanyId || effectiveCompanyId}
                  onValueChange={handleSelectSupportCompany}
                >
                  <SelectTrigger className="h-7 text-[11px] bg-slate-950 text-amber-200 border-none font-semibold min-w-[180px] max-w-[240px]">
                    <SelectValue placeholder="Selecione a empresa..." />
                  </SelectTrigger>
                  <SelectContent className="max-h-60">
                    {availableCompanies.map((c) => (
                      <SelectItem key={c.id} value={c.id} className="text-xs">
                        {c.trade_name || c.legal_name || c.code}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {/* Botão de Saída Rápida de Volta ao Sistema Interno */}
              <Button
                size="sm"
                onClick={handleReturnToInternalSystem}
                className="h-7 text-xs bg-slate-950 hover:bg-slate-900 text-amber-300 font-bold border border-amber-400/40 gap-1.5 shadow-xs"
                title="Voltar ao Dashboard / Atendimento do sistema ITSM"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Voltar ao Sistema Interno
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          CABEÇALHO OFICIAL: Grafite #17181C com letras âmbar/brancas e Lógos AITSM
          ========================================================================= */}
      <header
        className={`w-full border-b border-amber-500/25 bg-[#17181C] text-amber-100 shadow-md backdrop-blur-sm ${!isAdmin ? 'sticky top-0 z-40' : ''}`}
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          {/* Logo e Nome da Empresa */}
          <div className="flex items-center gap-3 min-w-0">
            {designSettings?.logo_url ? (
              <img
                src={designSettings.logo_url}
                alt="Logo"
                className="h-9 max-w-[140px] object-contain drop-shadow"
              />
            ) : (
              <div className="flex items-center gap-2.5 p-1 px-2 rounded-xl bg-white/5 border border-amber-500/30">
                <div className="p-1 bg-white rounded-lg flex items-center justify-center shadow-xs">
                  <LogosMonogram className="h-5 w-5" />
                </div>
                <div className="leading-tight hidden sm:block">
                  <span className="text-[13px] font-black tracking-tight text-white">LÓGOS</span>
                  <span className="text-[11px] font-extrabold text-[#FCD34D] ml-1 tracking-wider">
                    AITSM
                  </span>
                </div>
              </div>
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-mono text-xs sm:text-sm font-bold tracking-wider text-[#FCD34D] uppercase">
                  Portal do Cliente
                </span>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded-full border border-amber-500/40 bg-amber-500/15 text-amber-200 truncate max-w-[180px] sm:max-w-xs font-semibold">
                  {companyName}
                </span>
              </div>
              <p className="text-[11px] text-zinc-400 hidden sm:block truncate">
                Central de Chamados, Aprovações, Ativos, Visitas Técnicas e Franquia
              </p>
            </div>
          </div>

          {/* Ações do Topo */}
          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            {/* Botão Novo Chamado Destaque */}
            <Button
              size="sm"
              onClick={() => setNewTicketOpen(true)}
              className="bg-[#D97706] hover:bg-amber-600 text-white font-bold text-xs shadow-md shadow-amber-900/30 gap-1.5 h-8 sm:h-9 px-3 sm:px-4"
            >
              <Plus className="h-4 w-4" />
              <span className="hidden sm:inline">Abrir Chamado</span>
              <span className="sm:hidden">Novo</span>
            </Button>

            {/* Alternador de tema oficial */}
            <Button
              variant="outline"
              size="icon"
              onClick={toggleTheme}
              className="border-zinc-700/80 bg-zinc-800/80 text-amber-300 hover:bg-zinc-700 hover:text-amber-200 h-8 w-8 sm:h-9 sm:w-9"
              title={
                theme === 'dark'
                  ? 'Mudar para Modo Claro (Marrom & Branco)'
                  : 'Mudar para Modo Escuro (Amber Alert)'
              }
            >
              {theme === 'dark' ? (
                <Sun className="h-4 w-4 text-amber-400" />
              ) : (
                <Moon className="h-4 w-4 text-amber-300" />
              )}
            </Button>

            {/* Recarregar dados */}
            <Button
              variant="outline"
              size="icon"
              onClick={() => loadPortalData(true)}
              disabled={refreshing}
              className="border-zinc-700/80 bg-zinc-800/80 text-zinc-300 hover:bg-zinc-700 hover:text-white h-8 w-8 sm:h-9 sm:w-9"
              title="Atualizar Informações"
            >
              <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin text-amber-400' : ''}`} />
            </Button>

            {/* Usuário / Logout */}
            <div className="flex items-center gap-2 pl-2 sm:pl-3 border-l border-zinc-700/80">
              <div className="text-right hidden md:block">
                <span className="text-xs font-semibold text-zinc-100 block leading-tight max-w-[140px] truncate">
                  {user?.name || 'Cliente'}
                </span>
                <span className="text-[10px] text-[#FCD34D] font-medium">
                  {isFocalPoint ? 'Ponto Focal Autorizado' : 'Solicitante'}
                </span>
              </div>
              <Button
                variant="ghost"
                size="icon"
                onClick={handleLogout}
                className="text-zinc-400 hover:text-rose-400 hover:bg-zinc-800/80 h-8 w-8 sm:h-9 sm:w-9"
                title="Sair do Portal"
              >
                <LogOut className="h-4 w-4" />
              </Button>
            </div>
          </div>
        </div>
      </header>

      {/* =========================================================================
          CORPO PRINCIPAL: Abas dos 6 Módulos do Usuário
          ========================================================================= */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        {/* Aviso no topo se houver relatórios pendentes de avaliação */}
        {unreviewedReports.length > 0 && (
          <div className="p-3.5 rounded-xl border border-amber-500/40 bg-amber-500/10 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs animate-in fade-in">
            <div className="flex items-center gap-2.5">
              <div className="p-1.5 rounded-lg bg-amber-500/20 text-amber-500">
                <Star className="h-4 w-4 fill-amber-500 text-amber-500" />
              </div>
              <div>
                <p className="font-bold text-foreground">
                  Você possui {unreviewedReports.length} relatório(s) mensal(is) liberado(s)
                  pendente(s) de avaliação.
                </p>
                <p className="text-muted-foreground text-[11px]">
                  Acesse o relatório mensal e avalie o atendimento para nos ajudar a aprimorar os
                  serviços prestados.
                </p>
              </div>
            </div>

            <Button
              size="sm"
              onClick={() => setActiveTab('reports')}
              className="bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold gap-1.5 h-8 shrink-0"
            >
              <FileText className="h-3.5 w-3.5" />
              Avaliar Relatórios ({unreviewedReports.length})
            </Button>
          </div>
        )}

        {/* Banner de Boas-vindas com Resumo Rápido e Identidade Lógos AITSM */}
        <div className="relative overflow-hidden rounded-2xl border border-amber-500/25 bg-gradient-to-br from-card via-card to-amber-500/5 p-4 sm:p-5 shadow-xs space-y-4">
          <div className="absolute top-0 right-0 w-64 h-64 bg-radial from-amber-500/10 to-transparent pointer-events-none rounded-full blur-2xl -mr-20 -mt-20" />
          <div className="relative flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
                <span className="text-[11px] font-mono uppercase tracking-wider text-amber-600 dark:text-amber-400 font-bold">
                  Painel de Autoatendimento
                </span>
              </div>
              <h2 className="text-xl sm:text-2xl font-black text-foreground tracking-tight">
                Olá, {user?.name || 'Cliente'}!
              </h2>
              <p className="text-xs text-muted-foreground max-w-2xl leading-relaxed">
                Bem-vindo à central de atendimento da <strong>{companyName}</strong>. Acompanhe
                chamados em tempo real, gerencie aprovações de solicitações, consulte o inventário e
                audite a franquia de horas.
              </p>
            </div>

            <div className="flex items-center gap-2 flex-wrap self-start sm:self-auto">
              <Badge
                variant="outline"
                className="border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300 py-1.5 px-3 text-xs font-bold gap-1.5 shadow-2xs"
              >
                <ShieldCheck className="h-3.5 w-3.5 text-amber-500" />
                {isFocalPoint ? 'Perfil: Ponto Focal Autorizado' : 'Perfil: Solicitante'}
              </Badge>
              <Button
                size="sm"
                onClick={() => setNewTicketOpen(true)}
                className="bg-[#D97706] hover:bg-amber-600 text-white font-bold text-xs gap-1.5 shadow-sm shadow-amber-900/20 h-8"
              >
                <Plus className="h-3.5 w-3.5" />
                Abrir Chamado
              </Button>
            </div>
          </div>

          {/* Cards de atalho e contadores rápidos com cards modernos */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 sm:gap-3 pt-3 border-t border-border/60">
            <button
              onClick={() => setActiveTab('dashboard')}
              className={`p-3 sm:p-3.5 rounded-xl border text-left transition-all duration-200 group ${
                activeTab === 'dashboard'
                  ? 'border-amber-500 bg-amber-500/15 shadow-xs ring-1 ring-amber-500/40'
                  : 'bg-card/60 hover:bg-card border-border/70 hover:border-amber-500/40 shadow-2xs'
              }`}
            >
              <div className="flex items-center justify-between text-muted-foreground text-xs mb-1.5">
                <span className="font-semibold text-[11px] group-hover:text-foreground">
                  Dashboard
                </span>
                <BarChart3 className="h-4 w-4 text-amber-500 transition-transform group-hover:scale-110" />
              </div>
              <div className="flex items-baseline gap-1.5">
                <span className="text-xl sm:text-2xl font-black text-foreground font-mono">
                  {dashboardMetrics?.resolutionRate || 0}%
                </span>
                <span className="text-[10px] text-muted-foreground font-medium">resolução</span>
              </div>
            </button>

            <button
              onClick={() => setActiveTab('tickets')}
              className={`p-3 sm:p-3.5 rounded-xl border text-left transition-all duration-200 group ${
                activeTab === 'tickets'
                  ? 'border-amber-500 bg-amber-500/15 shadow-xs ring-1 ring-amber-500/40'
                  : 'bg-card/60 hover:bg-card border-border/70 hover:border-amber-500/40 shadow-2xs'
              }`}
            >
              <div className="flex items-center justify-between text-muted-foreground text-xs mb-1.5">
                <span className="font-semibold text-[11px] group-hover:text-foreground">
                  Chamados Ativos
                </span>
                <LifeBuoy className="h-4 w-4 text-amber-500 transition-transform group-hover:scale-110" />
              </div>
              <div className="flex items-baseline gap-1.5">
                <span className="text-xl sm:text-2xl font-black text-foreground font-mono">
                  {activeTicketsCount}
                </span>
                <span className="text-[10px] text-muted-foreground font-medium">em aberto</span>
              </div>
            </button>

            <button
              onClick={() => setActiveTab('approvals')}
              className={`p-3 sm:p-3.5 rounded-xl border text-left transition-all duration-200 group ${
                activeTab === 'approvals'
                  ? 'border-amber-500 bg-amber-500/15 shadow-xs ring-1 ring-amber-500/40'
                  : 'bg-card/60 hover:bg-card border-border/70 hover:border-amber-500/40 shadow-2xs'
              }`}
            >
              <div className="flex items-center justify-between text-muted-foreground text-xs mb-1.5">
                <span className="font-semibold text-[11px] group-hover:text-foreground">
                  Aprovações
                </span>
                <ShieldCheck className="h-4 w-4 text-amber-500 transition-transform group-hover:scale-110" />
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xl sm:text-2xl font-black text-foreground font-mono">
                  {pendingApprovalsCount}
                </span>
                {pendingApprovalsCount > 0 ? (
                  <Badge className="bg-[#D97706] text-white text-[10px] px-1.5 py-0 font-bold">
                    Pendente
                  </Badge>
                ) : (
                  <span className="text-[10px] text-muted-foreground font-medium">em dia</span>
                )}
              </div>
            </button>

            <button
              onClick={() => setActiveTab('visits')}
              className={`p-3 sm:p-3.5 rounded-xl border text-left transition-all duration-200 group ${
                activeTab === 'visits'
                  ? 'border-amber-500 bg-amber-500/15 shadow-xs ring-1 ring-amber-500/40'
                  : 'bg-card/60 hover:bg-card border-border/70 hover:border-amber-500/40 shadow-2xs'
              }`}
            >
              <div className="flex items-center justify-between text-muted-foreground text-xs mb-1.5">
                <span className="font-semibold text-[11px] group-hover:text-foreground">
                  Visitas Presenciais
                </span>
                <CalendarDays className="h-4 w-4 text-emerald-500 transition-transform group-hover:scale-110" />
              </div>
              <div className="flex items-baseline gap-1.5">
                <span className="text-xl sm:text-2xl font-black text-foreground font-mono">
                  {scheduledVisitsCount}
                </span>
                <span className="text-[10px] text-muted-foreground font-medium">agendada(s)</span>
              </div>
            </button>

            <button
              onClick={() => setActiveTab('hours')}
              className={`p-3 sm:p-3.5 rounded-xl border text-left transition-all duration-200 group col-span-2 sm:col-span-1 ${
                activeTab === 'hours'
                  ? 'border-amber-500 bg-amber-500/15 shadow-xs ring-1 ring-amber-500/40'
                  : 'bg-card/60 hover:bg-card border-border/70 hover:border-amber-500/40 shadow-2xs'
              }`}
            >
              <div className="flex items-center justify-between text-muted-foreground text-xs mb-1.5">
                <span className="font-semibold text-[11px] group-hover:text-foreground">
                  Saldo Franquia
                </span>
                <Clock className="h-4 w-4 text-amber-500 transition-transform group-hover:scale-110" />
              </div>
              <div className="flex items-baseline gap-1.5">
                <span
                  className={`text-xl sm:text-2xl font-black font-mono ${hoursData.balanceHours < 0 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'}`}
                >
                  {hoursData.balanceHours}h
                </span>
                <span className="text-[10px] text-muted-foreground font-medium truncate">
                  ({hoursData.periodName})
                </span>
              </div>
            </button>
          </div>
        </div>

        {/* =========================================================================
            NAVEGAÇÃO POR ABAS (TABS)
            ========================================================================= */}
        <Tabs
          value={activeTab}
          onValueChange={(val: any) => setActiveTab(val)}
          className="space-y-4"
        >
          <div className="border-b border-border/70 overflow-x-auto no-scrollbar bg-card/40 rounded-xl p-1 shadow-2xs">
            <TabsList className="bg-transparent h-auto p-0 gap-1 sm:gap-2 flex justify-start min-w-max">
              <TabsTrigger
                value="dashboard"
                className="data-[state=active]:bg-amber-500/15 data-[state=active]:border data-[state=active]:border-amber-500/40 data-[state=active]:text-[#D97706] dark:data-[state=active]:text-[#FCD34D] data-[state=active]:shadow-2xs rounded-lg px-3.5 py-2 text-xs sm:text-sm font-semibold gap-2 transition-all"
              >
                <BarChart3 className="h-4 w-4" />
                Dashboard
              </TabsTrigger>

              <TabsTrigger
                value="tickets"
                className="data-[state=active]:bg-amber-500/15 data-[state=active]:border data-[state=active]:border-amber-500/40 data-[state=active]:text-[#D97706] dark:data-[state=active]:text-[#FCD34D] data-[state=active]:shadow-2xs rounded-lg px-3.5 py-2 text-xs sm:text-sm font-semibold gap-2 transition-all"
              >
                <LifeBuoy className="h-4 w-4" />
                Chamados ({tickets.length})
              </TabsTrigger>

              {canViewApprovalsTab && (
                <TabsTrigger
                  value="approvals"
                  className="data-[state=active]:bg-amber-500/15 data-[state=active]:border data-[state=active]:border-amber-500/40 data-[state=active]:text-[#D97706] dark:data-[state=active]:text-[#FCD34D] data-[state=active]:shadow-2xs rounded-lg px-3.5 py-2 text-xs sm:text-sm font-semibold gap-2 transition-all"
                >
                  <ShieldCheck className="h-4 w-4" />
                  Aprovações
                  {pendingApprovalsCount > 0 && (
                    <Badge className="bg-[#D97706] text-white text-[10px] px-1.5 py-0 font-bold ml-1">
                      {pendingApprovalsCount}
                    </Badge>
                  )}
                </TabsTrigger>
              )}

              <TabsTrigger
                value="assets"
                className="data-[state=active]:bg-amber-500/15 data-[state=active]:border data-[state=active]:border-amber-500/40 data-[state=active]:text-[#D97706] dark:data-[state=active]:text-[#FCD34D] data-[state=active]:shadow-2xs rounded-lg px-3.5 py-2 text-xs sm:text-sm font-semibold gap-2 transition-all"
              >
                <Server className="h-4 w-4" />
                Inventário ({data?.configurationItems?.length || 0})
              </TabsTrigger>

              <TabsTrigger
                value="visits"
                className="data-[state=active]:bg-amber-500/15 data-[state=active]:border data-[state=active]:border-amber-500/40 data-[state=active]:text-[#D97706] dark:data-[state=active]:text-[#FCD34D] data-[state=active]:shadow-2xs rounded-lg px-3.5 py-2 text-xs sm:text-sm font-semibold gap-2 transition-all"
              >
                <CalendarDays className="h-4 w-4" />
                Visitas ({data?.technicalVisits?.length || 0})
              </TabsTrigger>

              <TabsTrigger
                value="hours"
                className="data-[state=active]:bg-amber-500/15 data-[state=active]:border data-[state=active]:border-amber-500/40 data-[state=active]:text-[#D97706] dark:data-[state=active]:text-[#FCD34D] data-[state=active]:shadow-2xs rounded-lg px-3.5 py-2 text-xs sm:text-sm font-semibold gap-2 transition-all"
              >
                <Clock className="h-4 w-4" />
                Horas e Franquia
              </TabsTrigger>

              <TabsTrigger
                value="reports"
                className="data-[state=active]:bg-amber-500/15 data-[state=active]:border data-[state=active]:border-amber-500/40 data-[state=active]:text-[#D97706] dark:data-[state=active]:text-[#FCD34D] data-[state=active]:shadow-2xs rounded-lg px-3.5 py-2 text-xs sm:text-sm font-semibold gap-2 transition-all"
              >
                <FileText className="h-4 w-4" />
                Relatórios
                {releasedReports.length > 0 && (
                  <Badge className="bg-emerald-600 text-white text-[10px] px-1.5 py-0 font-bold ml-1">
                    {releasedReports.length}
                  </Badge>
                )}
              </TabsTrigger>
            </TabsList>
          </div>

          {/* =========================================================================
              ABA 0: DASHBOARD ANALÍTICO DO CLIENTE
              ========================================================================= */}
          <TabsContent value="dashboard" className="space-y-4 mt-0">
            <PortalDashboardTab
              metrics={dashboardMetrics}
              loading={dashboardLoading}
              companyName={companyName}
              selectedMonth={dashboardMonth}
              selectedYear={dashboardYear}
              onChangePeriod={handleChangeDashboardPeriod}
              onOpenTicketsTab={() => setActiveTab('tickets')}
              onOpenHoursTab={() => setActiveTab('hours')}
              onOpenReportsTab={() => setActiveTab('reports')}
            />
          </TabsContent>

          {/* =========================================================================
              ABA 1: MEUS CHAMADOS (Lista + Andamento + Logs Públicos)
              ========================================================================= */}
          <TabsContent value="tickets" className="space-y-4 mt-0">
            {/* Filtros e Ações de Chamados */}
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 bg-card border rounded-xl p-3 sm:p-4 shadow-2xs">
              <div className="flex items-center gap-2 flex-1">
                <div className="relative flex-1 max-w-md">
                  <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                  <Input
                    placeholder="Buscar por número, título ou assunto..."
                    value={ticketSearch}
                    onChange={(e) => setTicketSearch(e.target.value)}
                    className="pl-9 text-xs h-9"
                  />
                </div>

                <Select value={ticketStatusFilter} onValueChange={setTicketStatusFilter}>
                  <SelectTrigger className="w-[160px] text-xs h-9">
                    <SelectValue placeholder="Status" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="todos">Todos os Status</SelectItem>
                    <SelectItem value="abertos">Apenas Abertos</SelectItem>
                    <SelectItem value="concluidos">Concluídos</SelectItem>
                    <SelectItem value="Novo">Novo</SelectItem>
                    <SelectItem value="Em Andamento">Em Andamento</SelectItem>
                    <SelectItem value="Aguardando Solicitante">Aguardando Você</SelectItem>
                    <SelectItem value="Pendente">Pendente</SelectItem>
                    <SelectItem value="Resolvido">Resolvido</SelectItem>
                    <SelectItem value="Fechado">Fechado</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <Button
                size="sm"
                onClick={() => setNewTicketOpen(true)}
                className="bg-[#D97706] hover:bg-amber-600 text-white font-bold text-xs gap-1.5 h-9 shadow-sm"
              >
                <Plus className="h-4 w-4" />
                Abrir Novo Chamado
              </Button>
            </div>

            {/* Listagem de Chamados */}
            {loading ? (
              <div className="py-16 text-center text-xs text-muted-foreground bg-card border rounded-2xl flex flex-col items-center justify-center gap-2">
                <RefreshCw className="h-6 w-6 animate-spin text-amber-500" />
                <p className="font-medium">Carregando chamados da organização...</p>
              </div>
            ) : filteredTickets.length === 0 ? (
              <div className="py-16 text-center text-xs text-muted-foreground bg-card border rounded-2xl space-y-3 px-4">
                <div className="h-12 w-12 rounded-full bg-amber-500/10 text-amber-500 flex items-center justify-center mx-auto">
                  <LifeBuoy className="h-6 w-6" />
                </div>
                <p className="font-bold text-base text-foreground">Nenhum chamado localizado</p>
                <p className="text-muted-foreground max-w-md mx-auto">
                  {ticketSearch || ticketStatusFilter !== 'todos'
                    ? 'Nenhum chamado corresponde aos filtros aplicados. Tente ajustar os termos de busca.'
                    : 'Sua empresa ainda não possui chamados registrados no portal.'}
                </p>
                <Button
                  size="sm"
                  onClick={() => setNewTicketOpen(true)}
                  className="bg-[#D97706] hover:bg-amber-600 text-white text-xs font-bold gap-1.5 shadow-sm"
                >
                  <Plus className="h-4 w-4" /> Abrir Primeiro Chamado
                </Button>
              </div>
            ) : (
              <div className="grid gap-3">
                {filteredTickets.map((ticket) => {
                  const isClosed = ticket.status === 'Resolvido' || ticket.status === 'Fechado'
                  const isWaitingClient = ticket.status === 'Aguardando Solicitante'
                  const isWaitingApproval = ticket.status === 'Aguardando Aprovação'

                  return (
                    <Card
                      key={ticket.id}
                      onClick={() => setSelectedTicket(ticket)}
                      className="cursor-pointer transition-all duration-200 hover:border-amber-500/60 hover:shadow-md bg-card/90 border-border/80 group"
                    >
                      <CardHeader className="p-4 pb-2">
                        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2">
                          <div className="space-y-1.5 flex-1 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-mono font-bold text-sm text-[#D97706] dark:text-[#FCD34D] px-2 py-0.5 rounded-md bg-amber-500/10 border border-amber-500/25">
                                #{ticket.number}
                              </span>
                              <Badge
                                variant="outline"
                                className={
                                  isClosed
                                    ? 'bg-muted text-muted-foreground border-border'
                                    : isWaitingClient
                                      ? 'bg-amber-500/20 text-amber-800 dark:text-amber-200 border-amber-500/50 font-bold animate-pulse'
                                      : isWaitingApproval
                                        ? 'bg-purple-500/15 text-purple-700 dark:text-purple-300 border-purple-500/40 font-bold'
                                        : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/40 font-semibold'
                                }
                              >
                                {ticket.status}
                              </Badge>
                              {ticket.type && (
                                <Badge variant="secondary" className="text-[11px] font-medium">
                                  {ticket.type}
                                </Badge>
                              )}
                              {ticket.priority && (
                                <span className="text-[11px] text-muted-foreground font-medium">
                                  Prioridade: <strong>{ticket.priority}</strong>
                                </span>
                              )}

                              {/* Indicador de Satisfação com Estrelas */}
                              {(() => {
                                const score = Number((ticket as any).satisfaction_score) || 0
                                const isEvaluated = score >= 1 && score <= 5

                                return (
                                  <div
                                    className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border text-xs font-medium ${
                                      isEvaluated
                                        ? 'bg-amber-500/10 border-amber-500/30 text-amber-600 dark:text-amber-400'
                                        : 'bg-muted/40 border-border/60 text-muted-foreground'
                                    }`}
                                    title={
                                      isEvaluated
                                        ? `Chamado avaliado com nota ${score} de 5 estrelas${(ticket as any).satisfaction_comment ? `: "${(ticket as any).satisfaction_comment}"` : ''}`
                                        : 'Chamado ainda não avaliado (clique para abrir e avaliar com até 5 estrelas)'
                                    }
                                  >
                                    <div className="flex items-center gap-0.5">
                                      {[1, 2, 3, 4, 5].map((starIndex) => {
                                        const filled = isEvaluated && starIndex <= score
                                        return (
                                          <Star
                                            key={starIndex}
                                            className={`h-3 w-3 ${
                                              filled
                                                ? 'text-amber-500 fill-amber-500 drop-shadow-xs'
                                                : 'text-zinc-300 dark:text-zinc-600'
                                            }`}
                                          />
                                        )
                                      })}
                                    </div>
                                    <span className="text-[10px] font-semibold">
                                      {isEvaluated ? `${score}/5` : 'Não avaliado'}
                                    </span>
                                  </div>
                                )
                              })()}
                            </div>
                            <CardTitle className="text-base font-semibold text-foreground">
                              {ticket.title}
                            </CardTitle>
                          </div>

                          <div className="flex items-center gap-2 self-start sm:self-auto">
                            <Button
                              size="sm"
                              variant="ghost"
                              className="text-xs text-amber-600 dark:text-amber-400 gap-1 h-8"
                            >
                              <Eye className="h-3.5 w-3.5" />
                              Ver Andamento e Logs
                              <ChevronRight className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        </div>
                      </CardHeader>

                      <CardContent className="p-4 pt-1 space-y-2 text-xs text-muted-foreground">
                        <p className="line-clamp-2 text-foreground/80 leading-relaxed">
                          {ticket.description}
                        </p>

                        <div className="flex items-center justify-between text-[11px] pt-1 border-t border-border/40">
                          <span>
                            Aberto em: <strong>{formatDateTime(ticket.created)}</strong>
                          </span>
                          {ticket.expand?.category?.name && (
                            <span>
                              Atividade: <strong>{ticket.expand.category.name}</strong>
                            </span>
                          )}
                          {ticket.requester_name && (
                            <span className="hidden sm:inline">
                              Solicitante: <strong>{ticket.requester_name}</strong>
                            </span>
                          )}
                        </div>
                      </CardContent>
                    </Card>
                  )
                })}
              </div>
            )}
          </TabsContent>

          {/* =========================================================================
              ABA 2: APROVAÇÕES DOS PONTOS FOCAIS
              ========================================================================= */}
          {canViewApprovalsTab && (
            <TabsContent value="approvals" className="mt-0">
              <PortalApprovalsTab
                approvals={data?.approvals || []}
                loading={loading}
                onRefresh={() => loadPortalData(true)}
                isFocalPoint={isFocalPoint}
                onOpenTicket={(t) => setSelectedTicket(t)}
              />
            </TabsContent>
          )}

          {/* =========================================================================
              ABA 3: INVENTÁRIO DE TI (CMDB)
              ========================================================================= */}
          <TabsContent value="assets" className="mt-0">
            <PortalAssetsTab
              assets={data?.configurationItems || []}
              loading={loading}
              companyId={effectiveCompanyId}
              onOpenTicketWithAsset={(asset) => {
                setTicketInitialAssetId(asset.id)
                setNewTicketOpen(true)
              }}
              onViewTicketDetail={(ticketId) => {
                const found = data?.tickets.find((t) => t.id === ticketId)
                if (found) {
                  setSelectedTicket(found)
                } else {
                  // Se o chamado não estava no primeiro lote ou estiver em outra página, busca via pb
                  pb.collection('tickets')
                    .getOne<TicketRecord>(ticketId, {
                      expand: 'category,subcategory,assigned_to',
                    })
                    .then((t) => setSelectedTicket(t))
                    .catch((e) => console.warn('Erro ao carregar detalhes do chamado:', e))
                }
              }}
            />
          </TabsContent>

          {/* =========================================================================
              ABA 4: VISITAS TÉCNICAS
              ========================================================================= */}
          <TabsContent value="visits" className="mt-0">
            <PortalVisitsTab
              visits={data?.technicalVisits || []}
              loading={loading}
              onOpenTicket={(t) => setSelectedTicket(t)}
            />
          </TabsContent>

          {/* =========================================================================
              ABA 5: HORAS CONTRATADAS × CONSUMIDAS × SALDO
              ========================================================================= */}
          <TabsContent value="hours" className="mt-0">
            <PortalHoursTab
              hoursData={hoursData}
              loading={hoursLoading}
              selectedMonth={selectedMonth}
              selectedYear={selectedYear}
              onChangePeriod={handleChangePeriod}
            />
          </TabsContent>

          {/* =========================================================================
              ABA 6: RELATÓRIOS MENSAIS LIBERADOS AO CLIENTE
              ========================================================================= */}
          <TabsContent value="reports" className="mt-0">
            <PortalReportsTab
              reports={releasedReports}
              loading={reportsLoading}
              companyName={companyName}
              onRefresh={() => {
                if (effectiveCompanyId) {
                  setReportsLoading(true)
                  getReleasedMonthlyReportsForCompany(effectiveCompanyId)
                    .then((reps) => setReleasedReports(reps))
                    .finally(() => setReportsLoading(false))
                }
              }}
            />
          </TabsContent>
        </Tabs>
      </main>

      {/* =========================================================================
          RODAPÉ DO PORTAL
          ========================================================================= */}
      <footer className="border-t border-border/50 py-4 text-center text-xs text-muted-foreground mt-auto bg-card/50">
        <div className="max-w-7xl mx-auto px-4 flex flex-col sm:flex-row items-center justify-between gap-2">
          <span>{companyName} • Portal do Cliente do Sistema Lógos AITSM</span>
          <span className="text-[11px]">
            Logs transparentes, segurança e conformidade operacional.
          </span>
        </div>
        <AppFooter />
      </footer>

      {/* Modal de Detalhes Públicos e Logs Públicos do Chamado (sem anotações internas) */}
      {selectedTicket && (
        <TicketPublicDetailDialog
          ticket={selectedTicket}
          open={!!selectedTicket}
          currentUserId={user?.id}
          onOpenChange={(open) => {
            if (!open) {
              setSelectedTicket(null)
              loadPortalData(true)
            }
          }}
          onTicketUpdated={() => loadPortalData(true)}
        />
      )}

      {/* Popup / Notificação de Avaliação de Relatório Pendente */}
      <PendingReportEvaluationNotification
        unreviewedReports={unreviewedReports}
        onOpenReportTab={() => setActiveTab('reports')}
      />

      {/* Chat de primeiro atendimento (IA) — no modo suporte do admin aparece
          como visitante de TESTE na empresa visualizada (conversa separada). */}
      <ChatWidget supportMode={isAdmin} supportCompanyId={effectiveCompanyId} />

      {/* Modal de Novo Chamado Amarrado à Empresa */}
      <PortalNewTicketDialog
        open={newTicketOpen}
        onOpenChange={(open) => {
          setNewTicketOpen(open)
          if (!open) {
            setTicketInitialAssetId('')
          }
        }}
        companyId={effectiveCompanyId}
        companyName={companyName}
        user={{
          id: user?.id || '',
          name: user?.name || '',
          email: user?.email || '',
          unit: user?.unit,
          phone: user?.phone,
          company_id: user?.company || effectiveCompanyId,
        }}
        assets={data?.configurationItems || []}
        initialAssetId={ticketInitialAssetId}
        onSuccess={() => {
          setTicketInitialAssetId('')
          loadPortalData(true)
        }}
      />
    </div>
  )
}
