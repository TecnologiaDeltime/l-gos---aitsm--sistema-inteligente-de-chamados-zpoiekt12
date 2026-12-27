/**
 * Exportação XLSX da EXCLUSÃO DE CLIENTE (pedido do usuário): antes de apagar
 * o cliente em cascata, baixa automaticamente uma planilha organizada em
 * tabelas (linhas × colunas) com:
 *  - Aba "Chamados": número, status, operador, usuário solicitante e "Aprovado"
 *    (Sim / Não — e "N/A" quando o chamado não tem fluxo de aprovação);
 *  - Aba "Equipamentos": todas as informações de cada equipamento do cliente;
 *  - Aba "Horas por Mês": total de horas CONTRATADAS × UTILIZADAS mês a mês,
 *    com os meses em COLUNAS e valores em hh:mm:ss.
 *
 * Styling segue o padrão de src/lib/hours-comparison-xlsx.ts (!cols, freeze).
 */
import pb from '@/lib/pocketbase/client'
import * as XLSX from 'xlsx'
import { formatHoursToHHMMSS } from '@/lib/duration'
import { getEquipments, type EquipmentRecord } from '@/services/equipments'
import { formatContractLabel } from '@/lib/contract-label'
import { type TicketRecord } from '@/services/tickets'
import { getContractPeriods, type ContractPeriodRecord } from '@/services/contract-periods'
import type { ApprovalRecord } from '@/services/approvals'

const MONTH_LABELS = [
  'Jan',
  'Fev',
  'Mar',
  'Abr',
  'Mai',
  'Jun',
  'Jul',
  'Ago',
  'Set',
  'Out',
  'Nov',
  'Dez',
]

function monthLabel(mk: string): string {
  const [y, m] = mk.split('-')
  const idx = Number(m) - 1
  return `${MONTH_LABELS[idx] || m}/${y}`
}

/** Horas (unidade: horas) em hh:mm:ss com sinal para negativos. */
function fmtHours(v: number): string {
  const sign = v < 0 ? '-' : ''
  return sign + formatHoursToHHMMSS(Math.abs(v || 0))
}

function fmtDate(iso?: string): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (isNaN(d.getTime())) return ''
  return d.toLocaleDateString('pt-BR')
}

interface ContractRow {
  id: string
  number?: string
  status?: string
}

function slugify(name: string): string {
  return (
    name
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .toLowerCase() || 'cliente'
  )
}

// ---------------------------------------------------------------------------
// Coleta
// ---------------------------------------------------------------------------

async function collectTickets(companyId: string): Promise<TicketRecord[]> {
  return pb.collection('tickets').getFullList<TicketRecord>({
    filter: `company = "${companyId}"`,
    sort: '-created',
    expand: 'assigned_to',
  })
}

/** Status da aprovação mais recente de cada chamado (mapa ticketId → status). */
async function collectLatestApprovals(ticketIds: string[]): Promise<Map<string, string>> {
  const map = new Map<string, string>()
  const chunkSize = 20
  for (let i = 0; i < ticketIds.length; i += chunkSize) {
    const chunk = ticketIds.slice(i, i + chunkSize)
    const filter = chunk.map((id) => `ticket = "${id}"`).join(' || ')
    let rows: ApprovalRecord[] = []
    try {
      rows = await pb.collection('approvals').getFullList<ApprovalRecord>({
        filter,
        sort: '-created',
      })
    } catch {
      continue
    }
    for (const a of rows) {
      if (!map.has(a.ticket)) map.set(a.ticket, a.status)
    }
  }
  return map
}

/** O cliente tem fluxo de aprovação configurado (company ou lista clients)? */
async function collectHasApprovalFlow(companyId: string): Promise<boolean> {
  try {
    const rows = await pb.collection('approval_configs').getFullList({
      filter: `company = "${companyId}" || clients ~ "${companyId}"`,
      sort: '-created',
    })
    return rows.length > 0
  } catch {
    return false
  }
}

// ---------------------------------------------------------------------------
// Abas
// ---------------------------------------------------------------------------

