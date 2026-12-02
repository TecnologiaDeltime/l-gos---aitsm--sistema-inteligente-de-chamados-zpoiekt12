import { useEffect, useState, useCallback } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Loader2, ArrowLeft, Save, AlertCircle, Info } from 'lucide-react'
import {
  getCompany,
  updateCompany,
  createCompanyAuditLog,
  type CompanyRecord,
} from '@/services/companies'
import { useToast } from '@/hooks/use-toast'
import { useAuth } from '@/hooks/use-auth'
import { usePermissions } from '@/hooks/use-permissions'
import { extractFieldErrors, type FieldErrors } from '@/lib/pocketbase/errors'
import { SectorSection } from '@/components/clients/SectorSection'
import { CollaboratorSection } from '@/components/clients/CollaboratorSection'
import { BranchSection } from '@/components/clients/BranchSection'
import { FocalPointReadOnlySection } from '@/components/clients/FocalPointReadOnlySection'
import { CollaboratorPortalSection } from '@/components/clients/CollaboratorPortalSection'
import { EmailDomainSection } from '@/components/clients/EmailDomainSection'
import { ClientConsumptionSection } from '@/components/clients/ClientConsumptionSection'
import { PortalAccessUrlsSection } from '@/components/clients/PortalAccessUrlsSection'

const EMPTY_FORM = {
  code: '',
  legal_name: '',
  trade_name: '',
  document: '',
  address_street: '',
  address_number: '',
  address_neighborhood: '',
  address_city: '',
  address_state: '',
  address_zipcode: '',
  phone: '',
  email: '',
  status: 'Ativo',
  notes: '',
  address_complement: '',
  site: '',
}

