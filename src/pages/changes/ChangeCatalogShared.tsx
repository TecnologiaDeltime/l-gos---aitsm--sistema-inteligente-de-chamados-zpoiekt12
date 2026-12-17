import { useEffect, useState } from 'react'
import { Plus, Trash2, Pencil, FileText } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Switch } from '@/components/ui/switch'
import { Badge } from '@/components/ui/badge'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  getChangeTemplates,
  createChangeTemplate,
  updateChangeTemplate,
  deleteChangeTemplate,
  type ChangeTemplateRecord,
} from '@/services/change-templates'
import {
  getChangeNormalTemplates,
  createChangeNormalTemplate,
  updateChangeNormalTemplate,
  deleteChangeNormalTemplate,
} from '@/services/change-normal-templates'
import { getChangeTypes, type ChangeTypeRecord } from '@/services/change-types'
import {
  CHANGE_PRIORITIES,
  CHANGE_IMPACTS,
  CHANGE_URGENCIES,
  RISK_LEVELS,
} from '@/lib/change-constants'
import { useRealtime } from '@/hooks/use-realtime'
import { useToast } from '@/hooks/use-toast'
import { formatSlaMinutes, minutesToHHMM, parseHHMMToMinutes } from '@/lib/duration'
import { HHMMInput } from '@/components/ui/HHMMInput'
import { extractFieldErrors, type FieldErrors } from '@/lib/pocketbase/errors'

/** Campos SLA (minutos — convenção do sistema) e atividade de referência REF_XX. */
export interface CatalogSlaRefFields {
  sla_minutes: number
  reference_code: string
  reference_name: string
}

export const emptySlaRef: CatalogSlaRefFields = {
  sla_minutes: 0,
  reference_code: '',
  reference_name: '',
}

export function slaRefFromRecord(t: {
  sla_minutes?: number
  reference_code?: string
  reference_name?: string
}): CatalogSlaRefFields {
  return {
    sla_minutes: t.sla_minutes ?? 0,
    reference_code: t.reference_code || '',
    reference_name: t.reference_name || '',
  }
}

export interface CatalogFormState extends CatalogSlaRefFields {
  name: string
  change_type: string
  description: string
  procedure: string
  rollback_procedure: string
  validation_criteria: string
  default_priority: string
  default_impact: string
  default_urgency: string
  default_risk_level: string
  active: boolean
}

export const emptyCatalogForm: CatalogFormState = {
  ...emptySlaRef,
  name: '',
  change_type: '',
  description: '',
  procedure: '',
  rollback_procedure: '',
  validation_criteria: '',
  default_priority: 'Média',
  default_impact: 'Baixo',
  default_urgency: 'Média',
  default_risk_level: 'Baixo',
  active: true,
}

/**
 * Campos compartilhados do formulário do catálogo (padrão e normal):
 * identificação, tipo, procedimentos, defaults e SLA/referência.
 */
