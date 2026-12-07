import pb from '@/lib/pocketbase/client'

export interface CompanyRecord {
  id: string
  code: string
  legal_name: string
  trade_name: string
  document: string
  phone?: string
  email?: string
  address_street?: string
  address_number?: string
  address_neighborhood?: string
  address_city?: string
  address_state?: string
  address_zipcode?: string
  address_complement?: string
  site?: string
  status?: string
  notes?: string
  sla_response_minutes?: number
  sla_solution_minutes?: number
  created: string
  updated: string
}

export const getCompanies = (filter?: string) =>
  pb.collection('companies').getFullList<CompanyRecord>({ filter, sort: 'trade_name' })

/**
 * Empresas elegíveis para seleção/filtros: somente clientes ATIVOS. Clientes
 * inativos somem das listas de escolha (contrato, filtros de relatório),
 * mas o histórico deles não é apagado.
 */
export const getActiveCompanies = () =>
  pb.collection('companies').getFullList<CompanyRecord>({
    filter: 'status = "Ativo"',
    sort: 'trade_name',
  })

export const getCompany = (id: string) => pb.collection('companies').getOne<CompanyRecord>(id)

export const createCompany = (data: Partial<CompanyRecord>) =>
  pb.collection('companies').create<CompanyRecord>(data)

export const updateCompany = (id: string, data: Partial<CompanyRecord>) =>
  pb.collection('companies').update<CompanyRecord>(id, data)

export const deleteCompany = (id: string) => pb.collection('companies').delete(id)

export const deleteCompanyCascade = (id: string) =>
  pb.send(`/backend/v1/clients/${id}/delete-cascade`, { method: 'DELETE' })

export const getCompanyUnits = (companyId: string) =>
  pb.collection('company_units').getFullList({ filter: `company = "${companyId}"` })

export const getCompanyDepartments = (companyId: string) =>
  pb.collection('company_departments').getFullList<CompanyDepartmentRecord>({
    filter: `company = "${companyId}"`,
    sort: 'name',
  })

export const getAllDepartments = () =>
  pb.collection('company_departments').getFullList<CompanyDepartmentRecord>({
    sort: 'name',
  })

export interface CompanyDepartmentRecord {
  id: string
  company: string
  unit?: string
  name: string
  parent?: string
  created: string
  updated: string
}

export const createCompanyDepartment = (data: {
  company: string
  name: string
  unit?: string
  parent?: string
}) => pb.collection('company_departments').create<CompanyDepartmentRecord>(data)

export const updateCompanyDepartment = (
  id: string,
  data: Partial<{ name: string; unit?: string; parent?: string }>,
) => pb.collection('company_departments').update<CompanyDepartmentRecord>(id, data)

export const deleteCompanyDepartment = (id: string) =>
  pb.collection('company_departments').delete(id)

// Desde a migração 0570, a escrita em `audit_logs` é exclusiva de superusuários:
// o hook servidor A0_audit_log_system grava automaticamente a auditoria de cada
// coleção monitorada (audit_settings). Chamadas diretas do cliente retornam 403
// ("Only superusers") e quebram o fluxo de salvar — por isso esta função virou
// no-op: assinatura mantida por compatibilidade com os chamadores existentes.
export const createCompanyAuditLog = async (_data: {
  user: string
  action: string
  entity_type: string
  entity_id: string
  description?: string
  old_values?: Record<string, unknown>
  new_values?: Record<string, unknown>
}): Promise<{ id: string }> => ({ id: '' })
