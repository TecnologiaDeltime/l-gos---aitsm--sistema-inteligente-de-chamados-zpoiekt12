import pb from '@/lib/pocketbase/client'

export interface ContractRecord {
  id: string
  company: string
  number: string
  type: string
  status: string
  start_date?: string
  end_date?: string
  monthly_hours?: number
  accumulative_hours?: boolean
  overtime_hour_value?: number
  monthly_hour_limit?: number
  service_hours_start?: string
  service_hours_end?: string
  service_days?: string
  on_duty_coverage?: boolean
  sla_response_time?: number
  sla_solution_time?: number
  sla_update_time?: number
  sla_field_service_time?: number
  priorities_available?: string[]
  included_services?: string
  excluded_services?: string
  overtime_policy?: string
  travel_policy?: string
  technical_visit_policy?: string
  notes?: string
  hours_level1?: number | null
  hours_level2?: number | null
  hours_level3?: number | null
  hours_consultoria?: number | null
  hours_backoffice?: number | null
  hours_administrativo?: number | null
  // Acordos de atendimento personalizados cadastrados pelo usuário.
  // Cada item: { slug, name, hours, active }
  custom_agreements?: CustomAgreementEntry[] | null
  // Chaves (ContractHoursLevel.key) dos 6 acordos de atendimento base que o
  // usuário removeu do formulário de contrato. Permite ocultá-los sem excluir
  // as colunas físicas, mantendo compatibilidade com relatórios e dados antigos.
  removed_levels?: string[] | null
  // Chaves (ContractHoursLevel.key) dos acordos de atendimento base que
  // compõem este contrato. Um contrato pode abranger MÚLTIPLOS níveis.
  // Contratos antigos (sem o campo) herdam os níveis com horas > 0.
  service_levels?: string[] | null
  created: string
  updated: string
  expand?: any
}

export interface CustomAgreementEntry {
  slug: string
  name: string
  // Hours é armazenado no banco como number (horas fracionadas), mas nos
  // formulários de contrato pode ser manipulado como string no formato
  // HH:MM:SS durante a edição. Por isso aceita string | number | null.
  hours: number | string | null
  active: boolean
}

export const CONTRACT_TYPES = [
  'Pacote Mensal',
  'Por Chamado',
  'Ilimitado',
  'Pacote de Horas',
  'Projeto',
  'Sustentação Mensal',
  'Atendimento Avulso',
  'Híbrido',
]

export const CONTRACT_STATUSES = ['Ativo', 'Inativo', 'Expirado', 'Cancelado']

/**
 * Um contrato só conta horas contratadas (períodos consumíveis) quando está
 * "Ativo". "Inativo" (e Expirado/Cancelado) sai do total de horas a consumir,
 * sem apagar o histórico do contrato.
 */
export const isContractActive = (c: Pick<ContractRecord, 'status'>): boolean =>
  (c.status || 'Ativo') === 'Ativo'

export const SERVICE_DAYS = ['Seg-Sex', 'Seg-Sáb', 'Todos', 'Personalizado']

export const PRIORITY_OPTIONS = ['Crítica', 'Alta', 'Média', 'Baixa']

export interface ContractHoursLevel {
  key:
    | 'hours_level1'
    | 'hours_level2'
    | 'hours_level3'
    | 'hours_consultoria'
    | 'hours_backoffice'
    | 'hours_administrativo'
  label: string
}

export const CONTRACT_HOURS_LEVELS: ContractHoursLevel[] = [
  { key: 'hours_level1', label: 'Nível 1' },
  { key: 'hours_level2', label: 'Nível 2' },
  { key: 'hours_level3', label: 'Nível 3' },
  { key: 'hours_consultoria', label: 'Consultoria' },
  { key: 'hours_backoffice', label: 'Backoffice' },
  { key: 'hours_administrativo', label: 'Administrativo' },
]

/**
 * Mapeia o rótulo de nível de atendimento (usado no campo `level` das filas)
 * para a chave de horas do contrato correspondente.
 * Ex.: "Nível 1" → "hours_level1", "Consultoria" → "hours_consultoria".
 */
