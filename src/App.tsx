import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { Toaster } from '@/components/ui/toaster'
import { Toaster as Sonner } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import { AuthProvider } from '@/hooks/use-auth'
import { ThemeProvider } from '@/hooks/use-theme'
import { AutoRefreshProvider } from '@/contexts/AutoRefreshContext'
import { ProtectedRoute } from '@/components/ProtectedRoute'
import Layout from '@/components/Layout'

import Login from '@/pages/Login'
import RecoverPassword from '@/pages/RecoverPassword'
import Dashboard from '@/pages/Dashboard'
import TicketList from '@/pages/tickets/TicketList'
import TicketDetail from '@/pages/tickets/TicketDetail'
import TicketCreate from '@/pages/tickets/TicketCreate'
import RetainedTickets from '@/pages/tickets/RetainedTickets'
import ScheduledTickets from '@/pages/tickets/ScheduledTickets'
import ClientList from '@/pages/clients/ClientList'
import ClientDetail from '@/pages/clients/ClientDetail'
import ClientEdit from '@/pages/clients/ClientEdit'
import ContractList from '@/pages/contracts/ContractList'
import ContractDetail from '@/pages/contracts/ContractDetail'
import ContractEdit from '@/pages/contracts/ContractEdit'
import ContractView from '@/pages/contracts/ContractView'
import ContractsDashboard from '@/pages/contracts/ContractsDashboard'
import TeamList from '@/pages/team/TeamList'
import TeamDetail from '@/pages/team/TeamDetail'
import QueueManagement from '@/pages/queues/QueueManagement'
import ActivityCatalog from '@/pages/ActivityCatalog'
import RecurrentActivities from '@/pages/reports/RecurrentActivities'
import KnowledgeBase from '@/pages/knowledge/KnowledgeBase'
import ProfilesPage from '@/pages/profiles/ProfilesPage'
import OperatorsPage from '@/pages/operators/OperatorsPage'
import OperatorAllocationsPage from '@/pages/admin/OperatorAllocationsPage'
import SettingsPage from '@/pages/settings/SettingsPage'
import SlaSettings from '@/pages/settings/SlaSettings'
import TicketTemplates from '@/pages/settings/TicketTemplates'
import CmdbDashboard from '@/pages/cmdb/CmdbDashboard'
import CiList from '@/pages/cmdb/CiList'
import CiCreate from '@/pages/cmdb/CiCreate'
import CiDetail from '@/pages/cmdb/CiDetail'
import ConfigurationItemList from '@/pages/cmdb/ConfigurationItemList'
import ConfigurationItemCreate from '@/pages/cmdb/ConfigurationItemCreate'
import ConfigurationItemDetail from '@/pages/cmdb/ConfigurationItemDetail'
import ConfigurationItemEdit from '@/pages/cmdb/ConfigurationItemEdit'
import CiImport from '@/pages/cmdb/CiImport'
import CiTypes from '@/pages/cmdb/CiTypes'
import VisitList from '@/pages/visits/VisitList'
import SatisfactionDashboard from '@/pages/satisfaction/SatisfactionDashboard'
import SurveyPublic from '@/pages/satisfaction/SurveyPublic'
import ExecutiveDashboard from '@/pages/dashboard/ExecutiveDashboard'
import OperatorDashboard from '@/pages/dashboard/OperatorDashboard'
import AgentesDashboardPage from '@/pages/dashboard/AgentesDashboardPage'
import ContractConsumptionDashboard from '@/pages/contracts/ContractConsumptionDashboard'
import ConsumoContratosPlaceholder from '@/pages/contracts/ConsumoContratosPlaceholder'
import DashboardContratosPlaceholder from '@/pages/contracts/DashboardContratosPlaceholder'
import ClientHoursPage from '@/pages/clients/ClientHoursPage'
import BlockingManagement from '@/pages/blocking/BlockingManagement'
import NotFound from '@/pages/NotFound'
import PortalPage from '@/pages/portal/PortalPage'
import PortalLogin from '@/pages/portal/PortalLogin'
import ClientExtractionPage from '@/pages/reports/ClientExtractionPage'
import MonthlyClientReportPage from '@/pages/reports/MonthlyClientReportPage'
import OperatorHoursPage from '@/pages/reports/OperatorHoursPage'
import TicketsReportPage from '@/pages/reports/TicketsReportPage'
import ApprovalsReportPage from '@/pages/reports/ApprovalsReportPage'
import TicketInteractionsReportPage from '@/pages/reports/TicketInteractionsReportPage'
import WorkedHoursReportPage from '@/pages/reports/WorkedHoursReportPage'
import DeletedHoursReportPage from '@/pages/reports/DeletedHoursReportPage'
import ChangedHoursReportPage from '@/pages/reports/ChangedHoursReportPage'
import HoursComparisonReportPage from '@/pages/reports/HoursComparisonReportPage'
import AssetsReportPage from '@/pages/reports/AssetsReportPage'
import AutomationList from '@/pages/automations/AutomationList'
import AutomationEditor from '@/pages/automations/AutomationEditor'
import TechnicalAgenda from '@/pages/visits/TechnicalAgenda'
import VisitManagerDashboard from '@/pages/visits/VisitManagerDashboard'
import { TvModePage } from '@/pages/tv/TvModePage'
import ExecutivePresentation from '@/pages/ExecutivePresentation'
import ChangeDashboard from '@/pages/changes/ChangeDashboard'
import ChangeList from '@/pages/changes/ChangeList'
import MyChanges from '@/pages/changes/MyChanges'
import PendingApprovals from '@/pages/changes/PendingApprovals'
import ChangeCalendar from '@/pages/changes/ChangeCalendar'
import ChangeCommittee from '@/pages/changes/ChangeCommittee'
import ChangeTypes from '@/pages/changes/ChangeTypes'
import ChangeTemplates from '@/pages/changes/ChangeTemplates'
import ChangeReports from '@/pages/changes/ChangeReports'
import ChangeSettings from '@/pages/changes/ChangeSettings'
import ChangeDetail from '@/pages/changes/ChangeDetail'
import ChangeCreate from '@/pages/changes/ChangeCreate'
import ProblemDashboard from '@/pages/problems/ProblemDashboard'
import ProblemList from '@/pages/problems/ProblemList'
import ProblemCreate from '@/pages/problems/ProblemCreate'
import ProblemDetail from '@/pages/problems/ProblemDetail'
import MyProblems from '@/pages/problems/MyProblems'
import VaultPage from '@/pages/vault/VaultPage'
import { AtendimentoPage } from '@/pages/atendimento/AtendimentoPage'
import OperatorChatPage from '@/pages/chat/OperatorChatPage'
import ChatHistoryPage from '@/pages/chat/ChatHistoryPage'
import ChatCentralPage from '@/pages/chat/ChatCentralPage'
import ProblemInvestigation from '@/pages/problems/ProblemInvestigation'
import ProblemEffectivenessAnalysis from '@/pages/problems/ProblemEffectivenessAnalysis'
import ProblemPending from '@/pages/problems/ProblemPending'
import ProblemClosed from '@/pages/problems/ProblemClosed'
import KnownErrors from '@/pages/problems/KnownErrors'
import ProblemReports from '@/pages/problems/ProblemReports'
import ProblemSettings from '@/pages/problems/ProblemSettings'
import VisitCreatePage from '@/pages/visits-n2/VisitCreatePage'
import MyVisitsPage from '@/pages/visits-n2/MyVisitsPage'
import VisitDetailPage from '@/pages/visits-n2/VisitDetailPage'
import ExpensesPage from '@/pages/visits-n2/ExpensesPage'
import ServiceOrdersPage from '@/pages/visits-n2/ServiceOrdersPage'
import ClientSignaturesPage from '@/pages/visits-n2/ClientSignaturesPage'
import VisitChecklistsPage from '@/pages/visits-n2/VisitChecklistsPage'
import RecurringVisitsPage from '@/pages/visits-n2/RecurringVisitsPage'
import TechnicianAvailabilityPage from '@/pages/visits-n2/TechnicianAvailabilityPage'
import KmRatesPage from '@/pages/visits-n2/KmRatesPage'
import VisitReportsPage from '@/pages/visits-n2/VisitReportsPage'
import NotificationsPage from '@/pages/notifications/NotificationsPage'
import SuggestionsPage from '@/pages/SuggestionsPage'
import HelpCenter from '@/pages/HelpCenter'
import LaudosPage from '@/pages/laudos/LaudosPage'
import InventoryPage from '@/pages/inventario/InventoryPage'
import { GlobalNotifications } from '@/components/GlobalNotifications'
import { SlaResponseAlerts } from '@/components/SlaResponseAlerts'
import { ConsumptionAlerts } from '@/components/ConsumptionAlerts'
import { StaleTicketAlerts } from '@/components/StaleTicketAlerts'
import { AlertNotificationPopup } from '@/components/AlertNotificationPopup'
import AlertAuditPage from '@/pages/reports/AlertAuditPage'
import AssetAutomationLogsPage from '@/pages/reports/AssetAutomationLogsPage'
import ImplementedFeaturesReport from '@/pages/reports/ImplementedFeaturesReport'
import PeriodClosingPage from '@/pages/reports/PeriodClosingPage'
import IntegracoesPage from '@/pages/IntegracoesPage'
import ZabbixReportPage from '@/pages/reports/ZabbixReportPage'
import ChangesReportPage from '@/pages/reports/ChangesReportPage'
import ChangeNormalTemplates from '@/pages/changes/ChangeNormalTemplates'
import ProjectsPage from '@/pages/projects/ProjectsPage'
import ProjectCreatePage from '@/pages/projects/ProjectCreatePage'
import ProjectDetailPage from '@/pages/projects/ProjectDetailPage'
import TicketApprovalsPage from '@/pages/tickets/TicketApprovalsPage'
import ApprovalPublic from '@/pages/tickets/ApprovalPublic'
import CollaboratorLogin from '@/pages/portal/CollaboratorLogin'
import CollaboratorDashboard from '@/pages/portal/CollaboratorDashboard'
import { CollaboratorRouteGuard } from '@/components/CollaboratorRouteGuard'
import { useAuth } from '@/hooks/use-auth'

