import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  PlusCircle,
  FileText,
  Pencil,
  Calendar,
  Clock,
  ShieldCheck,
  Eye,
  BarChart3,
  Trash2,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { getContracts, deleteContractWithCheck, ContractRecord } from '@/services/contracts'
import { useRealtime } from '@/hooks/use-realtime'
import { usePermissions } from '@/hooks/use-permissions'
import { useToast } from '@/hooks/use-toast'
import { cn } from '@/lib/utils'
import { formatHours, formatMinutes } from '@/lib/duration'

const statusColor: Record<string, string> = {
  Ativo:
    'bg-green-100 text-green-700 border-green-200 dark:bg-green-950/40 dark:text-green-300 dark:border-green-900',
  Inativo:
    'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800/60 dark:text-slate-300 dark:border-slate-700',
  Expirado:
    'bg-orange-100 text-orange-700 border-orange-200 dark:bg-orange-950/40 dark:text-orange-300 dark:border-orange-900',
  Cancelado:
    'bg-red-100 text-red-700 border-red-200 dark:bg-red-950/40 dark:text-red-300 dark:border-red-900',
}

export default function ContractList() {
  const [contracts, setContracts] = useState<ContractRecord[]>([])
  const [deleteTarget, setDeleteTarget] = useState<ContractRecord | null>(null)
  const [deleting, setDeleting] = useState(false)
  const { canAccessItem } = usePermissions()
  const { toast } = useToast()
  const canDeleteContracts = canAccessItem('clients', 'contracts_delete', 'edit')

  const loadData = async () => {
    try {
      const items = await getContracts()
      setContracts(items)
    } catch {
      /* ignore */
    }
  }

  const handleDeleteConfirm = async () => {
    if (!deleteTarget) return
    setDeleting(true)
    const result = await deleteContractWithCheck(deleteTarget.id)
    setDeleting(false)
    if (result.success) {
      toast({
        title: 'Contrato excluído',
        description: `Contrato ${deleteTarget.number} removido com sucesso.`,
      })
      setDeleteTarget(null)
      loadData()
    } else {
      // Bloqueio por vínculos (409) ou falha: o servidor devolve a mensagem
      // completa — inclusive a sugestão de inativar o contrato.
      toast({
        title: 'Não foi possível excluir',
        description: result.error,
        variant: 'destructive',
      })
      if (result.blocked) setDeleteTarget(null)
    }
  }

  useEffect(() => {
    loadData()
  }, [])

  useRealtime('contracts', () => {
    loadData()
  })

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:justify-between sm:items-center">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            Gestão de Contratos
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Gerencie contratos, SLAs e serviços
          </p>
        </div>
        <div className="flex gap-2">
          <Link to="/contracts/dashboard">
            <Button variant="outline">
              <BarChart3 className="mr-2 h-4 w-4" /> Dashboard
            </Button>
          </Link>
          <Link to="/contracts/new">
            <Button className="bg-primary hover:bg-primary/90 text-primary-foreground">
              <PlusCircle className="mr-2 h-4 w-4" /> Novo Contrato
            </Button>
          </Link>
        </div>
      </div>

      {contracts.length === 0 ? (
        <div className="rounded-xl border bg-white p-12 text-center dark:bg-slate-900">
          <FileText className="h-12 w-12 text-slate-300 dark:text-slate-600 mx-auto mb-3" />
          <p className="text-slate-500 dark:text-slate-400">Nenhum contrato cadastrado ainda.</p>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {contracts.map((ct) => (
            <div
              key={ct.id}
              className="rounded-xl border bg-white p-5 shadow-sm space-y-3 dark:bg-slate-900 transition-shadow hover:shadow-md"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 text-amber-600 dark:text-amber-400">
                    <FileText className="h-5 w-5" />
                  </div>
                  <div>
                    <p className="font-bold text-slate-900 dark:text-slate-100">{ct.number}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {ct.expand?.company?.trade_name || 'Cliente Geral'}
                    </p>
                  </div>
                </div>
                <Badge
                  className={cn(
                    'border',
                    statusColor[ct.status] ||
                      'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800/60 dark:text-slate-300 dark:border-slate-700',
                  )}
                  variant="outline"
                >
                  {ct.status}
                </Badge>
              </div>

              <div className="text-xs text-slate-600 dark:text-slate-300 space-y-1.5 pt-2 border-t">
                <p className="flex items-center gap-1.5">
                  <span className="font-semibold">Tipo:</span> {ct.type}
                </p>
                <p className="flex items-center gap-1.5">
                  <Clock className="h-3 w-3" />
                  <span className="font-semibold">Horas Mensais:</span>{' '}
                  {formatHours(ct.monthly_hours || 0)}
                </p>
                <p className="flex items-center gap-1.5">
                  <ShieldCheck className="h-3 w-3" />
                  <span className="font-semibold">SLA Solução:</span>{' '}
                  {formatMinutes(ct.sla_solution_time || 240)}
                </p>
                {ct.start_date && ct.end_date && (
                  <p className="flex items-center gap-1.5">
                    <Calendar className="h-3 w-3" />
                    <span className="font-semibold">Vigência:</span>{' '}
                    {new Date(ct.start_date).toLocaleDateString('pt-BR')} —{' '}
                    {new Date(ct.end_date).toLocaleDateString('pt-BR')}
                  </p>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t">
                <Link to={`/contracts/${ct.id}`}>
                  <Button variant="outline" size="sm">
                    <Eye className="mr-1.5 h-3.5 w-3.5" /> Visualizar
                  </Button>
                </Link>
                <Link to={`/contracts/${ct.id}/edit`}>
                  <Button
                    variant="outline"
                    size="sm"
                    className="text-amber-600 dark:text-amber-400 hover:text-amber-700"
                  >
                    <Pencil className="mr-1.5 h-3.5 w-3.5" /> Editar
                  </Button>
                </Link>
                {canDeleteContracts && (
                  <Button
                    variant="outline"
                    size="sm"
                    aria-label={`Excluir contrato ${ct.number}`}
                    className="text-red-600 dark:text-red-400 border-red-200 hover:bg-red-50 hover:text-red-700 dark:border-red-900/50 dark:hover:bg-red-950/40"
                    onClick={() => setDeleteTarget(ct)}
                  >
                    <Trash2 className="mr-1.5 h-3.5 w-3.5" /> Excluir
                  </Button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      <Dialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Excluir contrato</DialogTitle>
            <DialogDescription>
              Deseja realmente excluir o contrato{' '}
              <span className="font-semibold">{deleteTarget?.number}</span>? Esta ação é permanente
              e o contrato não poderá ser recuperado pela aplicação. Se o contrato tiver chamados ou
              lançamentos de horas vinculados, a exclusão será bloqueada — nesses casos, prefira
              inativá-lo.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" disabled={deleting} onClick={() => setDeleteTarget(null)}>
              Cancelar
            </Button>
            <Button variant="destructive" disabled={deleting} onClick={handleDeleteConfirm}>
              {deleting ? 'Excluindo…' : 'Excluir definitivamente'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