export const QUEUE_LEVEL_TO_HOURS_KEY: Record<string, ContractHoursLevel['key']> = {
  'Nível 1': 'hours_level1',
  'Nível 2': 'hours_level2',
  'Nível 3': 'hours_level3',
  Consultoria: 'hours_consultoria',
  // Backoffice é SUBÁREA do Nível 1 (fila de escopo interno): o consumo da
  // equipe Backoffice debita do bloco de horas do Nível 1 do contrato,
  // não de um bloco próprio.
  Backoffice: 'hours_level1',
  Administrativo: 'hours_administrativo',
}

/**
 * Retorna as chaves dos níveis de atendimento selecionados no contrato.
 * - Contratos novos: usa o campo `service_levels` (lista explícita).
 * - Contratos antigos (campo vazio): deriva dos acordos base com horas > 0,
 *   preservando o comportamento de contratos com um único nível.
 */
export const getContractServiceLevelKeys = (
  c: Pick<ContractRecord, 'service_levels'> & Record<string, any>,
): ContractHoursLevel['key'][] => {
  const explicit = Array.isArray(c.service_levels)
    ? c.service_levels.filter((k: string) =>
        CONTRACT_HOURS_LEVELS.some((l) => l.key === (k as ContractHoursLevel['key'])),
      )
    : []
  if (explicit.length > 0) return explicit as ContractHoursLevel['key'][]
  return CONTRACT_HOURS_LEVELS.filter((l) => Number(c[l.key]) > 0).map((l) => l.key)
}

// Gera um slug estável a partir do nome do acordo (sem acentos, espaços → _).
export const slugifyAgreement = (name: string): string =>
  name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .toLowerCase()

// Cria um slug único que não colide com os existentes.
export const uniqueAgreementSlug = (name: string, existing: { slug: string }[]): string => {
  const base = slugifyAgreement(name) || 'acordo'
  let slug = base
  let n = 2
  while (existing.some((a) => a.slug === slug)) {
    slug = `${base}_${n}`
    n += 1
  }
  return slug
}

export const getContracts = (filter?: string) =>
  pb
    .collection('contracts')
    .getFullList<ContractRecord>({ filter, sort: '-created', expand: 'company' })

export const getContract = (id: string) =>
  pb.collection('contracts').getOne<ContractRecord>(id, { expand: 'company' })

export const createContract = (data: Partial<ContractRecord>) =>
  pb.collection('contracts').create<ContractRecord>(data)

export const updateContract = (id: string, data: Partial<ContractRecord>) =>
  pb.collection('contracts').update<ContractRecord>(id, data)

export const deleteContract = (id: string) => pb.collection('contracts').delete(id)

/**
 * Exclusão de contrato com checagem de vínculos no servidor
 * (A0_contract_delete → /backend/v1/contracts/{id}/delete-with-check).
 * - 200: excluído (com backup e auditoria server-side).
 * - 409: bloqueado por vínculos (chamados/lançamentos de horas) — a mensagem
 *   do servidor já sugere inativar o contrato em vez de excluir.
 * - 403: sem permissão 'contracts_delete'.
 */
export interface DeleteContractResult {
  success: boolean
  blocked?: boolean
  error?: string
}

export const deleteContractWithCheck = async (id: string): Promise<DeleteContractResult> => {
  try {
    await pb.send('/backend/v1/contracts/' + id + '/delete-with-check', { method: 'DELETE' })
    return { success: true }
  } catch (err: any) {
    // ClientResponseError (SDK 0.26): o corpo JSON da resposta vem em
    // err.response (não em err.response.data) — era daí que saía a mensagem
    // genérica em vez do motivo real devolvido pelo hook.
    const data = err?.response?.data ?? err?.response ?? err?.data
    const rawMessage =
      data?.error || (typeof data === 'string' && data !== '{}' ? data : '') || err?.message || ''
    const message =
      rawMessage ||
      (err?.status === 403
        ? 'Você não tem permissão para excluir contratos.'
        : 'Não foi possível excluir o contrato. Tente novamente.')
    return { success: false, blocked: data?.blocked === true, error: message }
  }
}

export const getActiveContracts = () =>
  pb.collection('contracts').getFullList<ContractRecord>({
    filter: 'status = "Ativo"',
    sort: '-created',
    expand: 'company',
  })

export const getContractTickets = (contractId: string) =>
  pb.collection('tickets').getFullList({
    filter: `contract = "${contractId}"`,
    sort: '-created',
    expand: 'assigned_to,company',
  })
