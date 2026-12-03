import { AgentsDashboardSection } from '@/components/dashboard/agents/AgentsDashboardSection'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { ArrowLeft } from 'lucide-react'

// ============================================================================
// Rota /dashboard/agentes — painel dedicado de Agentes & Automações.
// O gate de permissão (dashboard.agents_dashboard_view) é feito dentro da
// própria seção e pelo ProtectedRoute da rota.
// ============================================================================

export default function AgentesDashboardPage() {
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <Button variant="ghost" size="sm" asChild className="text-muted-foreground">
          <Link to="/dashboard">
            <ArrowLeft className="h-4 w-4 mr-1" /> Voltar ao Painel de Tickets
          </Link>
        </Button>
      </div>
      <AgentsDashboardSection />
    </div>
  )
}