function buildTicketsSheet(
  tickets: TicketRecord[],
  approvals: Map<string, string>,
): XLSX.WorkSheet {
  const aoa: (string | number)[][] = [
    [
      'Chamado',
      'Título',
      'Status',
      'Prioridade',
      'Operador',
      'Usuário solicitante',
      'Aprovado',
      'Aberto em',
      'Horas trabalhadas',
    ],
    ...tickets.map((t) => {
      // Aprovado: Sim (Aprovado) / Não (Reprovado, Cancelado, Pendente) /
      // N/A quando o chamado não tem fluxo de aprovação.
      const approvalStatus = approvals.get(t.id)
      const approved = !approvalStatus ? 'N/A' : approvalStatus === 'Aprovado' ? 'Sim' : 'Não'
      const operator = t.expand?.assigned_to?.name || t.expand?.assigned_to?.email || '—'
      return [
        t.number || t.id,
        t.title || '',
        t.status || '',
        t.priority || '',
        operator,
        t.requester_name || '—',
        approved,
        fmtDate(t.created),
        // work_hours está em HORAS → formatar direto em hh:mm:ss.
        fmtHours(Number(t.work_hours || 0)),
      ]
    }),
  ]
  const ws = XLSX.utils.aoa_to_sheet(aoa)
  ws['!cols'] = [
    { wch: 12 },
    { wch: 44 },
    { wch: 16 },
    { wch: 12 },
    { wch: 24 },
    { wch: 26 },
    { wch: 11 },
    { wch: 12 },
    { wch: 17 },
  ]
  ws['!freeze'] = 'A2'
  return ws
}

const EQUIPMENT_COLUMNS: { header: string; get: (eq: EquipmentRecord) => string }[] = [
  { header: 'Nome', get: (eq) => eq.name || '' },
  { header: 'Tipo de dispositivo', get: (eq) => eq.device_type || eq.type || '' },
  { header: 'Hostname', get: (eq) => eq.hostname || '' },
  { header: 'Fabricante', get: (eq) => eq.manufacturer || '' },
  { header: 'Modelo', get: (eq) => eq.model || '' },
  { header: 'Número de série', get: (eq) => eq.serial_number || '' },
  { header: 'Patrimônio', get: (eq) => eq.patrimony_number || '' },
  { header: 'Endereço IP', get: (eq) => eq.ip_address || '' },
  { header: 'Sistema operacional', get: (eq) => eq.operating_system || '' },
  { header: 'Processador', get: (eq) => eq.processor || '' },
  { header: 'Núcleos', get: (eq) => eq.processor_cores || '' },
  { header: 'RAM total', get: (eq) => eq.ram_total || '' },
  { header: 'Armazenamento', get: (eq) => eq.storage || '' },
  { header: 'Tipo de armazenamento', get: (eq) => eq.storage_type || '' },
  {
    header: 'Contrato',
    get: (eq) => formatContractLabel(eq.expand?.contract, eq.expand?.company?.trade_name),
  },
  { header: 'Filial', get: (eq) => eq.expand?.unit?.name || eq.unit || '' },
  { header: 'Departamento', get: (eq) => eq.expand?.department?.name || eq.department || '' },
  { header: 'Responsável', get: (eq) => eq.responsible_user || '' },
  { header: 'Status', get: (eq) => eq.status || '' },
  { header: 'Disponibilidade', get: (eq) => eq.availability_status || '' },
  { header: 'Localização', get: (eq) => eq.location || '' },
  { header: 'Garantia até', get: (eq) => fmtDate(eq.warranty_until) },
  { header: 'Fornecedor', get: (eq) => eq.supplier || '' },
  { header: 'Data de aquisição', get: (eq) => fmtDate(eq.acquisition_date) },
  { header: 'Observações', get: (eq) => eq.notes || '' },
]

function buildEquipmentsSheet(equipments: EquipmentRecord[]): XLSX.WorkSheet {
  const aoa: (string | number)[][] = [
    EQUIPMENT_COLUMNS.map((c) => c.header),
    ...equipments.map((eq) => EQUIPMENT_COLUMNS.map((c) => c.get(eq))),
  ]
  const ws = XLSX.utils.aoa_to_sheet(aoa)
  ws['!cols'] = EQUIPMENT_COLUMNS.map((c) => ({ wch: Math.max(14, c.header.length + 4) }))
  ws['!freeze'] = 'A2'
  return ws
}

interface MonthlyBlock {
  contractLabel: string
  contracted: Map<string, number>
  used: Map<string, number>
}

