import { useState, useEffect } from 'react'
import {
  ProfileRecord,
  PermissionsMap,
  GRANULAR_SYSTEM_MODULES,
  ProfilePermissionMap,
  PROFILE_LANDING_OPTIONS,
} from '@/types/profiles'
import {
  createProfile,
  updateProfile,
  saveProfileGranularPermissions,
  initializeProfilePermissions,
  loadProfilePermissionsReadOnly,
  findProfileByName,
} from '@/services/profiles'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useToast } from '@/hooks/use-toast'
import { PermissionMatrixEditor } from './PermissionMatrixEditor'
import { Shield, ShieldAlert, Check, Loader2, Home, Copy } from 'lucide-react'

interface ProfileDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  profile?: ProfileRecord | null
  /** Perfil de origem para pré-carregar as permissões (modo "Copiar perfil") */
  copyFrom?: ProfileRecord | null
  /** Perfis disponíveis para o seletor "Copiar permissões de:" */
  availableProfiles?: ProfileRecord[]
  onSuccess: () => void
}

export function ProfileDialog({
  open,
  onOpenChange,
  profile,
  copyFrom = null,
  availableProfiles = [],
  onSuccess,
}: ProfileDialogProps) {
  const { toast } = useToast()
  const isEditing = !!profile

  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [landingRoute, setLandingRoute] = useState('/operator-dashboard')
  const [granularPermissions, setGranularPermissions] = useState<ProfilePermissionMap>({})
  const [loading, setLoading] = useState(false)
  const [loadingPerms, setLoadingPerms] = useState(false)
  const [activeTab, setActiveTab] = useState('permissions')
  const [copySourceId, setCopySourceId] = useState<string>('')
  const [copyingPerms, setCopyingPerms] = useState(false)

  const isAdminProfile = profile?.name?.toLowerCase() === 'administrador'

  const applyGranularMap = (map: ProfilePermissionMap) => {
    setGranularPermissions(map)
  }

  // Carrega as permissões de um perfil de origem SOMENTE-LEITURA (sem tocar na origem)
  const copyPermissionsFromProfile = async (source: ProfileRecord) => {
    setCopyingPerms(true)
    try {
      const map = await loadProfilePermissionsReadOnly(source.id, true)
      applyGranularMap(map)
      toast({
        title: 'Permissões copiadas',
        description: `As permissões do perfil "${source.name}" foram carregadas. Ajuste o que quiser antes de salvar.`,
      })
    } catch (err: any) {
      console.error('Erro ao copiar permissões:', err)
      toast({
        title: 'Erro ao copiar permissões',
        description: err?.message || 'Não foi possível carregar as permissões do perfil de origem.',
        variant: 'destructive',
      })
    } finally {
      setCopyingPerms(false)
    }
  }

  useEffect(() => {
    if (open) {
      if (profile) {
        setName(profile.name)
        setDescription(profile.description || '')
        const fallbackRoute =
          profile.name?.toLowerCase() === 'administrador' ? '/dashboard' : '/operator-dashboard'
        setLandingRoute(profile.landing_route || fallbackRoute)
        setActiveTab('permissions')

        // Carregar permissões granulares da collection
        setLoadingPerms(true)
        initializeProfilePermissions(profile.id, true)
          .then((map) => {
            setGranularPermissions(map)
          })
          .catch((err) => {
            console.error('Erro ao inicializar permissões do perfil:', err)
          })
          .finally(() => {
            setLoadingPerms(false)
          })
      } else if (copyFrom) {
        // Modo "Copiar perfil": nasce como cópia distinguível, dados da origem
        // são apenas lidos — salvar o novo perfil nunca altera o original.
        setName(`Cópia de ${copyFrom.name}`)
        setDescription(copyFrom.description || '')
        const fallbackRoute =
          copyFrom.name?.toLowerCase() === 'administrador' ? '/dashboard' : '/operator-dashboard'
        setLandingRoute(copyFrom.landing_route || fallbackRoute)
        setActiveTab('info')

        setLoadingPerms(true)
        loadProfilePermissionsReadOnly(copyFrom.id, true)
          .then((map) => {
            applyGranularMap(map)
          })
          .catch((err) => {
            console.error('Erro ao carregar permissões do perfil de origem:', err)
            // Fallback: mapa padrão completo, como na criação comum
            const fallbackMap: ProfilePermissionMap = {}
            GRANULAR_SYSTEM_MODULES.forEach((mod) => {
              fallbackMap[`${mod.key}.__module`] = { granted: true, level: 'edit' }
              mod.items.forEach((item) => {
                fallbackMap[`${mod.key}.${item.key}`] = {
                  granted: true,
                  level: item.defaultLevel || 'edit',
                }
              })
            })
            applyGranularMap(fallbackMap)
          })
          .finally(() => {
            setLoadingPerms(false)
          })
      } else {
        setName('')
        setDescription('')
        setLandingRoute('/operator-dashboard')
        setActiveTab('info')

        // Novo perfil nasce com tudo concedido por padrão em nível 'edit'
        const initialMap: ProfilePermissionMap = {}
        GRANULAR_SYSTEM_MODULES.forEach((mod) => {
          initialMap[`${mod.key}.__module`] = { granted: true, level: 'edit' }
          mod.items.forEach((item) => {
            initialMap[`${mod.key}.${item.key}`] = {
              granted: true,
              level: 'edit',
            }
          })
        })
        setGranularPermissions(initialMap)
      }
    }
    if (!open) {
      setCopySourceId('')
    }
  }, [open, profile, copyFrom])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()

    if (!name.trim()) {
      toast({
        title: 'Nome obrigatório',
        description: 'Por favor, informe o nome do perfil.',
        variant: 'destructive',
      })
      return
    }

    try {
      setLoading(true)

      // Montar mapa legado de módulos para manter compatibilidade com views antigas
      const legacyPerms: PermissionsMap = {}
      GRANULAR_SYSTEM_MODULES.forEach((mod) => {
        const hasAnyGranted = mod.items.some((item) => {
          const val = granularPermissions[`${mod.key}.${item.key}`]
          return val ? val.granted : true
        })
        const hasAnyWrite = mod.items.some((item) => {
          const val = granularPermissions[`${mod.key}.${item.key}`]
          if (!val) return true
          return val.granted && (val.level === 'edit' || val.level === 'configure')
        })

        legacyPerms[mod.key] = {
          read: hasAnyGranted,
          write: hasAnyWrite,
          hidden: !hasAnyGranted,
        }
      })

      if (isEditing && profile) {
        await updateProfile(profile.id, {
          name: name.trim(),
          description: description.trim(),
          landing_route: landingRoute,
          permissions: legacyPerms,
        })

        // Salvar permissões granulares se não for o perfil de Administrador (admin tem tudo sempre)
        if (!isAdminProfile) {
          await saveProfileGranularPermissions(profile.id, granularPermissions)
        }

        toast({
          title: 'Perfil atualizado',
          description: `O perfil "${name}" e sua matriz de permissões foram salvos com sucesso.`,
        })
      } else {
        const created = await createProfile({
          name: name.trim(),
          description: description.trim(),
          landing_route: landingRoute,
          permissions: legacyPerms,
          is_system: false,
        })

        await saveProfileGranularPermissions(created.id, granularPermissions)

        toast({
          title: 'Perfil criado',
          description: `O perfil "${name}" foi criado com as permissões configuradas.`,
        })
      }

      onOpenChange(false)
      onSuccess()
    } catch (err: any) {
      // 400 com erro em "name" = nome duplicado (índice único idx_profiles_name):
      // acontece quando o perfil já foi criado em uma tentativa anterior cujo
      // seed de permissões falhou (429) e o usuário reenviou o formulário.
      // Nesse caso o perfil EXISTE — trata como sucesso, não como erro.
      // (o PocketBase não usa a palavra "unique" na message: os detalhes
      // do campo vêm em response.data)
      const isDuplicateName = err?.status === 400 && !!err?.response?.data?.name

      if (isDuplicateName && !isEditing) {
        // O perfil já existe (criado em tentativa anterior): garante a matriz
        // de permissões e trata como sucesso — sem "Failed to create record".
        const existing = await findProfileByName(name.trim())
        if (existing) {
          await saveProfileGranularPermissions(existing.id, granularPermissions)
        }
        toast({
          title: 'Perfil criado',
          description: `O perfil "${name.trim()}" foi salvo com as permissões configuradas.`,
        })
      } else {
        toast({
          title: 'Erro ao salvar perfil',
          description:
            err?.response?.message || err.message || 'Ocorreu um erro ao salvar o perfil.',
          variant: 'destructive',
        })
      }
    } finally {
      setLoading(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl max-h-[90vh] flex flex-col p-0 border-border/80 bg-background overflow-hidden">
        <DialogHeader className="p-6 pb-4 border-b border-border/70 bg-card/60">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-lg bg-primary/10 text-primary border border-primary/20">
              <Shield className="h-5 w-5" />
            </div>
            <div>
              <DialogTitle className="text-lg font-bold flex items-center gap-2">
                {isEditing ? `Editar Perfil: ${profile.name}` : 'Novo Perfil de Acesso'}
                {profile?.is_system && (
                  <span className="text-[10px] font-mono font-medium px-2 py-0.5 rounded-full bg-secondary text-muted-foreground border border-border">
                    Sistema
                  </span>
                )}
              </DialogTitle>
              <DialogDescription className="text-xs text-muted-foreground mt-0.5">
                Conceda ou retire acessos granulares a módulos, subtelas e relatórios individuais
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="flex flex-col flex-1 overflow-hidden">
          <Tabs
            value={activeTab}
            onValueChange={setActiveTab}
            className="flex flex-col flex-1 overflow-hidden"
          >
            <div className="px-6 pt-3 border-b border-border/60 bg-muted/20">
              <TabsList className="grid w-full max-w-sm grid-cols-2">
                <TabsTrigger value="permissions" className="text-xs font-semibold">
                  Matriz de Permissões
                </TabsTrigger>
                <TabsTrigger value="info" className="text-xs font-semibold">
                  Dados do Perfil
                </TabsTrigger>
              </TabsList>
            </div>

            <div className="flex-1 overflow-y-auto p-6">
              <TabsContent value="info" className="m-0 space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="name" className="text-xs font-medium">
                    Nome do Perfil <span className="text-destructive">*</span>
                  </Label>
                  <Input
                    id="name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Ex: Operador Nível 1, Auditor, Gestor de Ativos"
                    disabled={isAdminProfile || loading}
                    className="h-9 text-xs"
                    required
                  />
                  {isAdminProfile && (
                    <p className="text-[11px] text-muted-foreground">
                      O nome do perfil de sistema Administrador não pode ser alterado.
                    </p>
                  )}
                </div>

                {!isEditing && availableProfiles.length > 0 && (
                  <div className="space-y-1.5 p-3 rounded-lg border border-primary/20 bg-primary/5">
                    <Label
                      htmlFor="copy_from"
                      className="text-xs font-medium flex items-center gap-1.5"
                    >
                      <Copy className="h-3.5 w-3.5 text-primary" />
                      Copiar permissões de
                    </Label>
                    <Select
                      value={copySourceId}
                      onValueChange={(value) => {
                        if (value === '__none') {
                          setCopySourceId('')
                          return
                        }
                        setCopySourceId(value)
                        const source = availableProfiles.find((p) => p.id === value)
                        if (source) copyPermissionsFromProfile(source)
                      }}
                      disabled={loading || copyingPerms}
                    >
                      <SelectTrigger id="copy_from" className="h-9 text-xs bg-background">
                        <SelectValue placeholder="Não copiar — começar do padrão" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__none" className="text-xs">
                          Não copiar — começar do padrão
                        </SelectItem>
                        {availableProfiles.map((p) => (
                          <SelectItem key={p.id} value={p.id} className="text-xs">
                            {p.name}
                            {p.is_system ? ' (Sistema)' : ''}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <p className="text-[11px] text-muted-foreground">
                      Carrega a matriz completa de permissões do perfil escolhido (inclusive os
                      toggles de acesso por módulo). O perfil original não é alterado — você pode
                      ajustar tudo antes de salvar.
                    </p>
                  </div>
                )}

                <div className="space-y-1.5">
                  <Label
                    htmlFor="landing_route"
                    className="text-xs font-medium flex items-center gap-1.5"
                  >
                    <Home className="h-3.5 w-3.5 text-primary" />
                    Tela Inicial (Landing Pós-Login)
                  </Label>
                  <Select value={landingRoute} onValueChange={setLandingRoute} disabled={loading}>
                    <SelectTrigger id="landing_route" className="h-9 text-xs">
                      <SelectValue placeholder="Selecione a tela inicial deste perfil" />
                    </SelectTrigger>
                    <SelectContent>
                      {PROFILE_LANDING_OPTIONS.map((opt) => (
                        <SelectItem key={opt.route} value={opt.route} className="text-xs">
                          <div className="flex flex-col py-0.5">
                            <span className="font-semibold text-foreground">{opt.label}</span>
                            <span className="text-[10px] text-muted-foreground">
                              {opt.description}
                            </span>
                          </div>
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <p className="text-[11px] text-muted-foreground">
                    Ao fazer login no sistema ou acessar o endereço raiz, usuários deste perfil
                    abrirão diretamente nesta tela (se a tela for desmarcada na matriz de
                    permissões, o sistema fará fallback seguro para o Dashboard).
                  </p>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="description" className="text-xs font-medium">
                    Descrição / Finalidade
                  </Label>
                  <Textarea
                    id="description"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Descreva as responsabilidades e o público deste perfil de acesso..."
                    rows={4}
                    disabled={loading}
                    className="text-xs resize-none"
                  />
                </div>
              </TabsContent>

              <TabsContent value="permissions" className="m-0">
                {loadingPerms ? (
                  <div className="flex flex-col items-center justify-center p-12 gap-3 text-muted-foreground">
                    <Loader2 className="h-6 w-6 animate-spin text-primary" />
                    <span className="text-xs font-mono">Carregando permissões do perfil...</span>
                  </div>
                ) : (
                  <PermissionMatrixEditor
                    granularPermissions={granularPermissions}
                    onChange={setGranularPermissions}
                    disabled={loading}
                    isAdminProfile={isAdminProfile}
                  />
                )}
              </TabsContent>
            </div>
          </Tabs>

          <DialogFooter className="p-4 border-t border-border/70 bg-card/60 flex items-center justify-between sm:justify-between">
            <span className="text-[11px] text-muted-foreground font-mono">
              As alterações valem imediatamente para todos os usuários com este perfil.
            </span>

            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => onOpenChange(false)}
                disabled={loading}
                className="h-8 text-xs"
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={loading}
                className="h-8 text-xs bg-primary text-primary-foreground hover:brightness-110 shadow-xs gap-1.5"
              >
                {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <Check className="h-3.5 w-3.5" /> Salvar Perfil
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
