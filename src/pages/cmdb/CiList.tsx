import { useEffect, useState, useMemo } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  Search,
  User,
  Upload,
  ArrowUpDown,
  Plus,
  FileSpreadsheet,
  Table2,
  LayoutGrid,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { AssetBulkImportDialog } from '@/components/cmdb/AssetBulkImportDialog'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  getEquipments,
  EquipmentRecord,
  AVAILABILITY_STATUSES,
  DEVICE_TYPES,
} from '@/services/equipments'
import { getCompanies } from '@/services/companies'
import { getContracts, type ContractRecord } from '@/services/contracts'
import { formatContractLabel } from '@/lib/contract-label'
import { getTickets } from '@/services/tickets'
import { CiStatusBadge } from '@/components/CiStatusBadge'
import { AvailabilityStatusBadge } from '@/components/AvailabilityStatusBadge'
import { useRealtime } from '@/hooks/use-realtime'
import { usePermissions } from '@/hooks/use-permissions'
import { deleteEquipment, updateEquipment } from '@/services/equipments'
import { createAssetAutomationLog } from '@/services/asset-automation-logs'
import { useToast } from '@/hooks/use-toast'
import { AssetCardGrid } from '@/components/cmdb/AssetCardGrid'
import { getDeviceTypeIcon, getDeviceTypeLabel } from '@/components/cmdb/device-type-meta'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { AlertTriangle, Trash2 } from 'lucide-react'