export function CatalogFormFields({
  form,
  setForm,
  types,
  errors,
}: {
  form: CatalogFormState
  setForm: (f: CatalogFormState) => void
  types: ChangeTypeRecord[]
  errors: FieldErrors
}) {
  return (
    <div className="space-y-3">
      <div>
        <Label htmlFor="catalog-name" className="text-xs">
          Nome *
        </Label>
        <Input
          id="catalog-name"
          value={form.name}
          onChange={(e) => setForm({ ...form, name: e.target.value })}
          autoComplete="off"
        />
        {errors.name && <p className="text-xs text-red-500">{errors.name}</p>}
      </div>
      <div>
        <Label className="text-xs">Tipo de Mudança</Label>
        <Select
          value={form.change_type}
          onValueChange={(v) => setForm({ ...form, change_type: v })}
        >
          <SelectTrigger>
            <SelectValue placeholder="Selecione" />
          </SelectTrigger>
          <SelectContent>
            {types.map((t) => (
              <SelectItem key={t.id} value={t.id}>
                {t.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div>
        <Label htmlFor="catalog-desc" className="text-xs">
          Descrição
        </Label>
        <Textarea
          id="catalog-desc"
          value={form.description}
          onChange={(e) => setForm({ ...form, description: e.target.value })}
          rows={2}
        />
      </div>
      <div>
        <Label htmlFor="catalog-proc" className="text-xs">
          Procedimento de Execução
        </Label>
        <Textarea
          id="catalog-proc"
          value={form.procedure}
          onChange={(e) => setForm({ ...form, procedure: e.target.value })}
          rows={4}
        />
      </div>
      <div>
        <Label htmlFor="catalog-rollback" className="text-xs">
          Procedimento de Rollback
        </Label>
        <Textarea
          id="catalog-rollback"
          value={form.rollback_procedure}
          onChange={(e) => setForm({ ...form, rollback_procedure: e.target.value })}
          rows={3}
        />
      </div>
      <div>
        <Label htmlFor="catalog-valid" className="text-xs">
          Critérios de Validação
        </Label>
        <Textarea
          id="catalog-valid"
          value={form.validation_criteria}
          onChange={(e) => setForm({ ...form, validation_criteria: e.target.value })}
          rows={2}
        />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <Label className="text-xs">Prioridade</Label>
          <Select
            value={form.default_priority}
            onValueChange={(v) => setForm({ ...form, default_priority: v })}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {CHANGE_PRIORITIES.map((p) => (
                <SelectItem key={p} value={p}>
                  {p}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div>
          <Label className="text-xs">Risco</Label>
          <Select
            value={form.default_risk_level}
            onValueChange={(v) => setForm({ ...form, default_risk_level: v })}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {RISK_LEVELS.map((r) => (
                <SelectItem key={r} value={r}>
                  {r}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
      <div className="grid grid-cols-3 gap-3">
        <div>
          <Label htmlFor="catalog-sla" className="text-xs">
            SLA (horas:minutos)
          </Label>
          <HHMMInput
            id="catalog-sla"
            value={minutesToHHMM(form.sla_minutes)}
            placeholder="00:00"
            shortUnit="hours"
            onChange={(v) => setForm({ ...form, sla_minutes: parseHHMMToMinutes(v, 'hours') ?? 0 })}
          />
          <p className="text-[11px] text-muted-foreground mt-1">
            {form.sla_minutes > 0 ? formatSlaMinutes(form.sla_minutes) : 'Sem SLA definido'}
          </p>
        </div>
        <div>
          <Label htmlFor="catalog-ref-code" className="text-xs">
            Referência (código)
          </Label>
          <Input
            id="catalog-ref-code"
            value={form.reference_code}
            placeholder="REF_01"
            autoComplete="off"
            onChange={(e) => setForm({ ...form, reference_code: e.target.value })}
          />
        </div>
        <div>
          <Label htmlFor="catalog-ref-name" className="text-xs">
            Atividade de referência
          </Label>
          <Input
            id="catalog-ref-name"
            value={form.reference_name}
            placeholder="Links de Internet"
            autoComplete="off"
            onChange={(e) => setForm({ ...form, reference_name: e.target.value })}
          />
        </div>
      </div>
      <div className="flex items-center gap-2">
        <Switch checked={form.active} onCheckedChange={(v) => setForm({ ...form, active: v })} />
        <Label className="text-xs">Ativo</Label>
      </div>
    </div>
  )
}

/**
 * Catálogo de Mudança (padrão ou normal): grade de itens + diálogo de criação/
 * edição. `variant` define coleção, título e serviço usados.
 */
export function ChangeCatalogView({
  variant,
  onChangeTypesError,
}: {
  variant: 'standard' | 'normal'
  onChangeTypesError?: () => void
}) {
  const { toast } = useToast()
  const isStandard = variant === 'standard'
  const [templates, setTemplates] = useState<any[]>([])
  const [types, setTypes] = useState<ChangeTypeRecord[]>([])
  const [open, setOpen] = useState(false)
  const [editTarget, setEditTarget] = useState<any>(null)
  const [errors, setErrors] = useState<FieldErrors>({})
  const [form, setForm] = useState<CatalogFormState>(emptyCatalogForm)

  const loadCatalog = () => {
    const load = isStandard ? getChangeTemplates : getChangeNormalTemplates
    load()
      .then(setTemplates)
      .catch(() => {})
    getChangeTypes().then(setTypes).catch(onChangeTypesError)
  }
  useEffect(() => {
    loadCatalog()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [variant])
  useRealtime(isStandard ? 'change_templates' : 'change_normal_templates', () => loadCatalog())

  const serviceName = isStandard ? 'Padrão' : 'Normal'
  const collectionCreate = isStandard ? createChangeTemplate : createChangeNormalTemplate
  const collectionUpdate = isStandard ? updateChangeTemplate : updateChangeNormalTemplate
  const collectionDelete = isStandard ? deleteChangeTemplate : deleteChangeNormalTemplate

  const openNew = () => {
    setEditTarget(null)
    setForm({ ...emptyCatalogForm })
    setErrors({})
    setOpen(true)
  }
  const openEdit = (t: any) => {
    setEditTarget(t)
    setForm({
      ...emptyCatalogForm,
      name: t.name,
      change_type: t.change_type || '',
      description: t.description || '',
      procedure: t.procedure || '',
      rollback_procedure: t.rollback_procedure || '',
      validation_criteria: t.validation_criteria || '',
      default_priority: t.default_priority || 'Média',
      default_impact: t.default_impact || 'Baixo',
      default_urgency: t.default_urgency || 'Média',
      default_risk_level: t.default_risk_level || 'Baixo',
      active: t.active ?? true,
      ...slaRefFromRecord(t),
    })
    setErrors({})
    setOpen(true)
  }

  const handleSave = async () => {
    setErrors({})
    try {
      if (editTarget) {
        await collectionUpdate(editTarget.id, form)
        toast({ title: `Item do catálogo ${serviceName} atualizado!` })
      } else {
        await collectionCreate(form)
        toast({ title: `Item do catálogo ${serviceName} criado!` })
      }
      setOpen(false)
      loadCatalog()
    } catch (err) {
      setErrors(extractFieldErrors(err))
      toast({ title: 'Erro ao salvar', variant: 'destructive' })
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-bold flex items-center gap-2">
          <FileText className="h-5 w-5" /> Catálogo de Mudança {serviceName}
        </h2>
        <Button size="sm" onClick={openNew}>
          <Plus className="mr-1 h-4 w-4" /> Novo Item do Catálogo
        </Button>
      </div>
      {templates.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border/70 bg-card/60 p-8 text-center">
          <p className="text-sm text-muted-foreground">
            Nenhum item cadastrado no catálogo {serviceName} ainda. Clique em “Novo Item do
            Catálogo” para criar o primeiro.
          </p>
        </div>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {templates.map((t) => (
            <div key={t.id} className="rounded-xl border bg-card p-4 shadow-sm space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="font-semibold text-sm">
                  {t.reference_code ? `${t.reference_code} — ` : ''}
                  {t.name}
                </h3>
                <div className="flex gap-1">
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => openEdit(t)}
                    aria-label={`Editar ${t.name}`}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      collectionDelete(t.id)
                        .then(() => {
                          toast({ title: 'Item do catálogo removido' })
                          loadCatalog()
                        })
                        .catch(() =>
                          toast({
                            title: 'Erro ao remover item do catálogo',
                            variant: 'destructive',
                          }),
                        )
                    }}
                    aria-label={`Excluir ${t.name}`}
                  >
                    <Trash2 className="h-3.5 w-3.5 text-red-500" />
                  </Button>
                </div>
              </div>
              <p className="text-xs text-muted-foreground">{t.description || 'Sem descrição'}</p>
              <div className="flex flex-wrap gap-1">
                {t.expand?.change_type && (
                  <Badge variant="outline" className="text-[10px]">
                    {t.expand.change_type.name}
                  </Badge>
                )}
                <Badge variant="outline" className="text-[10px]">
                  P: {t.default_priority}
                </Badge>
                <Badge variant="outline" className="text-[10px]">
                  R: {t.default_risk_level}
                </Badge>
                {Number(t.sla_minutes) > 0 && (
                  <Badge variant="outline" className="text-[10px]">
                    SLA: {formatSlaMinutes(Number(t.sla_minutes))}
                  </Badge>
                )}
                {t.reference_code && (
                  <Badge variant="outline" className="text-[10px]">
                    {t.reference_code}
                    {t.reference_name ? ` — ${t.reference_name}` : ''}
                  </Badge>
                )}
                {!t.active && (
                  <Badge variant="secondary" className="text-[10px]">
                    Inativo
                  </Badge>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-lg max-h-[80vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {editTarget
                ? `Editar Item do Catálogo ${serviceName}`
                : `Novo Item do Catálogo ${serviceName}`}
            </DialogTitle>
          </DialogHeader>
          <CatalogFormFields form={form} setForm={setForm} types={types} errors={errors} />
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancelar
            </Button>
            <Button onClick={handleSave} disabled={!form.name.trim()}>
              Salvar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
