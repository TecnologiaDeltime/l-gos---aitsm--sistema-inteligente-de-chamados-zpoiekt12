import { Link, useNavigate } from 'react-router-dom'
import {
  Building2,
  ChevronRight,
  Cpu,
  HardDrive,
  MapPin,
  MemoryStick,
  MonitorSmartphone,
  Network,
  Tag,
  Ticket,
  Trash2,
  User,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { CiStatusBadge } from '@/components/CiStatusBadge'
import { AvailabilityStatusBadge } from '@/components/AvailabilityStatusBadge'
import { getDeviceTypeIcon, getDeviceTypeLabel } from '@/components/cmdb/device-type-meta'
import type { EquipmentRecord } from '@/services/equipments'
import { formatContractLabel } from '@/lib/contract-label'

interface AssetCardGridProps {
  assets: EquipmentRecord[]
  ticketCounts: Record<string, number>
  canDelete: boolean
  onDelete: (target: EquipmentRecord) => void
}

function SpecRow({
  icon,
  label,
  value,
  mono,
}: {
  icon: React.ReactNode
  label: string
  value: string
  mono?: boolean
}) {
  if (!value) return null
  return (
    <div className="flex items-center justify-between gap-2 text-muted-foreground">
      <span className="flex items-center gap-1 shrink-0">
        {icon} {label}:
      </span>
      <span
        className={`text-foreground truncate max-w-[170px] ${mono ? 'font-mono select-all' : 'font-medium'}`}
      >
        {value}
      </span>
    </div>
  )
}

export function AssetCardGrid({ assets, ticketCounts, canDelete, onDelete }: AssetCardGridProps) {
  const navigate = useNavigate()

  if (assets.length === 0) {
    return (
      <div className="rounded-xl border bg-card shadow-sm p-8 text-center text-sm text-muted-foreground">
        Nenhum ativo encontrado.
      </div>
    )
  }

  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
      {assets.map((e) => {
        const owner = e.owner || e.responsible_user || ''
        const deptName = e.expand?.department?.name
        const count = ticketCounts[e.id] || 0

        return (
          <Card
            key={e.id}
            className="bg-card flex flex-col justify-between gap-0 border hover:border-amber-500/50 hover:shadow-sm transition-all group"
          >
            <CardHeader className="p-4 pb-2 space-y-1.5">
              <div className="flex items-start justify-between gap-2">
                <Badge variant="secondary" className="text-[11px] font-medium max-w-[60%]">
                  {getDeviceTypeIcon(e.device_type || e.type, 'mr-1 h-3 w-3 text-amber-500') ?? (
                    <MonitorSmartphone className="mr-1 h-3 w-3 text-amber-500" />
                  )}
                  <span className="truncate">
                    {getDeviceTypeLabel(e.device_type || e.type) || 'Equipamento'}
                  </span>
                </Badge>
                <div className="flex flex-wrap items-center justify-end gap-1">
                  <CiStatusBadge status={e.status} />
                  <AvailabilityStatusBadge status={e.availability_status || 'Em uso'} />
                </div>
              </div>

              <Link
                to={`/cmdb/assets/${e.id}`}
                className="block text-sm font-bold text-foreground line-clamp-1 hover:text-amber-600 dark:hover:text-amber-400 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"
                title={`Abrir ficha de ${e.name}`}
              >
                {e.name}
              </Link>
              <p className="text-[11px] text-muted-foreground truncate">
                {[e.manufacturer, e.model].filter(Boolean).join(' • ') ||
                  'Marca/Modelo não informados'}
                {e.hostname ? ` • ${e.hostname}` : ''}
              </p>
            </CardHeader>

            <CardContent
              className="p-4 pt-1 cursor-pointer"
              onClick={() => navigate(`/cmdb/assets/${e.id}`)}
              role="presentation"
            >
              <div className="space-y-1.5 text-[11px] pt-2 border-t border-border/50">
                <SpecRow
                  icon={<Network className="h-3 w-3 text-amber-500 shrink-0" />}
                  label="IP"
                  value={e.ip_address || ''}
                  mono
                />
                <SpecRow
                  icon={<Cpu className="h-3 w-3 text-amber-500 shrink-0" />}
                  label="SO"
                  value={e.operating_system || ''}
                />
                <SpecRow
                  icon={<Cpu className="h-3 w-3 text-amber-500 shrink-0" />}
                  label="CPU"
                  value={e.processor || ''}
                />
                <SpecRow
                  icon={<MemoryStick className="h-3 w-3 text-amber-500 shrink-0" />}
                  label="RAM"
                  value={e.ram_total || ''}
                />
                <SpecRow
                  icon={<HardDrive className="h-3 w-3 text-amber-500 shrink-0" />}
                  label="Armazen."
                  value={
                    e.storage ? `${e.storage}${e.storage_type ? ` (${e.storage_type})` : ''}` : ''
                  }
                />
                <SpecRow
                  icon={<User className="h-3 w-3 text-amber-500 shrink-0" />}
                  label="Dono"
                  value={owner ? (deptName ? `${owner} — ${deptName}` : owner) : ''}
                />
                <SpecRow
                  icon={<Building2 className="h-3 w-3 text-muted-foreground shrink-0" />}
                  label="Empresa"
                  value={e.expand?.company?.trade_name || ''}
                />
                <SpecRow
                  icon={<Building2 className="h-3 w-3 text-amber-500 shrink-0" />}
                  label="Contrato"
                  value={
                    e.contract
                      ? formatContractLabel(e.expand?.contract, e.expand?.company?.trade_name)
                      : ''
                  }
                />
                <SpecRow
                  icon={<MapPin className="h-3 w-3 text-muted-foreground shrink-0" />}
                  label="Unidade"
                  value={e.expand?.unit?.name || e.location || ''}
                />
                <SpecRow
                  icon={<Tag className="h-3 w-3 text-muted-foreground shrink-0" />}
                  label="Patrimônio"
                  value={e.patrimony_number || ''}
                  mono
                />
                <div className="flex items-center justify-between text-muted-foreground">
                  <span className="flex items-center gap-1">
                    <Ticket className="h-3 w-3 text-amber-500 shrink-0" /> Chamados:
                  </span>
                  <span
                    className={`inline-flex items-center justify-center rounded-full px-2 py-0.5 text-[10px] font-medium ${count > 0 ? 'bg-blue-100 text-blue-700 dark:bg-blue-500/20 dark:text-blue-300' : 'bg-slate-100 text-slate-400 dark:bg-slate-800'}`}
                  >
                    {count}
                  </span>
                </div>
              </div>

              <div className="pt-2 mt-2 border-t border-border/40 flex items-center justify-between text-[11px] text-muted-foreground">
                <span className="text-[10px]">
                  Atualizado em {new Date(e.updated).toLocaleDateString('pt-BR')}
                </span>
                <span className="flex items-center gap-1">
                  {canDelete && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-7 w-7 p-0 text-red-600 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-950/50"
                      aria-label={`Excluir ativo ${e.name}`}
                      title="Excluir Ativo"
                      onClick={(evt) => {
                        evt.stopPropagation()
                        onDelete(e)
                      }}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  )}
                  <Link
                    to={`/cmdb/assets/${e.id}`}
                    className="text-amber-600 dark:text-amber-400 font-semibold flex items-center gap-0.5 hover:underline"
                  >
                    Detalhes <ChevronRight className="h-3.5 w-3.5" />
                  </Link>
                </span>
              </div>
            </CardContent>
          </Card>
        )
      })}
    </div>
  )
}
