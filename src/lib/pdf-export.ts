import type { ContractRecord } from '@/services/contracts'
import { CONTRACT_HOURS_LEVELS, getContractServiceLevelKeys } from '@/services/contracts'
import { formatMinutes, formatHours } from '@/lib/duration'

function fmt(value: any, fallback = 'N/A'): string {
  if (value === null || value === undefined || value === '') return fallback
  return String(value)
}

function fmtDate(value?: string): string {
  if (!value) return 'N/A'
  return new Date(value).toLocaleDateString('pt-BR')
}

function fmtArray(value: any): string {
  if (!value || (Array.isArray(value) && value.length === 0)) return 'N/A'
  if (Array.isArray(value)) return value.join(', ')
  return String(value)
}

export function exportContractPdf(contract: ContractRecord, userName: string, logoUrl?: string) {
  const company = contract.expand?.company
  const now = new Date().toLocaleString('pt-BR')

  // Distribuição de horas contratadas por acordo/nível de atendimento.
  // Mesma regra do painel (ContractView): níveis base selecionados no
  // contrato (ou, em contratos antigos, os não removidos com horas) +
  // acordos personalizados ativos. Níveis com 0h sem seleção ficam de fora.
  const removedLevels = contract.removed_levels ?? []
  const selectedLevelKeys = getContractServiceLevelKeys(contract)
  const distributionRows = [
    ...CONTRACT_HOURS_LEVELS.filter((lvl) =>
      selectedLevelKeys.length > 0
        ? selectedLevelKeys.includes(lvl.key)
        : !removedLevels.includes(lvl.key),
    ).map((lvl) => ({ label: lvl.label, hours: Number(contract[lvl.key]) || 0 })),
    ...(contract.custom_agreements ?? [])
      .filter((a) => a.active)
      .map((a) => ({ label: a.name, hours: Number(a.hours) || 0 })),
  ]
  const distributionTotal = distributionRows.reduce((acc, r) => acc + (Number(r.hours) || 0), 0)
  const logoHeader = logoUrl
    ? `<div style="margin-bottom:16px;text-align:left"><img src="${logoUrl}" alt="Logotipo da Empresa" style="max-height:48px;max-width:240px;object-fit:contain" /></div>`
    : `<div style="margin-bottom:16px;display:flex;align-items:center;gap:8px"><span style="font-size:16px;font-weight:800;color:#17181c;background:#fef3c7;border:1px solid #f59e0b;padding:4px 10px;border-radius:6px;font-family:sans-serif">Lógos AITSM</span></div>`
  const html = `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8">
<title>Contrato ${contract.number}</title>
<style>body{font-family:Arial,sans-serif;margin:40px;color:#1F2126}
h1{font-size:20px;color:#D97706;border-bottom:2px solid #D97706;padding-bottom:8px}
h2{font-size:14px;color:#4A4C55;margin-top:24px;border-bottom:1px solid #DFDBD4;padding-bottom:4px}
table{width:100%;border-collapse:collapse;margin-top:8px}
td{padding:4px 8px;font-size:12px;vertical-align:top}
td:first-child{font-weight:bold;width:35%;color:#6E5B4F}
.footer{margin-top:40px;padding-top:12px;border-top:1px solid #DFDBD4;font-size:10px;color:#A7A9B0}
@media print{body{margin:20px}}</style></head><body>
${logoHeader}
<h1>Contrato de Serviços - ${fmt(contract.number)}</h1>
<h2>1. Dados do Contrato</h2><table>
<tr><td>Empresa (Razão Social)</td><td>${fmt(company?.legal_name)}</td></tr>
<tr><td>Nome Fantasia</td><td>${fmt(company?.trade_name)}</td></tr>
<tr><td>Número do Contrato</td><td>${fmt(contract.number)}</td></tr>
<tr><td>Data de Início</td><td>${fmtDate(contract.start_date)}</td></tr>
<tr><td>Data de Término</td><td>${fmtDate(contract.end_date)}</td></tr>
<tr><td>Status</td><td>${fmt(contract.status)}</td></tr>
<tr><td>Tipo</td><td>${fmt(contract.type)}</td></tr></table>
${
  distributionRows.length > 0
    ? `<h2>2. Distribuição de Horas por Nível de Atendimento</h2>
<table>
<tr><td colspan="2" style="font-weight:normal;font-size:11px;color:#6E5B4F;padding-bottom:8px">Franquia de horas contratada distribuída por acordo/nível de atendimento deste contrato${contract.monthly_hours ? ` (total mensal de ${formatHours(Number(contract.monthly_hours) || 0)})` : ''}.</td></tr>
${distributionRows
  .map((row) => `<tr><td>${row.label}</td><td>${formatHours(Number(row.hours) || 0)}</td></tr>`)
  .join('')}
<tr><td>Total Contratado (soma dos níveis)</td><td>${formatHours(distributionTotal)}</td></tr>
</table>`
    : ''
}
<h2>3. Horários e SLAs</h2><table>
<tr><td>Horário de Atendimento</td><td>${fmt(contract.service_hours_start)} - ${fmt(contract.service_hours_end)}</td></tr>
<tr><td>Dias de Serviço</td><td>${fmt(contract.service_days)}</td></tr>
<tr><td>SLA Resposta</td><td>${formatMinutes(Number(contract.sla_response_time) || 0)}</td></tr>
<tr><td>SLA Solução</td><td>${formatMinutes(Number(contract.sla_solution_time) || 0)}</td></tr>
<tr><td>SLA Atualização</td><td>${formatMinutes(Number(contract.sla_update_time) || 0)}</td></tr>
<tr><td>SLA Presencial</td><td>${formatMinutes(Number(contract.sla_field_service_time) || 0)}</td></tr>
<tr><td>Prioridades Disponíveis</td><td>${fmtArray(contract.priorities_available)}</td></tr></table>
<h2>4. Escopo</h2><table>
<tr><td>Serviços Incluídos</td><td>${fmt(contract.included_services)}</td></tr>
<tr><td>Serviços Excluídos</td><td>${fmt(contract.excluded_services)}</td></tr></table>
<h2>5. Políticas</h2><table>
<tr><td>Política de Hora Extra</td><td>${fmt(contract.overtime_policy)}</td></tr>
<tr><td>Política de Viagem</td><td>${fmt(contract.travel_policy)}</td></tr>
<tr><td>Política de Visita Técnica</td><td>${fmt(contract.technical_visit_policy)}</td></tr></table>
<h2>6. Observações</h2><table>
<tr><td>Observações</td><td>${fmt(contract.notes)}</td></tr></table>
<div class="footer">Gerado em ${now} por ${fmt(userName)} • Lógos AITSM</div>
</body></html>`

  const iframe = document.createElement('iframe')
  iframe.style.position = 'fixed'
  iframe.style.left = '-9999px'
  iframe.style.top = '0'
  iframe.style.width = '800px'
  iframe.style.height = '600px'
  document.body.appendChild(iframe)
  const doc = iframe.contentWindow?.document
  if (doc) {
    doc.open()
    doc.write(html)
    doc.close()
    iframe.contentWindow?.focus()
    setTimeout(() => {
      iframe.contentWindow?.print()
      setTimeout(() => document.body.removeChild(iframe), 500)
    }, 250)
  }
}
