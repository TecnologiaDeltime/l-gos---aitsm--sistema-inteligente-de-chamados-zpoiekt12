// Card de recursos reportados pelo agente MoonPC (rota /backend/v1/moonpc/ingest).
// Exibido no Inventário de Aparelhos para o aparelho tipo "computador".
import { Cpu, HardDrive, MemoryStick, ShieldCheck, Wifi, User, Monitor } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { InventoryDevice, formatLastSeen } from '@/services/inventory'

function MB(v?: number | null): string {
  if (v === undefined || v === null) return '—'
  if (v >= 1024) return `${(v / 1024).toFixed(1)} GB`
  return `${Math.round(v)} MB`
}

function GB(v?: number | null): string {
  if (v === undefined || v === null) return '—'
  return `${Number(v).toFixed(1)} GB`
}

function pct(used?: number | null, total?: number | null): number | null {
  if (!used || !total || total <= 0) return null
  return Math.min(100, Math.round((used / total) * 100))
}

function Row({ icon: Icon, label, value }: { icon: typeof Cpu; label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-3 py-1.5">
      <span className="flex items-center gap-2 text-sm text-muted-foreground">
        <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
        {label}
      </span>
      <span className="text-right text-sm font-medium break-all">{value || '—'}</span>
    </div>
  )
}

export default function InventoryMoonPcCard({ device }: { device: InventoryDevice }) {
  const lastSeen = device.pc_last_seen ? formatLastSeen(device.pc_last_seen) : ''
  const neverReported = !device.pc_last_seen
  // Máquina que parou de reportar (mais de 30 min) continua visível, com o
  // status relativo indicando quando foi a última comunicação.
  const stale =
    !neverReported &&
    Date.now() - new Date(device.pc_last_seen!.replace(' ', 'T')).getTime() > 30 * 60 * 1000
  const memPct = pct(device.pc_memory_used, device.pc_memory_total)
  const hdPct = pct(
    device.pc_hd_size_total && device.pc_hd_size_free
      ? device.pc_hd_size_total - device.pc_hd_size_free
      : null,
    device.pc_hd_size_total,
  )

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Monitor className="h-4 w-4" aria-hidden="true" />
          Recursos da máquina {device.pc_name ? `— ${device.pc_name}` : ''}
        </CardTitle>
        <CardDescription className="flex flex-wrap items-center gap-2">
          {neverReported ? (
            <span>Este computador ainda não foi reportado pelo agente MoonPC.</span>
          ) : (
            <>
              <Badge
                variant="outline"
                className={
                  stale
                    ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30'
                    : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30'
                }
              >
                {stale ? 'Visto por último ' : 'Online — '}
                {lastSeen}
              </Badge>
              {device.pc_agent_version && (
                <span className="text-xs text-muted-foreground">
                  Agente MoonPC v{device.pc_agent_version}
                </span>
              )}
            </>
          )}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
          <Row icon={Cpu} label="Processador" value={device.pc_processor || ''} />
          <Row icon={Monitor} label="Sistema operacional" value={device.pc_so || ''} />
          <Row icon={ShieldCheck} label="Antivírus" value={device.pc_antivirus || ''} />
          <Row icon={Wifi} label="IP de conexão" value={device.pc_connection_ip || ''} />
          <Row icon={User} label="Usuário logado" value={device.pc_logged_user || ''} />
          <Row icon={Monitor} label="Grupo de trabalho" value={device.pc_workgroup || ''} />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="rounded-lg border p-3">
            <div className="mb-1.5 flex items-center justify-between text-sm">
              <span className="flex items-center gap-2 text-muted-foreground">
                <MemoryStick className="h-4 w-4" aria-hidden="true" />
                Memória
              </span>
              <span className="font-medium">
                {MB(device.pc_memory_used)} / {MB(device.pc_memory_total)}
              </span>
            </div>
            {memPct !== null && (
              <div
                className="h-2 w-full overflow-hidden rounded-full bg-muted"
                role="progressbar"
                aria-valuenow={memPct}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label="Uso de memória"
              >
                <div className="h-full rounded-full bg-blue-500" style={{ width: `${memPct}%` }} />
              </div>
            )}
          </div>
          <div className="rounded-lg border p-3">
            <div className="mb-1.5 flex items-center justify-between text-sm">
              <span className="flex items-center gap-2 text-muted-foreground">
                <HardDrive className="h-4 w-4" aria-hidden="true" />
                Disco
              </span>
              <span className="font-medium">
                {GB(device.pc_hd_size_free)} livres / {GB(device.pc_hd_size_total)}
              </span>
            </div>
            {hdPct !== null && (
              <div
                className="h-2 w-full overflow-hidden rounded-full bg-muted"
                role="progressbar"
                aria-valuenow={hdPct}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label="Uso de disco"
              >
                <div className="h-full rounded-full bg-amber-500" style={{ width: `${hdPct}%` }} />
              </div>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  )
}
