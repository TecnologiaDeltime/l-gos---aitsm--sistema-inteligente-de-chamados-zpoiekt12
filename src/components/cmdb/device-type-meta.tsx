import {
  Monitor,
  Speaker,
  Mic,
  Projector,
  Video,
  Cpu,
  MonitorSmartphone,
  Server,
  HardDrive,
  Network,
  Printer,
  Router,
  ShieldCheck,
} from 'lucide-react'

/**
 * Ícone e rótulo de exibição por tipo de dispositivo (coleção `equipments`, campo `device_type`).
 * Todos os ícones herdam a cor do texto/pai (tokens do tema) — nunca cores fixas.
 */
const DEVICE_TYPE_META: Record<string, { icon: typeof Monitor; label: string }> = {
  televisão: { icon: Monitor, label: 'Televisão' },
  televisao: { icon: Monitor, label: 'Televisão' },
  'caixa de som': { icon: Speaker, label: 'Caixa de Som' },
  microfone: { icon: Mic, label: 'Microfone' },
  projetor: { icon: Projector, label: 'Projetor' },
  'equipamento de videoconferência': { icon: Video, label: 'Equipamento de Videoconferência' },
  'equipamento de videoconferencia': { icon: Video, label: 'Equipamento de Videoconferência' },
  servidor: { icon: Server, label: 'Servidor' },
  desktop: { icon: Cpu, label: 'Desktop' },
  notebook: { icon: MonitorSmartphone, label: 'Notebook' },
  switch: { icon: Network, label: 'Switch' },
  roteador: { icon: Router, label: 'Roteador' },
  firewall: { icon: ShieldCheck, label: 'Firewall' },
  impressora: { icon: Printer, label: 'Impressora' },
  storage: { icon: HardDrive, label: 'Storage' },
  'servidor de rack': { icon: Server, label: 'Servidor de Rack' },
  'servidor blade': { icon: Server, label: 'Servidor Blade' },
  'dispositivo de rede': { icon: Network, label: 'Dispositivo de Rede' },
}

export function getDeviceTypeMeta(deviceType?: string) {
  if (!deviceType) return undefined
  return DEVICE_TYPE_META[deviceType.trim().toLowerCase()]
}

export function getDeviceTypeIcon(deviceType?: string, className = 'h-3 w-3') {
  const meta = getDeviceTypeMeta(deviceType)
  if (!meta) return null
  const Icon = meta.icon
  return <Icon className={`${className} shrink-0`} aria-hidden="true" />
}

export function getDeviceTypeLabel(deviceType?: string) {
  if (!deviceType) return ''
  return getDeviceTypeMeta(deviceType)?.label ?? deviceType
}

/** Tipos de audiovisual para a seção dedicada no Dashboard CMDB. */
export const AV_DEVICE_TYPES = [
  'Televisão',
  'Caixa de Som',
  'Microfone',
  'Projetor',
  'Equipamento de Videoconferência',
]

export function isAvDevice(deviceType?: string) {
  if (!deviceType) return false
  return AV_DEVICE_TYPES.includes(getDeviceTypeLabel(deviceType))
}
