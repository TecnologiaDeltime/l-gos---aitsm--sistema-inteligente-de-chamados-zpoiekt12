import pb from '@/lib/pocketbase/client'

export interface ChangeNormalTemplateRecord {
  id: string
  name: string
  change_type?: string
  description?: string
  procedure?: string
  checklist?: string
  default_priority?: string
  default_impact?: string
  default_urgency?: string
  default_risk_level?: string
  rollback_procedure?: string
  validation_criteria?: string
  sla_minutes?: number
  reference_code?: string
  reference_name?: string
  active?: boolean
  created: string
  updated: string
  expand?: any
}

const EXPAND = 'change_type'

export const getChangeNormalTemplates = () =>
  pb.collection('change_normal_templates').getFullList<ChangeNormalTemplateRecord>({
    sort: 'name',
    expand: EXPAND,
  })

export const createChangeNormalTemplate = (data: Partial<ChangeNormalTemplateRecord>) =>
  pb.collection('change_normal_templates').create<ChangeNormalTemplateRecord>(data)

export const updateChangeNormalTemplate = (id: string, data: Partial<ChangeNormalTemplateRecord>) =>
  pb.collection('change_normal_templates').update<ChangeNormalTemplateRecord>(id, data)

export const deleteChangeNormalTemplate = (id: string) =>
  pb.collection('change_normal_templates').delete(id)
