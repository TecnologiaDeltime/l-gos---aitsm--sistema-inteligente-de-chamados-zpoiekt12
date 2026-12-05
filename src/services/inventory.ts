// Serviço do Inventário de Aparelhos — via pb.send no hook backend A0_inventory.js.
// Padrão do projeto: NUNCA fetch relativo '/backend/...', sempre pb.send('/backend/v1/...').
import pb from '@/lib/pocketbase/client'

export type InventoryDeviceType = 'celular' | 'camera' | 'computador'
export type InventoryDeviceStatus = 'disponivel' | 'em_uso' | 'manutencao' | 'desativado'
export type InventoryDeviceCondition = 'novo' | 'uso' | ''

export interface InventoryDevice {
  id: string
  device_type: InventoryDeviceType
  brand: string
  model: string
  serial_number: string
  phone_number: string
  condition: InventoryDeviceCondition
  status: InventoryDeviceStatus
  assigned_to: string
  assigned_to_name: string
  notes: string
  created: string
  updated: string
  // Leituras reportadas pelo agente MoonPC (rota /backend/v1/moonpc/ingest)
  pc_mac_address?: string
  pc_name?: string
  pc_processor?: string
  pc_workgroup?: string
  pc_so?: string
  pc_antivirus?: string
  pc_memory_total?: number | null
  pc_memory_used?: number | null
  pc_hd_size_total?: number | null
  pc_hd_size_free?: number | null
  pc_connection_ip?: string
  pc_logged_user?: string
  pc_boot?: string
  pc_agent_version?: string
  pc_last_seen?: string
}

// Texto relativo ("há 5 minutos") a partir do datetime do PocketBase
// ("2026-12-04 16:18:00.719Z" — espaço em vez de "T", ver migração 0580).
export function formatLastSeen(value?: string | null): string {
  if (!value) return ''
  const iso = value.includes('T') ? value : value.replace(' ', 'T')
  const then = new Date(iso).getTime()
  if (isNaN(then)) return ''
  const diff = Date.now() - then
  if (diff < 0) return 'agora mesmo'
  const min = Math.floor(diff / 60000)
  if (min < 1) return 'agora mesmo'
  if (min < 60) return `há ${min} minuto${min === 1 ? '' : 's'}`
  const hours = Math.floor(min / 60)
  if (hours < 24) return `há ${hours} hora${hours === 1 ? '' : 's'}`
  const days = Math.floor(hours / 24)
  if (days < 30) return `há ${days} dia${days === 1 ? '' : 's'}`
  const months = Math.floor(days / 30)
  return `há ${months} mês${months === 1 ? '' : 'es'}`
}

export interface InventoryDevicePayload {
  device_type: InventoryDeviceType
  brand: string
  model: string
  serial_number?: string
  phone_number?: string
  condition?: InventoryDeviceCondition
  status?: InventoryDeviceStatus
  assigned_to?: string
  notes?: string
}

interface ListResponse {
  devices: InventoryDevice[]
}

interface MutationResponse {
  success: boolean
  id?: string
  status?: string
  error?: string
}

export async function listInventoryDevices(
  params: {
    type?: InventoryDeviceType | ''
    status?: InventoryDeviceStatus | ''
    includeInactive?: boolean
  } = {},
): Promise<InventoryDevice[]> {
  const query: Record<string, string> = {}
  if (params.type) query.type = params.type
  if (params.status) {
    query.status = params.status
  } else if (params.includeInactive) {
    // Consulta explícita: sem filtro de status e sem ocultar desativados
    query.all = '1'
  }
  const res = await pb.send<ListResponse>('/backend/v1/inventory/devices', {
    method: 'GET',
    query,
  })
  return res?.devices || []
}

export async function createInventoryDevice(
  payload: InventoryDevicePayload,
): Promise<InventoryDevice> {
  const res = await pb.send<MutationResponse>('/backend/v1/inventory/devices', {
    method: 'POST',
    body: payload,
  })
  if (!res?.success) throw new Error(res?.error || 'Erro ao cadastrar aparelho')
  return {
    id: res.id || '',
    device_type: payload.device_type,
    brand: payload.brand,
    model: payload.model,
    serial_number: payload.serial_number || '',
    phone_number: payload.phone_number || '',
    condition: payload.condition || 'uso',
    status: payload.status || 'disponivel',
    assigned_to: payload.assigned_to || '',
    assigned_to_name: '',
    notes: payload.notes || '',
    created: '',
    updated: '',
  }
}

export async function updateInventoryDevice(
  id: string,
  payload: Partial<InventoryDevicePayload>,
): Promise<void> {
  const res = await pb.send<MutationResponse>(`/backend/v1/inventory/devices/${id}`, {
    method: 'PUT',
    body: payload,
  })
  if (!res?.success) throw new Error(res?.error || 'Erro ao atualizar aparelho')
}

// Reativar = voltar ao status informado (padrão 'disponivel') via update normal.
export async function activateInventoryDevice(
  id: string,
  payload: { status?: InventoryDeviceStatus } = {},
): Promise<void> {
  await updateInventoryDevice(id, { status: payload.status || 'disponivel' })
}

export async function deactivateInventoryDevice(id: string): Promise<void> {
  const res = await pb.send<MutationResponse>(`/backend/v1/inventory/devices/${id}/deactivate`, {
    method: 'PUT',
    body: {},
  })
  if (!res?.success) throw new Error(res?.error || 'Erro ao desativar aparelho')
}

// ---- Histórico de movimentação ----

export type InventoryMovementType =
  | 'cadastrado'
  | 'atribuido'
  | 'devolvido'
  | 'manutencao'
  | 'editado'
  | 'desativado'
  | 'reativado'
  | 'manual'

export interface InventoryMovement {
  id: string
  movement_type: InventoryMovementType
  description: string
  performed_by_name: string
  previous_owner_name: string
  new_owner_name: string
  created: string
}

interface MovementsResponse {
  movements: InventoryMovement[]
}

// Linha do tempo do aparelho (mais recente primeiro) — inventario_consultar.
export async function listInventoryMovements(id: string): Promise<InventoryMovement[]> {
  const res = await pb.send<MovementsResponse>(`/backend/v1/inventory/devices/${id}/movements`, {
    method: 'GET',
  })
  return res?.movements || []
}

// Tipos de movimentação manual com efeito no aparelho:
// atribuido (troca responsável), devolvido (limpa), manutencao (status), editado/manual (só registro).
export async function addInventoryMovement(
  id: string,
  payload: { movement_type: InventoryMovementType; description: string; new_owner?: string },
): Promise<void> {
  const res = await pb.send<MutationResponse>(`/backend/v1/inventory/devices/${id}/movements`, {
    method: 'POST',
    body: payload,
  })
  if (!res?.success) throw new Error(res?.error || 'Erro ao registrar movimentação')
}