function buildHoursSheet(blocks: MonthlyBlock[], monthKeys: string[]): XLSX.WorkSheet {
  const labels = monthKeys.map(monthLabel)
  const aoa: (string | number)[][] = [['Contrato', 'Métrica', ...labels, 'Total']]
  const totals = {
    contracted: new Map<string, number>(),
    used: new Map<string, number>(),
  }
  const pushRows = (label: string, contracted: Map<string, number>, used: Map<string, number>) => {
    const sumMap = (m: Map<string, number>) =>
      monthKeys.reduce((acc, mk) => acc + (m.get(mk) || 0), 0)
    aoa.push([
      label,
      'Horas contratadas',
      ...monthKeys.map((mk) => fmtHours(contracted.get(mk) || 0)),
      fmtHours(sumMap(contracted)),
    ])
    aoa.push([
      label,
      'Horas utilizadas',
      ...monthKeys.map((mk) => fmtHours(used.get(mk) || 0)),
      fmtHours(sumMap(used)),
    ])
    for (const mk of monthKeys) {
      totals.contracted.set(mk, (totals.contracted.get(mk) || 0) + (contracted.get(mk) || 0))
      totals.used.set(mk, (totals.used.get(mk) || 0) + (used.get(mk) || 0))
    }
  }
  for (const b of blocks) pushRows(b.contractLabel, b.contracted, b.used)
  if (blocks.length > 1) pushRows('TOTAL DO CLIENTE', totals.contracted, totals.used)
  if (blocks.length === 0) {
    aoa.push(['Cliente sem contratos/períodos de horas registrados'])
  }
  const ws = XLSX.utils.aoa_to_sheet(aoa)
  ws['!cols'] = [{ wch: 22 }, { wch: 18 }, ...labels.map(() => ({ wch: 14 })), { wch: 14 }]
  ws['!freeze'] = 'B2'
  return ws
}

// ---------------------------------------------------------------------------
// Entrada principal
// ---------------------------------------------------------------------------

/**
 * Coleta TODOS os dados do cliente, gera o XLSX e dispara o download.
 * Retorna o nome do arquivo gerado. Chamada ANTES do delete-cascade.
 */
export async function exportClientDeleteXlsx(
  companyId: string,
  companyName: string,
): Promise<string> {
  const [tickets, equipments, contracts] = await Promise.all([
    collectTickets(companyId),
    getEquipments({ company: companyId }).catch(() => [] as EquipmentRecord[]),
    pb
      .collection('contracts')
      .getFullList<ContractRow>({ filter: `company = "${companyId}"`, sort: '-created' })
      .catch(() => [] as ContractRow[]),
  ])

  const approvals = await collectLatestApprovals(tickets.map((t) => t.id))

  // Períodos de horas por contrato: base das horas contratadas × utilizadas.
  const blocks: MonthlyBlock[] = []
  const monthKeys = new Set<string>()
  for (const contract of contracts) {
    let periods: ContractPeriodRecord[] = []
    try {
      periods = await getContractPeriods(contract.id)
    } catch {
      periods = []
    }
    if (periods.length === 0) continue
    const contracted = new Map<string, number>()
    const used = new Map<string, number>()
    for (const p of periods) {
      const mk = (p.period_start || p.created || '').slice(0, 7)
      if (!/^\d{4}-\d{2}$/.test(mk)) continue
      monthKeys.add(mk)
      contracted.set(mk, (contracted.get(mk) || 0) + Number(p.contracted_hours || 0))
      used.set(mk, (used.get(mk) || 0) + Number(p.consumed_hours || 0))
    }
    blocks.push({ contractLabel: contract.number || contract.id, contracted, used })
  }

  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, buildTicketsSheet(tickets, approvals), 'Chamados')
  XLSX.utils.book_append_sheet(wb, buildEquipmentsSheet(equipments), 'Equipamentos')
  XLSX.utils.book_append_sheet(
    wb,
    buildHoursSheet(blocks, Array.from(monthKeys).sort()),
    'Horas por Mês',
  )

  const stamp = new Date().toISOString().slice(0, 10)
  const fileName = `exclusao-cliente-${slugify(companyName)}-${stamp}.xlsx`
  XLSX.writeFile(wb, fileName)
  return fileName
}
