import { useState, useEffect } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import * as z from 'zod'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { useToast } from '@/hooks/use-toast'
import { useAuth } from '@/hooks/use-auth'
import { Loader2, Mail, Send } from 'lucide-react'
import {
  createPortalCollaborator,
  updatePortalCollaborator,
  resendPortalCollaboratorCredentials,
  type PortalCollaboratorRecord,
} from '@/services/portal-collaborators-admin'

const schema = z.object({
  name: z.string().min(2, 'Informe o nome'),
  email: z.string().email('E-mail inválido'),
  active: z.boolean(),
})
type FormData = z.infer<typeof schema>

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  companyId: string
  collaborator?: PortalCollaboratorRecord | null
  onSaved?: () => void | Promise<void>
}

export function CollaboratorPortalDialog({
  open,
  onOpenChange,
  companyId,
  collaborator,
  onSaved,
}: Props) {
  const { toast } = useToast()
  const { user } = useAuth()
  const [saving, setSaving] = useState(false)
  const [resending, setResending] = useState(false)
  const isEdit = Boolean(collaborator)

  const {
    register,
    handleSubmit,
    reset,
    setValue,
    watch,
    formState: { errors },
  } = useForm<FormData>({
    resolver: zodResolver(schema),
    defaultValues: { name: '', email: '', active: true },
  })

  useEffect(() => {
    if (open) {
      reset({
        name: collaborator?.name ?? '',
        email: collaborator?.email ?? '',
        active: collaborator ? collaborator.active : true,
      })
    }
  }, [open, collaborator, reset])

  const active = watch('active')

  const onSubmit = async (data: FormData) => {
    setSaving(true)
    try {
      const payload = {
        name: data.name,
        email: data.email,
        active: data.active,
      }
      if (isEdit && collaborator) {
        await updatePortalCollaborator(collaborator.id, payload)
      } else {
        // Sem senha no frontend: o backend gera a senha aleatória e envia o
        // e-mail de primeiro acesso com login, senha e link do portal.
        await createPortalCollaborator({ ...payload, company: companyId })
      }
      toast({
        title: isEdit ? 'Colaborador atualizado' : 'Colaborador criado',
        description: isEdit
          ? 'As alterações foram salvas.'
          : `Credenciais de primeiro acesso enviadas por e-mail para ${data.email}.`,
      })
      await onSaved?.()
      onOpenChange(false)
    } catch (err: any) {
      toast({
        title: 'Erro',
        description: err?.response?.message || err?.message || 'Falha ao salvar colaborador.',
        variant: 'destructive',
      })
    } finally {
      setSaving(false)
    }
  }

  const handleResendCredentials = async () => {
    if (!collaborator) return
    if (
      !confirm(
        `Reenviar credenciais de acesso para ${collaborator.name || collaborator.email}?\n\nSerá gerada uma NOVA senha aleatória e enviada por e-mail — a senha anterior deixará de funcionar.`,
      )
    ) {
      return
    }
    setResending(true)
    try {
      // O backend (A2_collaborator_portal) gera a nova senha e envia o e-mail
      // no próprio salvamento; a resposta não informa status de envio.
      await resendPortalCollaboratorCredentials(collaborator.id, user?.id)
      toast({
        title: 'Credenciais reenviadas',
        description: `Novo e-mail com login e senha enviado para ${collaborator.email}.`,
      })
      await onSaved?.()
    } catch (err: any) {
      toast({
        title: 'Erro ao reenviar credenciais',
        description: err?.response?.message || err?.message || 'Falha ao reenviar credenciais.',
        variant: 'destructive',
      })
    } finally {
      setResending(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{isEdit ? 'Editar acesso' : 'Novo acesso ao portal'}</DialogTitle>
          <DialogDescription>
            {isEdit
              ? 'Atualize os dados do colaborador.'
              : 'A senha de primeiro acesso será gerada automaticamente e enviada por e-mail.'}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="collab-name">Nome</Label>
            <Input id="collab-name" placeholder="Nome do colaborador" {...register('name')} />
            {errors.name && <p className="text-sm text-red-500">{errors.name.message}</p>}
          </div>
          <div className="space-y-2">
            <Label htmlFor="collab-email">E-mail (login)</Label>
            <Input
              id="collab-email"
              type="email"
              autoComplete="email"
              placeholder="colaborador@empresa.com"
              {...register('email')}
            />
            {errors.email && <p className="text-sm text-red-500">{errors.email.message}</p>}
          </div>
          <div className="flex items-start gap-2 rounded-lg border border-blue-200 bg-blue-50 p-3 text-xs text-blue-800 dark:border-blue-900 dark:bg-blue-950/40 dark:text-blue-300">
            <Mail className="mt-0.5 h-4 w-4 shrink-0" />
            <p>
              {isEdit
                ? 'Ao salvar uma nova senha (opção "Redefinir senha" na lista), ela é gerada automaticamente e enviada por e-mail — nada é exibido em tela.'
                : 'O sistema gerará uma senha aleatória e enviará as credenciais de primeiro acesso por e-mail, com o link do Portal do Colaborador.'}
            </p>
          </div>
          <div className="flex items-center justify-between rounded-lg border p-3">
            <div>
              <Label htmlFor="collab-active">Acesso ativo</Label>
              <p className="text-xs text-muted-foreground">
                Colaboradores inativos não conseguem entrar no portal.
              </p>
            </div>
            <Switch
              id="collab-active"
              checked={active}
              onCheckedChange={(v) => setValue('active', v)}
            />
          </div>
          <DialogFooter>
            {isEdit && (
              <Button
                type="button"
                variant="outline"
                className="mr-auto text-sky-700 border-sky-300 hover:bg-sky-50 dark:text-sky-300 dark:border-sky-800 dark:hover:bg-sky-950/40"
                disabled={resending || saving}
                onClick={handleResendCredentials}
              >
                {resending ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <Send className="mr-2 h-4 w-4" />
                )}
                Reenviar credenciais
              </Button>
            )}
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={saving}>
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {isEdit ? 'Salvar' : 'Criar acesso'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