export default function CiList() {
  const navigate = useNavigate()
  const [equipments, setEquipments] = useState<EquipmentRecord[]>([])
  const [companies, setCompanies] = useState<any[]>([])
  const [contracts, setContracts] = useState<ContractRecord[]>([])
  const [ticketCounts, setTicketCounts] = useState<Record<string, number>>({})
  const [search, setSearch] = useState('')
  const [companyFilter, setCompanyFilter] = useState('all')
  const [contractFilter, setContractFilter] = useState('all')
  const [typeFilter, setTypeFilter] = useState('all')
  const [availabilityFilter, setAvailabilityFilter] = useState('all')
  const [manufacturerFilter, setManufacturerFilter] = useState('all')
  const [hostnameFilter, setHostnameFilter] = useState('all')
  const [deviceTypeFilter, setDeviceTypeFilter] = useState('all')
  const [machineUserFilter, setMachineUserFilter] = useState('')
  const [sortCol, setSortCol] = useState('updated')
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc')

  // Alternador de visualização (persistido): 'table' | 'cards'
  const [viewMode, setViewMode] = useState<'table' | 'cards'>(() => {
    const saved = window.localStorage.getItem('cmdb_assets_view')
    return saved === 'cards' ? 'cards' : 'table'
  })
  useEffect(() => {
    window.localStorage.setItem('cmdb_assets_view', viewMode)
  }, [viewMode])

  const { canDelete, canView, canEdit } = usePermissions()
  const canDeleteEquipment = canDelete('cmdb_assets') || canDelete('cmdb')
  const canImportAssets = canEdit('cmdb_import') || canView('cmdb_import')
  const { toast } = useToast()

  const [deleteTarget, setDeleteTarget] = useState<EquipmentRecord | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [bulkImportOpen, setBulkImportOpen] = useState(false)

  const loadData = () => {
    getEquipments()
      .then(setEquipments)
      .catch(() => {})
    getCompanies()
      .then(setCompanies)
      .catch(() => {})
    getContracts()
      .then(setContracts)
      .catch(() => {})
    getTickets()
      .then((tkts) => {
        const counts: Record<string, number> = {}
        tkts.forEach((t) => {
          if (t.equipment) counts[t.equipment] = (counts[t.equipment] || 0) + 1
        })
        setTicketCounts(counts)
      })
      .catch(() => {})
  }
  useEffect(() => {
    loadData()
  }, [])
  useRealtime('equipments', () => loadData())

  const types = useMemo(
    () => [...new Set(equipments.map((e) => e.type).filter(Boolean))],
    [equipments],
  )
  const manufacturers = useMemo(
    () => [...new Set(equipments.map((e) => e.manufacturer).filter(Boolean))],
    [equipments],
  )
  const hostnames = useMemo(
    () => [...new Set(equipments.map((e) => e.hostname).filter(Boolean))],
    [equipments],
  )

  const contractMap = useMemo(() => new Map(contracts.map((c) => [c.id, c])), [contracts])

  const contractsForFilter = useMemo(() => {
    // No filtro "Todas Empresas" mostra todos os contratos; com uma empresa
    // selecionada, apenas os contratos dela.
    return contractFilter !== 'all' && !contracts.some((c) => c.id === contractFilter)
      ? []
      : companyFilter === 'all'
        ? contracts
        : contracts.filter((c) => c.company === companyFilter)
  }, [contracts, companyFilter, contractFilter])

  const filtered = useMemo(() => {
    return equipments
      .filter((e) => {
        if (companyFilter !== 'all' && e.company !== companyFilter) return false
        if (contractFilter !== 'all' && (e.contract || '') !== contractFilter) return false
        if (typeFilter !== 'all' && e.type !== typeFilter) return false
        if (
          availabilityFilter !== 'all' &&
          (e.availability_status || 'Em uso') !== availabilityFilter
        )
          return false
        if (manufacturerFilter !== 'all' && e.manufacturer !== manufacturerFilter) return false
        if (hostnameFilter !== 'all' && e.hostname !== hostnameFilter) return false
        if (deviceTypeFilter !== 'all' && e.device_type !== deviceTypeFilter) return false
        if (
          machineUserFilter.trim() &&
          !`${e.responsible_user || ''}`
            .toLowerCase()
            .includes(machineUserFilter.trim().toLowerCase())
        )
          return false
        if (search) {
          const s = search.toLowerCase()
          return [e.name, e.serial_number, e.patrimony_number, e.ip_address, e.hostname].some((v) =>
            v?.toLowerCase().includes(s),
          )
        }
        return true
      })
      .sort((a, b) => {
        const av = String(a[sortCol as keyof EquipmentRecord] || '').toLowerCase()
        const bv = String(b[sortCol as keyof EquipmentRecord] || '').toLowerCase()
        return sortDir === 'asc' ? av.localeCompare(bv) : bv.localeCompare(av)
      })
  }, [
    equipments,
    companyFilter,
    contractFilter,
    typeFilter,
    availabilityFilter,
    manufacturerFilter,
    hostnameFilter,
    deviceTypeFilter,
    machineUserFilter,
    search,
    sortCol,
    sortDir,
  ])

  const handleSort = (col: string) => {
    if (sortCol === col) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))
    else {
      setSortCol(col)
      setSortDir('asc')
    }
  }

  const targetLinkedUser = deleteTarget
    ? (deleteTarget.owner || deleteTarget.responsible_user || '').trim()
    : ''

  const handleCancelDelete = async () => {
    if (deleteTarget) {
      try {
        await createAssetAutomationLog({
          action_type: 'cancelamento_exclusao_ativo',
          equipment_id: deleteTarget.id,
          equipment_name: deleteTarget.name,
          target_user_name: targetLinkedUser || 'Nenhum',
          description: `Exclusão do equipamento "${deleteTarget.name}" cancelada pelo operador.`,
          details: {
            equipment_id: deleteTarget.id,
            equipment_name: deleteTarget.name,
            linked_user: targetLinkedUser,
          },
        })
      } catch (logErr) {
        console.warn('Erro ao registrar cancelamento de exclusão:', logErr)
      }
    }
    setDeleteTarget(null)
  }

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return
    try {
      setDeleting(true)

      // Regra 2: muda o status do dispositivo para disponível e guarda todas as ações em log
      await updateEquipment(deleteTarget.id, {
        availability_status: 'Disponível',
      })

      await createAssetAutomationLog({
        action_type: 'mudanca_status',
        equipment_id: deleteTarget.id,
        equipment_name: deleteTarget.name,
        target_user_name: targetLinkedUser || 'Nenhum',
        description: `Status do equipamento "${deleteTarget.name}" alterado para "Disponível" na confirmação de exclusão pelo operador.`,
        details: {
          previous_status: deleteTarget.availability_status || 'Em uso',
          new_status: 'Disponível',
          reason: 'confirmacao_exclusao_ativo',
          linked_user: targetLinkedUser,
        },
      })

      await createAssetAutomationLog({
        action_type: 'exclusao_ativo',
        equipment_id: deleteTarget.id,
        equipment_name: deleteTarget.name,
        target_user_name: targetLinkedUser || 'Nenhum',
        description: `Equipamento "${deleteTarget.name}" excluído pelo operador após confirmação. Usuário vinculado: ${targetLinkedUser || 'Nenhum'}. Status final de disponibilidade: Disponível.`,
        details: {
          equipment_id: deleteTarget.id,
          equipment_name: deleteTarget.name,
          linked_user: targetLinkedUser,
          final_availability_status: 'Disponível',
        },
      })

      await deleteEquipment(deleteTarget.id)

      toast({
        title: 'Equipamento excluído com sucesso',
        description: `O ativo "${deleteTarget.name}" foi removido do sistema.`,
      })
      setDeleteTarget(null)
      loadData()
    } catch (err: any) {
      toast({
        title: 'Erro ao excluir equipamento',
        description: err?.message || 'Falha na exclusão do ativo.',
        variant: 'destructive',
      })
    } finally {
      setDeleting(false)
    }
  }

  const cols = [
    { key: 'hostname', label: 'Hostname' },
    { key: 'name', label: 'Nome' },
    { key: 'device_type', label: 'Tipo Disp.' },
    { key: 'ip_address', label: 'IP' },
    { key: 'operating_system', label: 'SO' },
    { key: 'processor', label: 'Processador' },
    { key: 'ram_total', label: 'RAM' },
    { key: 'storage', label: 'Armazen.' },
    { key: 'owner', label: 'Dono' },
    { key: 'manufacturer', label: 'Fabricante' },
    { key: 'model', label: 'Modelo' },
    { key: 'contract', label: 'Contrato' },
    { key: 'serial_number', label: 'Nº Série' },
    { key: 'patrimony_number', label: 'Patrimônio' },
  ]

  const SortHeader = ({
    col,
    label,
    extraAction,
  }: {
    col?: string
    label: string
    extraAction?: () => void
  }) => (
    <th
      className={`p-3 ${col ? 'cursor-pointer hover:bg-muted' : ''}`}
      onClick={col ? () => handleSort(col) : extraAction}
    >
      {col ? (
        <span className="flex items-center gap-1">
          {label} <ArrowUpDown className="h-3 w-3 text-muted-foreground" />
        </span>
      ) : (
        label
      )}
    </th>
  )

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-1 flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[200px] max-w-md">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Buscar por nome, série, patrimônio, IP, hostname..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-9"
            />
          </div>
          <Select value={companyFilter} onValueChange={setCompanyFilter}>
            <SelectTrigger className="w-36">
              <SelectValue placeholder="Empresa" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todas Empresas</SelectItem>
              {companies.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {c.trade_name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={contractFilter} onValueChange={setContractFilter}>
            <SelectTrigger className="w-44" aria-label="Filtrar por contrato">
              <SelectValue placeholder="Contrato" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos Contratos</SelectItem>
              {contractsForFilter.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {formatContractLabel(c)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={deviceTypeFilter} onValueChange={setDeviceTypeFilter}>
            <SelectTrigger className="w-36">
              <SelectValue placeholder="Tipo Disp." />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos Disp.</SelectItem>
              {DEVICE_TYPES.map((t) => (
                <SelectItem key={t} value={t}>
                  {t}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={availabilityFilter} onValueChange={setAvailabilityFilter}>
            <SelectTrigger className="w-36">
              <SelectValue placeholder="Disponibilidade" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todas Disponib.</SelectItem>
              {AVAILABILITY_STATUSES.map((s) => (
                <SelectItem key={s} value={s}>
                  {s}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={hostnameFilter} onValueChange={setHostnameFilter}>
            <SelectTrigger className="w-36">
              <SelectValue placeholder="Hostname" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos Hosts</SelectItem>
              {hostnames.map((h) => (
                <SelectItem key={h} value={h}>
                  {h}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <div className="relative w-44">
            <User className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Usuário da máquina…"
              aria-label="Filtrar por usuário da máquina"
              value={machineUserFilter}
              onChange={(e) => setMachineUserFilter(e.target.value)}
              className="pl-9"
            />
          </div>
        </div>
        <div className="flex items-center gap-2">
          {canImportAssets && (
            <Button
              variant="outline"
              size="sm"
              className="border-amber-300 hover:bg-amber-50 dark:border-amber-800 dark:hover:bg-amber-950/40"
              onClick={() => setBulkImportOpen(true)}
            >
              <FileSpreadsheet className="mr-1.5 h-4 w-4 text-amber-600 dark:text-amber-400" />{' '}
              Importar em massa
            </Button>
          )}
          <Link to="/cmdb/import">
            <Button variant="outline" size="sm">
              <Upload className="mr-1.5 h-4 w-4" /> Importar CSV
            </Button>
          </Link>
          <Link to="/cmdb/assets/new">
            <Button size="sm" className="bg-amber-600 hover:bg-amber-700 text-white">
              <Plus className="mr-1.5 h-4 w-4" /> Novo Ativo
            </Button>
          </Link>
        </div>
      </div>

      <div className="flex items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">
          {filtered.length} de {equipments.length} ativos
        </p>
        <div className="flex items-center p-1 bg-muted/80 rounded-xl border border-border/70 shadow-2xs">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setViewMode('table')}
            aria-label="Visualização em tabela"
            aria-pressed={viewMode === 'table'}
            className={`h-7.5 px-3 text-xs font-bold rounded-lg transition-all ${
              viewMode === 'table'
                ? 'bg-card text-foreground shadow-xs'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <Table2 className="h-3.5 w-3.5 mr-1 text-amber-500" /> Tabela
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setViewMode('cards')}
            aria-label="Visualização em cartões"
            aria-pressed={viewMode === 'cards'}
            className={`h-7.5 px-3 text-xs font-bold rounded-lg transition-all ${
              viewMode === 'cards'
                ? 'bg-card text-foreground shadow-xs'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <LayoutGrid className="h-3.5 w-3.5 mr-1 text-amber-500" /> Cartões
          </Button>
        </div>
      </div>

      {viewMode === 'cards' ? (
        <AssetCardGrid
          assets={filtered}
          ticketCounts={ticketCounts}
          canDelete={canDeleteEquipment}
          onDelete={setDeleteTarget}
        />
      ) : (
        <div className="rounded-xl border bg-card shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs text-foreground/80">
              <thead className="bg-muted/60 border-b font-semibold text-foreground">
                <tr>
                  {cols.map((c) => (
                    <SortHeader key={c.key} col={c.key} label={c.label} />
                  ))}
                  <SortHeader col="status" label="Status Oper." />
                  <SortHeader col="availability_status" label="Disponibilidade" />
                  <SortHeader label="Chamados" />
                  <SortHeader label="Empresa" />
                  <SortHeader label="Unidade" />
                  <SortHeader col="updated" label="Atualizado" />
                  {canDeleteEquipment && <th className="p-3 text-right">Ações</th>}
                </tr>
              </thead>
              <tbody className="divide-y">
                {filtered.length === 0 ? (
                  <tr>
                    <td colSpan={18} className="p-8 text-center text-muted-foreground">
                      Nenhum ativo encontrado.
                    </td>
                  </tr>
                ) : (
                  filtered.map((e) => (
                    <tr
                      key={e.id}
                      className="cursor-pointer hover:bg-muted/50"
                      onClick={() => navigate(`/cmdb/assets/${e.id}`)}
                    >
                      <td className="p-3 font-mono">{e.hostname || '-'}</td>
                      <td className="p-3 font-medium text-foreground">{e.name}</td>
                      <td className="p-3">
                        <span className="inline-flex items-center gap-1.5">
                          {getDeviceTypeIcon(e.device_type || e.type, 'h-3 w-3 text-amber-500')}
                          {getDeviceTypeLabel(e.device_type || e.type) || '-'}
                        </span>
                      </td>
                      <td className="p-3 font-mono">{e.ip_address || '-'}</td>
                      <td className="p-3">{e.operating_system || '-'}</td>
                      <td className="p-3">{e.processor || '-'}</td>
                      <td className="p-3">{e.ram_total || '-'}</td>
                      <td className="p-3">
                        {e.storage
                          ? `${e.storage}${e.storage_type ? ` (${e.storage_type})` : ''}`
                          : '-'}
                      </td>
                      <td className="p-3">
                        <div>
                          <span>{e.owner || e.responsible_user || '-'}</span>
                          {e.expand?.department?.name && (
                            <span className="block text-[11px] text-muted-foreground">
                              {e.expand.department.name}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="p-3">{e.manufacturer || '-'}</td>
                      <td className="p-3">{e.model || '-'}</td>
                      <td className="p-3">
                        {e.contract ? formatContractLabel(contractMap.get(e.contract)) || '-' : '-'}
                      </td>
                      <td className="p-3">{e.serial_number || '-'}</td>
                      <td className="p-3">{e.patrimony_number || '-'}</td>
                      <td className="p-3">
                        <CiStatusBadge status={e.status} />
                      </td>
                      <td className="p-3">
                        <AvailabilityStatusBadge status={e.availability_status || 'Em uso'} />
                      </td>
                      <td className="p-3">
                        <span
                          className={`inline-flex items-center justify-center rounded-full px-2 py-0.5 text-xs font-medium ${(ticketCounts[e.id] || 0) > 0 ? 'bg-blue-100 text-blue-700 dark:bg-blue-500/20 dark:text-blue-300' : 'bg-muted text-muted-foreground'}`}
                        >
                          {ticketCounts[e.id] || 0}
                        </span>
                      </td>
                      <td className="p-3">{e.expand?.company?.trade_name || '-'}</td>
                      <td className="p-3">{e.expand?.unit?.name || '-'}</td>
                      <td className="p-3">{new Date(e.updated).toLocaleDateString('pt-BR')}</td>
                      {canDeleteEquipment && (
                        <td className="p-3 text-right" onClick={(evt) => evt.stopPropagation()}>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-7 w-7 p-0 text-red-600 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-950/50"
                            title="Excluir Ativo"
                            onClick={() => setDeleteTarget(e)}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <AssetBulkImportDialog
        open={bulkImportOpen}
        onOpenChange={setBulkImportOpen}
        onImportComplete={loadData}
      />

      {/* Regra 2: Diálogo de confirmação de exclusão do equipamento */}
      <AlertDialog open={!!deleteTarget} onOpenChange={(open) => !open && handleCancelDelete()}>
        <AlertDialogContent className="border-border">
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2 text-amber-600 dark:text-amber-400">
              <AlertTriangle className="h-5 w-5" />
              Confirmar Exclusão de Equipamento
            </AlertDialogTitle>
            <AlertDialogDescription className="space-y-3 pt-2 text-foreground">
              {targetLinkedUser ? (
                <div className="space-y-3">
                  <div className="p-3 rounded-lg border border-amber-500/30 bg-amber-500/10 dark:bg-amber-950/20 text-amber-800 dark:text-amber-200 text-xs space-y-1.5">
                    <p className="font-semibold text-sm">
                      Atenção: possui um usuário cadastrado para este equipamento!
                    </p>
                    <p>
                      Usuário vinculado: <strong>{targetLinkedUser}</strong>
                    </p>
                    <p className="font-medium">
                      Ao confirmar com Sim, o status do dispositivo será alterado para{' '}
                      <strong>Disponível</strong> e a ação será gravada no log de auditoria.
                    </p>
                  </div>
                  <p className="font-semibold text-sm">Deseja realmente excluir o equipamento?</p>
                </div>
              ) : (
                <div className="space-y-2 text-xs text-muted-foreground">
                  <p className="text-sm text-foreground">
                    Tem certeza que deseja excluir o equipamento{' '}
                    <strong>{deleteTarget?.name}</strong>?
                  </p>
                  <p>
                    Nenhum usuário está atualmente vinculado a este ativo. A ação será gravada no
                    log de auditoria.
                  </p>
                  <p className="font-semibold text-sm text-foreground pt-1">
                    Deseja realmente excluir o equipamento?
                  </p>
                </div>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="gap-2 sm:gap-0">
            <AlertDialogCancel
              disabled={deleting}
              onClick={handleCancelDelete}
              className="border-border hover:bg-muted font-medium"
            >
              Cancelar
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={handleConfirmDelete}
              disabled={deleting}
              className="bg-amber-600 hover:bg-amber-700 text-white font-semibold"
            >
              {deleting ? 'Excluindo...' : 'Sim'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