import { usePermissions } from '@/hooks/use-permissions'

function RootRedirect() {
  const { user } = useAuth()
  const { defaultLandingRoute } = usePermissions()
  const isClient = user?.role === 'cliente_solicitante' || user?.role === 'cliente_gestor'
  const target = isClient ? '/portal' : defaultLandingRoute
  return <Navigate to={target} replace />
}

function PortalProtectedRoute({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, user, loading } = useAuth()
  if (loading) return null
  if (!isAuthenticated) {
    return <Navigate to="/cliente" replace />
  }
  // Portal do Cliente (Ponto Focal) é exclusivo de clientes e do admin (modo suporte);
  // operador comum tem área própria e é levado de volta ao login de operadores.
  if (
    user &&
    user.role !== 'cliente_solicitante' &&
    user.role !== 'cliente_gestor' &&
    user.role !== 'admin'
  ) {
    return <Navigate to="/login" replace />
  }
  return <>{children}</>
}

const App = () => (
  <BrowserRouter>
    <ThemeProvider>
      <AuthProvider>
        <AutoRefreshProvider>
          <TooltipProvider>
            <Toaster />
            <Sonner />
            <GlobalNotifications />
            <AlertNotificationPopup />
            <Routes>
              {/* Public Auth Routes */}
              <Route path="/login" element={<Login />} />
              {/* Login do Cliente (Ponto Focal): URL própria e clara /cliente.
                  /portal/login permanece como redirecionamento p/ links antigos. */}
              <Route path="/cliente" element={<PortalLogin />} />
              <Route path="/portal/login" element={<Navigate to="/cliente" replace />} />
              {/* Portal do Colaborador (separado do Portal do Ponto Focal) */}
              <Route path="/portal/colaborador" element={<CollaboratorLogin />} />
              <Route
                path="/portal/colaborador/painel"
                element={
                  <CollaboratorRouteGuard>
                    <CollaboratorDashboard />
                  </CollaboratorRouteGuard>
                }
              />
              <Route path="/recuperar-senha" element={<RecoverPassword />} />
              <Route path="/recover-password" element={<RecoverPassword />} />
              <Route path="/survey/:token" element={<SurveyPublic />} />
              <Route path="/approval/:token" element={<ApprovalPublic />} />

              {/* Portal Route (protected, separate layout) */}
              <Route
                path="/portal"
                element={
                  <PortalProtectedRoute>
                    <PortalPage />
                  </PortalProtectedRoute>
                }
              />

              {/* Rota de IMPRESSÃO dedicada do Relatório Mensal do Cliente — fora do shell
                  (sem sidebar, cabeçalho, toasts ou cards externos): o relatório é o único
                  conteúdo do body, em fluxo normal de página, para o navegador paginar o
                  PDF corretamente. Mesma permissão do relatório (extensão de impressão). */}
              <Route
                path="/reports/monthly-client/impressao"
                element={
                  <ProtectedRoute requiredModule="reports" requiredItem="rep_monthly_client">
                    <MonthlyClientReportPage printMode />
                  </ProtectedRoute>
                }
              />
              {/* Rota de relatório de chamados (protegida por permissão) */}
              <Route
                path="/relatorios/tickets"
                element={
                  <ProtectedRoute requiredModule="reports" requiredItem="rep_tickets">
                    <TicketsReportPage />
                  </ProtectedRoute>
                }
              />
              {/* Protected Routes inside Layout */}
              <Route
                element={
                  <ProtectedRoute>
                    <Layout />
                  </ProtectedRoute>
                }
              >
                <Route path="/" element={<RootRedirect />} />
                {/* Central de Ajuda: manual de utilização — visível a todos os logados */}
                <Route path="/ajuda" element={<HelpCenter />} />
                <Route path="/dashboard" element={<Dashboard />} />
                <Route
                  path="/dashboard/agentes"
                  element={
                    <ProtectedRoute requiredModule="dashboard" requiredItem="agents_dashboard_view">
                      <AgentesDashboardPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/operator-dashboard"
                  element={
                    <ProtectedRoute requiredModule="dashboard" requiredItem="meu_painel">
                      <OperatorDashboard />
                    </ProtectedRoute>
                  }
                />
                <Route path="/dashboard-gerencial" element={<ExecutiveDashboard />} />
                <Route path="/atendimento" element={<AtendimentoPage />} />
                <Route
                  path="/chat"
                  element={
                    <ProtectedRoute requiredModule="chat" requiredItem="chat_operadores">
                      <OperatorChatPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/chat/historico"
                  element={
                    <ProtectedRoute requiredModule="chat" requiredItem="chat_historico">
                      <ChatHistoryPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/chat-central"
                  element={
                    <ProtectedRoute
                      requiredModule="atendimento"
                      requiredItem="chat_attendance_view"
                    >
                      <ChatCentralPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/integracoes"
                  element={
                    <ProtectedRoute requiredModule="integracoes" requiredItem="integrations_view">
                      <IntegracoesPage />
                    </ProtectedRoute>
                  }
                />
                <Route path="/tickets" element={<TicketList />} />
                <Route path="/tickets/new" element={<TicketCreate />} />
                <Route path="/tickets/scheduled" element={<ScheduledTickets />} />
                <Route path="/tickets/retained" element={<RetainedTickets />} />
                <Route path="/tickets/:id" element={<TicketDetail />} />
                <Route path="/chamados/novo" element={<TicketCreate />} />
                <Route
                  path="/tickets/approvals"
                  element={
                    <ProtectedRoute requiredModule="tickets" requiredItem="tickets_approval_flow">
                      <TicketApprovalsPage />
                    </ProtectedRoute>
                  }
                />
                <Route path="/categorias" element={<Navigate to="/catalogo" replace />} />
                <Route path="/catalogo" element={<ActivityCatalog />} />
                <Route path="/clients" element={<ClientList />} />
                <Route path="/clients/new" element={<ClientDetail />} />
                <Route path="/clients/:id/edit" element={<ClientEdit />} />
                <Route path="/contracts" element={<ContractList />} />
                <Route path="/contracts/dashboard" element={<ContractsDashboard />} />
                <Route path="/contracts/new" element={<ContractDetail />} />
                <Route path="/contracts/:id" element={<ContractView />} />
                <Route path="/contracts/:id/edit" element={<ContractEdit />} />
                {/* Perfis de Acesso & Cadastro de Operadores */}
                <Route path="/profiles" element={<ProfilesPage />} />
                <Route path="/admin/profiles" element={<ProfilesPage />} />
                <Route path="/settings/profiles" element={<ProfilesPage />} />
                <Route path="/operators" element={<OperatorsPage />} />
                <Route path="/admin/operators" element={<OperatorsPage />} />
                <Route
                  path="/admin/operador-allocation"
                  element={
                    <ProtectedRoute
                      requiredModule="admin"
                      requiredItem="admin_operator_allocations"
                    >
                      <OperatorAllocationsPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/reports/operator-hours"
                  element={
                    <ProtectedRoute requiredModule="reports" requiredItem="rep_operator_hours">
                      <OperatorHoursPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/reports/tickets"
                  element={
                    <ProtectedRoute requiredModule="reports" requiredItem="rep_tickets">
                      <TicketsReportPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/reports/approvals"
                  element={
                    <ProtectedRoute requiredModule="reports" requiredItem="rep_approvals_report">
                      <ApprovalsReportPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/reports/ticket-interactions"
                  element={
                    <ProtectedRoute requiredModule="reports" requiredItem="rep_ticket_interactions">
                      <TicketInteractionsReportPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/reports/worked-hours"
                  element={
                    <ProtectedRoute requiredModule="reports" requiredItem="rep_worked_hours">
                      <WorkedHoursReportPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/reports/horas-excluidas"
                  element={
                    <ProtectedRoute requiredModule="reports" requiredItem="rep_deleted_hours">
                      <DeletedHoursReportPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/reports/horas-alteradas"
                  element={
                    <ProtectedRoute requiredModule="reports" requiredItem="rep_changed_hours">
                      <ChangedHoursReportPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/reports/comparativo-horas"
                  element={
                    <ProtectedRoute requiredModule="reports" requiredItem="rep_hours_comparison">
                      <HoursComparisonReportPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/reports/assets"
                  element={
                    <ProtectedRoute requiredModule="reports" requiredItem="rep_assets">
                      <AssetsReportPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/reports/asset-automations"
                  element={
                    <ProtectedRoute
                      requiredModule="reports"
                      requiredItem="rep_asset_automation_logs"
                    >
                      <AssetAutomationLogsPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/apresentacao"
                  element={
                    <ProtectedRoute
                      requiredModule="dashboard"
                      requiredItem="apresentacao_executiva"
                    >
                      <ExecutivePresentation />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/tv"
                  element={
                    <ProtectedRoute requiredModule="dashboard" requiredItem="modo_tv">
                      <TvModePage />
                    </ProtectedRoute>
                  }
                />
                <Route path="/team" element={<TeamList />} />
                <Route path="/team/new" element={<TeamDetail />} />
                <Route path="/queues" element={<QueueManagement />} />
                <Route path="/categories" element={<Navigate to="/catalogo" replace />} />
                <Route path="/activity-catalog" element={<ActivityCatalog />} />
                <Route path="/recurrent-activities" element={<RecurrentActivities />} />
                <Route
                  path="/reports/implemented-features"
                  element={<ImplementedFeaturesReport />}
                />
                <Route
                  path="/reports/zabbix"
                  element={
                    <ProtectedRoute requiredModule="reports" requiredItem="rep_zabbix_report">
                      <ZabbixReportPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/reports/changes"
                  element={
                    <ProtectedRoute requiredModule="reports" requiredItem="rep_changes_report">
                      <ChangesReportPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/changes/normal-templates"
                  element={
                    <ProtectedRoute
                      requiredModule="changes"
                      requiredItem="changes_normal_templates"
                    >
                      <ChangeNormalTemplates />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/reports/fechamento-periodo"
                  element={
                    <ProtectedRoute requiredModule="reports" requiredItem="period_closing_report">
                      <PeriodClosingPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/integracoes"
                  element={
                    <ProtectedRoute requiredModule="integracoes" requiredItem="integrations_view">
                      <IntegracoesPage />
                    </ProtectedRoute>
                  }
                />
                <Route path="/reports/alert-audit" element={<AlertAuditPage />} />
                <Route path="/reports/clients" element={<ClientExtractionPage />} />
                <Route path="/reports/monthly-client" element={<MonthlyClientReportPage />} />
                <Route
                  path="/projetos"
                  element={
                    <ProtectedRoute requiredModule="projects">
                      <ProjectsPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/projetos/novo"
                  element={
                    <ProtectedRoute requiredModule="projects" requireWrite={true}>
                      <ProjectCreatePage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/projetos/:id"
                  element={
                    <ProtectedRoute requiredModule="projects">
                      <ProjectDetailPage />
                    </ProtectedRoute>
                  }
                />
                <Route path="/knowledge-base" element={<KnowledgeBase />} />
                <Route path="/cmdb" element={<CmdbDashboard />} />
                <Route path="/cmdb/assets" element={<CiList />} />
                <Route path="/cmdb/assets/new" element={<CiCreate />} />
                <Route path="/cmdb/assets/:id" element={<CiDetail />} />
                <Route path="/cmdb/configuration-items" element={<ConfigurationItemList />} />
                <Route path="/cmdb/configuration-items/new" element={<ConfigurationItemCreate />} />
                <Route path="/cmdb/configuration-items/:id" element={<ConfigurationItemDetail />} />
                <Route
                  path="/cmdb/configuration-items/:id/edit"
                  element={<ConfigurationItemEdit />}
                />
                <Route path="/cmdb/import" element={<CiImport />} />
                <Route path="/cmdb/types" element={<CiTypes />} />
                <Route path="/satisfaction" element={<SatisfactionDashboard />} />
                <Route
                  path="/settings"
                  element={
                    <ProtectedRoute requiredModule="settings">
                      <SettingsPage />
                    </ProtectedRoute>
                  }
                />
                <Route path="/settings/sla" element={<SlaSettings />} />
                <Route path="/settings/ticket-templates" element={<TicketTemplates />} />
                <Route
                  path="/vault"
                  element={
                    <ProtectedRoute requiredModule="vault">
                      <VaultPage />
                    </ProtectedRoute>
                  }
                />
                <Route path="/notifications" element={<NotificationsPage />} />
                <Route
                  path="/laudos"
                  element={
                    <ProtectedRoute requiredModule="laudos">
                      <LaudosPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/inventario"
                  element={
                    <ProtectedRoute requiredModule="inventory">
                      <InventoryPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/suggestions"
                  element={
                    <ProtectedRoute requiredModule="suggestions">
                      <SuggestionsPage />
                    </ProtectedRoute>
                  }
                />
                <Route path="/contracts/consumption" element={<ContractConsumptionDashboard />} />
                <Route path="/consumo-contratos" element={<ConsumoContratosPlaceholder />} />
                <Route path="/dashboard-contratos" element={<DashboardContratosPlaceholder />} />
                <Route path="/horas-clientes" element={<ClientHoursPage />} />
                <Route path="/blocking" element={<BlockingManagement />} />
                <Route path="/automations" element={<AutomationList />} />
                <Route path="/automations/:id/edit" element={<AutomationEditor />} />
                <Route path="/changes" element={<ChangeDashboard />} />
                <Route path="/changes/list" element={<ChangeList />} />
                <Route path="/changes/new" element={<ChangeCreate />} />
                <Route path="/changes/my" element={<MyChanges />} />
                <Route path="/changes/pending" element={<PendingApprovals />} />
                <Route path="/changes/calendar" element={<ChangeCalendar />} />
                <Route path="/changes/committee" element={<ChangeCommittee />} />
                <Route path="/changes/types" element={<ChangeTypes />} />
                <Route path="/changes/templates" element={<ChangeTemplates />} />
                <Route path="/changes/reports" element={<ChangeReports />} />
                <Route path="/changes/settings" element={<ChangeSettings />} />
                <Route path="/changes/:id" element={<ChangeDetail />} />
                <Route path="/problems" element={<ProblemDashboard />} />
                <Route path="/problems/list" element={<ProblemList />} />
                <Route path="/problems/new" element={<ProblemCreate />} />
                <Route path="/problems/my" element={<MyProblems />} />
                <Route path="/problems/investigation" element={<ProblemInvestigation />} />
                <Route path="/problems/effectiveness" element={<ProblemEffectivenessAnalysis />} />
                <Route path="/problems/pending" element={<ProblemPending />} />
                <Route path="/problems/closed" element={<ProblemClosed />} />
                <Route path="/problems/known-errors" element={<KnownErrors />} />
                <Route path="/problems/reports" element={<ProblemReports />} />
                <Route path="/problems/settings" element={<ProblemSettings />} />
                <Route path="/problems/:id" element={<ProblemDetail />} />
                <Route path="/visitas-n2/dashboard" element={<VisitManagerDashboard />} />
                <Route path="/visitas-n2/calendar" element={<TechnicalAgenda />} />
                <Route path="/visitas-n2/list" element={<VisitList />} />
                <Route path="/visitas-n2/new" element={<VisitCreatePage />} />
                <Route path="/visitas-n2/my" element={<MyVisitsPage />} />
                <Route path="/visitas-n2/expenses" element={<ExpensesPage />} />
                <Route path="/visitas-n2/service-orders" element={<ServiceOrdersPage />} />
                <Route path="/visitas-n2/signatures" element={<ClientSignaturesPage />} />
                <Route path="/visitas-n2/checklists" element={<VisitChecklistsPage />} />
                <Route path="/visitas-n2/recurring" element={<RecurringVisitsPage />} />
                <Route path="/visitas-n2/availability" element={<TechnicianAvailabilityPage />} />
                <Route path="/visitas-n2/km-rates" element={<KmRatesPage />} />
                <Route path="/visitas-n2/reports" element={<VisitReportsPage />} />
                <Route path="/visitas-n2/:id" element={<VisitDetailPage />} />
              </Route>

              <Route path="*" element={<NotFound />} />
            </Routes>
          </TooltipProvider>
        </AutoRefreshProvider>
      </AuthProvider>
    </ThemeProvider>
  </BrowserRouter>
)

export default App