export default function ClientEdit() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const { toast } = useToast()
  const { user } = useAuth()
  const { canManageClients, canEdit } = usePermissions()
  const canEditClients = canEdit('clients_cadastro') || canEdit('clients') || canManageClients

  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [fetchError, setFetchError] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
  const [original, setOriginal] = useState<CompanyRecord | null>(null)
  const [form, setForm] = useState<Record<string, string>>({
    ...EMPTY_FORM,
    sla_response_minutes: '',
    sla_solution_minutes: '',
  })

  useEffect(() => {
    if (!id) return
    let isCancelled = false
    setLoading(true)
    setFetchError(null)

    getCompany(id)
      .then((data) => {
        if (isCancelled) return
        setOriginal(data)
        setForm({
          code: data.code || '',
          legal_name: data.legal_name || '',
          trade_name: data.trade_name || '',
          document: data.document || '',
          address_street: data.address_street || '',
          address_number: data.address_number || '',
          address_neighborhood: data.address_neighborhood || '',
          address_city: data.address_city || '',
          address_state: data.address_state || '',
          address_zipcode: data.address_zipcode || '',
          phone: data.phone || '',
          email: data.email || '',
          status: data.status || 'Ativo',
          notes: data.notes || '',
          site: (data as any).site || '',
          address_complement: (data as any).address_complement || '',
          sla_response_minutes: data.sla_response_minutes ? String(data.sla_response_minutes) : '',
          sla_solution_minutes: data.sla_solution_minutes ? String(data.sla_solution_minutes) : '',
        })
      })
      .catch(() => {
        if (isCancelled) return
        setFetchError('Não foi possível carregar os dados do cliente.')
      })
      .finally(() => {
        if (isCancelled) return
        setLoading(false)
      })

    return () => {
      isCancelled = true
    }
  }, [id])

  const set = (key: string, value: string) => {
    setForm((prev) => ({ ...prev, [key]: value }))
    if (fieldErrors[key]) {
      setFieldErrors((prev) => {
        const next = { ...prev }
        delete next[key]
        return next
      })
    }
  }

  const handleCepLookup = async (cep: string) => {
    set('address_zipcode', cep)
    const cleanCep = cep.replace(/\D/g, '')
    if (cleanCep.length !== 8) return
    try {
      const res = await fetch(`https://viacep.com.br/ws/${cleanCep}/json/`)
      const data = await res.json()
      if (!data.erro) {
        if (data.logradouro) set('address_street', data.logradouro)
        if (data.bairro) set('address_neighborhood', data.bairro)
        if (data.localidade) set('address_city', data.localidade)
        if (data.uf) set('address_state', data.uf)
      } else {
        toast({ title: 'CEP não encontrado', variant: 'destructive' })
      }
    } catch {
      toast({ title: 'Erro ao buscar CEP', variant: 'destructive' })
    }
  }

  // saveAndContinue=true salva e permanece na tela de edição (não volta para a lista).
  const handleSave = async (saveAndContinue: boolean) => {
    if (!id || !original) return

    const errors: FieldErrors = {}
    if (!form.legal_name?.trim()) errors.legal_name = 'Razão Social é obrigatória'
    if (!form.trade_name?.trim()) errors.trade_name = 'Nome Fantasia é obrigatório'
    if (!form.document?.trim()) errors.document = 'CNPJ / CPF é obrigatório'
    if (!form.code?.trim()) errors.code = 'Código é obrigatório'

    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors)
      toast({ title: 'Preencha os campos obrigatórios', variant: 'destructive' })
      return
    }

    setSaving(true)
    setFieldErrors({})
    try {
      const payload: any = { ...form }
      payload.sla_response_minutes = form.sla_response_minutes
        ? parseInt(form.sla_response_minutes, 10)
        : null
      payload.sla_solution_minutes = form.sla_solution_minutes
        ? parseInt(form.sla_solution_minutes, 10)
        : null

      await updateCompany(id, payload)

      const oldValues: Record<string, unknown> = {}
      const newValues: Record<string, unknown> = {}
      for (const key of Object.keys(form)) {
        const oldVal = (original as any)[key] ?? ''
        const newVal = form[key] ?? ''
        if (oldVal !== newVal) {
          oldValues[key] = oldVal
          newValues[key] = newVal
        }
      }

      if (Object.keys(newValues).length > 0 && user?.id) {
        try {
          await createCompanyAuditLog({
            user: user.id,
            action: 'update',
            entity_type: 'companies',
            entity_id: id,
            description: `Cliente "${form.trade_name}" atualizado`,
            old_values: oldValues,
            new_values: newValues,
          })
        } catch {
          /* audit log failure should not block the user */
        }
      }

      if (saveAndContinue) {
        // Permanece na edição: o registro carregado passa a ser a versão salva,
        // para que novos diffs de auditoria comparar com o estado gravado.
        setOriginal((await getCompany(id)) as CompanyRecord)
        toast({ title: 'Dados salvos! Você pode continuar editando.' })
      } else {
        toast({ title: 'Cliente atualizado com sucesso!' })
        navigate('/clients')
      }
    } catch (err) {
      setFieldErrors(extractFieldErrors(err))
      toast({ title: 'Erro ao atualizar cliente', variant: 'destructive' })
    } finally {
      setSaving(false)
    }
  }

  if (!canManageClients) {
    return (
      <div className="max-w-xl mx-auto py-12 text-center">
        <AlertCircle className="h-12 w-12 text-red-400 mx-auto mb-3" />
        <p className="text-slate-600 dark:text-slate-400">
          Você não tem permissão para editar clientes.
        </p>
        <Button variant="outline" className="mt-4" onClick={() => navigate('/clients')}>
          Voltar para Lista
        </Button>
      </div>
    )
  }

  if (loading) {
    return (
      <div className="max-w-2xl mx-auto space-y-6">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-96 w-full rounded-xl" />
      </div>
    )
  }

  if (fetchError) {
    return (
      <div className="max-w-xl mx-auto py-12 text-center">
        <AlertCircle className="h-12 w-12 text-red-400 mx-auto mb-3" />
        <p className="text-slate-600 dark:text-slate-400">{fetchError}</p>
        <Button variant="outline" className="mt-4" onClick={() => navigate('/clients')}>
          Voltar para Lista
        </Button>
      </div>
    )
  }

  const Err = ({ field }: { field: string }) =>
    fieldErrors[field] ? <p className="text-xs text-red-500 mt-0.5">{fieldErrors[field]}</p> : null

  const inputCls = 'h-9 text-sm'

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      <div className="flex items-center gap-3">
        <Button variant="ghost" size="icon" onClick={() => navigate(-1)}>
          <ArrowLeft className="h-4 w-4" />
        </Button>
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">Editar Cliente</h2>
          <p className="text-sm text-slate-500">{original?.trade_name}</p>
        </div>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault()
          handleSave(false)
        }}
        className="rounded-xl border bg-white p-6 dark:bg-slate-900 space-y-5"
      >
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="space-y-1">
            <Label className="text-xs">Código Interno *</Label>
            <Input
              className={inputCls}
              value={form.code}
              onChange={(e) => set('code', e.target.value)}
            />
            <Err field="code" />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">CNPJ / CPF *</Label>
            <Input
              className={inputCls}
              placeholder="00.000.000/0001-00"
              value={form.document}
              onChange={(e) => set('document', e.target.value)}
            />
            <Err field="document" />
          </div>
        </div>

        <div className="space-y-1">
          <Label className="text-xs">Nome Fantasia *</Label>
          <Input
            className={inputCls}
            value={form.trade_name}
            onChange={(e) => set('trade_name', e.target.value)}
          />
          <Err field="trade_name" />
        </div>

        <div className="space-y-1">
          <Label className="text-xs">Razão Social *</Label>
          <Input
            className={inputCls}
            value={form.legal_name}
            onChange={(e) => set('legal_name', e.target.value)}
          />
          <Err field="legal_name" />
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="space-y-1">
            <Label className="text-xs">E-mail</Label>
            <Input
              type="email"
              className={inputCls}
              value={form.email}
              onChange={(e) => set('email', e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Telefone</Label>
            <Input
              className={inputCls}
              value={form.phone}
              onChange={(e) => set('phone', e.target.value)}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <div className="space-y-1 md:col-span-2">
            <Label className="text-xs">Endereço</Label>
            <Input
              className={inputCls}
              value={form.address_street}
              onChange={(e) => set('address_street', e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Número</Label>
            <Input
              className={inputCls}
              value={form.address_number}
              onChange={(e) => set('address_number', e.target.value)}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="space-y-1">
            <Label className="text-xs">Complemento</Label>
            <Input
              className={inputCls}
              placeholder="Apto, bloco, andar, lote..."
              value={form.address_complement}
              onChange={(e) => set('address_complement', e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Bairro</Label>
            <Input
              className={inputCls}
              value={form.address_neighborhood}
              onChange={(e) => set('address_neighborhood', e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">CEP</Label>
            <Input
              className={inputCls}
              value={form.address_zipcode}
              onChange={(e) => handleCepLookup(e.target.value)}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="space-y-1">
            <Label className="text-xs">Cidade</Label>
            <Input
              className={inputCls}
              value={form.address_city}
              onChange={(e) => set('address_city', e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Estado</Label>
            <Input
              className={inputCls}
              value={form.address_state}
              onChange={(e) => set('address_state', e.target.value)}
            />
          </div>
        </div>

        <div className="space-y-1">
          <Label className="text-xs">Site</Label>
          <Input
            className={inputCls}
            placeholder="https://www.exemplo.com.br"
            value={form.site}
            onChange={(e) => set('site', e.target.value)}
          />
        </div>

        <div className="space-y-1">
          <Label className="text-xs">Status</Label>
          <Select value={form.status || 'Ativo'} onValueChange={(val) => set('status', val)}>
            <SelectTrigger className={inputCls}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="Ativo">Ativo</SelectItem>
              <SelectItem value="Inativo">Inativo</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {/* Seção de Configuração de SLA do Cliente */}
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 space-y-3 bg-slate-50/60 dark:bg-slate-900/40">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Configuração de SLA do Cliente
              </h3>
              <p className="text-xs text-slate-500">
                Prazos padrão de atendimento para este cliente. Importante:{' '}
                <strong className="text-slate-700 dark:text-slate-300">
                  a configuração na Atividade do catálogo tem precedência
                </strong>{' '}
                quando existir no chamado.
              </p>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
            <div className="space-y-1">
              <Label className="text-xs">SLA Resposta Alvo (minutos)</Label>
              <Input
                type="number"
                min={1}
                className={inputCls}
                placeholder="Ex: 30 (padrão)"
                value={form.sla_response_minutes || ''}
                onChange={(e) => set('sla_response_minutes', e.target.value)}
              />
              <span className="text-[11px] text-slate-400">
                Tempo até o operador iniciar o atendimento
              </span>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">SLA Solução Alvo (minutos)</Label>
              <Input
                type="number"
                min={1}
                className={inputCls}
                placeholder="Ex: 240 (padrão)"
                value={form.sla_solution_minutes || ''}
                onChange={(e) => set('sla_solution_minutes', e.target.value)}
              />
              <span className="text-[11px] text-slate-400">
                Tempo até a resolução final do chamado
              </span>
            </div>
          </div>
          {!form.sla_response_minutes && !form.sla_solution_minutes && (
            <p className="text-xs font-medium text-amber-600 dark:text-amber-400 flex items-start gap-1.5">
              <Info className="h-3.5 w-3.5 mt-0.5 shrink-0" />
              Sem SLA padrão preenchido: o SLA de cada chamado será de acordo com a atividade do
              Catálogo de Atividades.
            </p>
          )}
        </div>

        <div className="space-y-1">
          <Label className="text-xs">Observações</Label>
          <Textarea rows={3} value={form.notes} onChange={(e) => set('notes', e.target.value)} />
        </div>

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end pt-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => navigate('/clients')}
            disabled={saving}
          >
            Cancelar
          </Button>
          {canEditClients && (
            <Button
              type="button"
              variant="outline"
              disabled={saving}
              onClick={() => handleSave(true)}
              className="border-blue-600 text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950"
            >
              <Save className="mr-2 h-4 w-4" /> Salvar e Continuar Editando
            </Button>
          )}
          {canEditClients && (
            <Button type="submit" disabled={saving} className="bg-blue-600 hover:bg-blue-700">
              {saving ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Salvando...
                </>
              ) : (
                <>
                  <Save className="mr-2 h-4 w-4" /> Salvar Alterações
                </>
              )}
            </Button>
          )}
        </div>
      </form>
      <BranchSection clientId={id} />
      <SectorSection clientId={id} />
      <CollaboratorSection clientId={id} />
      <FocalPointReadOnlySection clientId={id} />
      <CollaboratorPortalSection clientId={id} />
      <EmailDomainSection clientId={id} />
      <PortalAccessUrlsSection />
      <ClientConsumptionSection
        companyId={id}
        companyName={original?.trade_name}
        canEdit={canEditClients}
      />
    </div>
  )
}
