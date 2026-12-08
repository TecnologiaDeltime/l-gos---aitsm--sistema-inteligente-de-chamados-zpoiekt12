import { useState, useEffect, useRef } from 'react'
import { UsersRound } from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  UserCheck,
  Loader2,
  AlertCircle,
  Shield,
  Phone,
  Mail,
  Building,
  Check,
  Lock,
} from 'lucide-react'
import {
  OperatorItem,
  CreateOperatorData,
  UpdateOperatorData,
  OperatorType,
} from '@/types/operators'
import { ProfileRecord } from '@/types/profiles'
import { Badge } from '@/components/ui/badge'
import { getErrorMessage } from '@/lib/pocketbase/errors'
import { usePermissions } from '@/hooks/use-permissions'
import { canAccessItem } from '@/hooks/use-permissions'
import { getSupervisorTeamLinksBySupervisor } from '@/services/supervisor-team-links'
import { getOperatorTeamLinksByOperator, syncOperatorTeams } from '@/services/operator-team-links'

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

interface OperatorDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  operator: OperatorItem | null
  profiles: ProfileRecord[]
  teams: string[]
  onSave: (data: CreateOperatorData | UpdateOperatorData) => Promise<string | OperatorItem | void>
}

export function OperatorDialog({
  open,
  onOpenChange,
  operator,
  profiles,
  teams,
  onSave,
}: OperatorDialogProps) {
  const permissions = usePermissions()
  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  const [email, setEmail] = useState('')
  const [team, setTeam] = useState('')
  const [teamsMulti, setTeamsMulti] = useState<string[]>([])
  const [customTeam, setCustomTeam] = useState('')
  const [teamsLinksLoading, setTeamsLinksLoading] = useState(false)
  // Padrão do cadastro: 'Misto' (operadores que atendem interno e externo).
  // Edição: o valor gravado no operador; legados sem valor caem em 'Misto'.
  const [type, setType] = useState<OperatorType>('Misto')
  const [extension, setExtension] = useState('')
  const [mobile, setMobile] = useState('')
  const [profileId, setProfileId] = useState('')
  const [active, setActive] = useState(true)
  const [position, setPosition] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [supervisedTeams, setSupervisedTeams] = useState<string[]>([])
  const [emailError, setEmailError] = useState<string | null>(null)

  const toggleTeamMulti = (name: string) => {
    setTeamsMulti((prev) =>
      prev.includes(name) ? prev.filter((n) => n !== name) : [...prev, name],
    )
  }

  // Regra permanente: sem a permissão específica de equipes de operadores,
  // a lista multi-equipe fica somente leitura (vínculos só visualização).
  const canEditOperatorTeams = permissions.canAccessItem('admin', 'admin_operator_teams', 'edit')

  // Operador gravado pela última chamada onSave (o id só existe após a criação)
  const lastSavedOperatorId = useRef<string | null>(null)
  useEffect(() => {
    if (!open) {
      lastSavedOperatorId.current = null
      return
    }
    if (operator) {
      lastSavedOperatorId.current = operator.id
    }
  }, [open, operator])

  const isEditing = !!operator

  // Chave da sessão do formulário: o reset só pode acontecer quando o diálogo
  // abre (ou troca o operador em edição). Atualizações em segundo plano de
  // profiles/teams (ex.: realtime de users) NÃO devem limpar os campos digitados.
  const formSessionRef = useRef<string | null>(null)

  useEffect(() => {
    if (!open) {
      formSessionRef.current = null
      return
    }
    const sessionKey = isEditing ? `edit:${operator?.id}` : 'create'
    if (formSessionRef.current === sessionKey) return
    formSessionRef.current = sessionKey

    if (operator) {
      // Splitting full name if first_name is not yet populated
      const parts = (operator.name || '').split(' ')
      setFirstName(operator.first_name || parts[0] || '')
      setLastName(operator.last_name || parts.slice(1).join(' ') || '')
      setEmail(operator.email || '')

      if (operator.team && teams.includes(operator.team)) {
        setTeam(operator.team)
        setCustomTeam('')
      } else if (operator.team) {
        setTeam('custom')
        setCustomTeam(operator.team)
      } else {
        setTeam(teams[0] || '')
        setCustomTeam('')
      }

      setType(operator.type || 'Misto')
      setExtension(operator.extension || '')
      setMobile(operator.mobile || operator.phone || '')
      setProfileId(operator.profile_id || '')
      setActive(operator.active ?? true)
      setPosition(operator.position || '')
    } else {
      setFirstName('')
      setLastName('')
      setEmail('')
      setTeam(teams[0] || 'Suporte N1')
      setCustomTeam('')
      setType('Misto')
      setExtension('')
      setMobile('')
      // Pick default profile (e.g. Técnico N1 or first non-admin)
      const defaultProfile = profiles.find((p) => p.name === 'Técnico N1') || profiles[0]
      setProfileId(defaultProfile?.id || '')
      setActive(true)
      setPosition('Analista de Suporte')
    }

    // Carrega os vínculos multi-equipe do operador (edição).
    // Na criação, começa com a equipe principal já marcada.
    if (isEditing && operator) {
      setTeamsLinksLoading(true)
      getOperatorTeamLinksByOperator(operator.id)
        .then((links) => {
          const names = links
            .filter((l) => l.active !== false)
            .map((l) => l.expand?.team?.name)
            .filter((n): n is string => !!n)
          const merged = Array.from(new Set([...names, ...(operator.team ? [operator.team] : [])]))
          setTeamsMulti(merged)
        })
        .catch(() => setTeamsMulti(operator.team ? [operator.team] : []))
        .finally(() => setTeamsLinksLoading(false))
    } else {
      setTeamsMulti(team ? [team] : teams[0] ? [teams[0]] : [])
    }

    setEmailError(null)
    setError(null)
  }, [open, operator, profiles, teams])

  // Fallback: se as equipes chegarem depois da abertura, aplica o padrão
  // apenas quando o valor atual não é válido — sem tocar no que foi digitado.
  useEffect(() => {
    if (!open || isEditing) return
    if (teams.length > 0 && team !== 'custom' && !teams.includes(team)) {
      setTeam(teams[0])
    }
  }, [open, isEditing, teams, team])

  // Fallback análogo para o perfil de acesso padrão.
  useEffect(() => {
    if (!open || isEditing || profileId) return
    if (profiles.length > 0) {
      const defaultProfile = profiles.find((p) => p.name === 'Técnico N1') || profiles[0]
      if (defaultProfile) setProfileId(defaultProfile.id)
    }
  }, [open, isEditing, profiles, profileId])

  // Carrega as equipes (filas) que o gestor acompanha via supervisor_team_links
  useEffect(() => {
    if (!open || !operator || operator.role !== 'gestor') {
      setSupervisedTeams([])
      return
    }
    let cancelled = false
    getSupervisorTeamLinksBySupervisor(operator.id)
      .then((links) => {
        if (cancelled) return
        const names: string[] = []
        for (const link of links) {
          if (link.active === false) continue
          const name = link.expand?.team?.name || (typeof link.team === 'string' ? link.team : '')
          if (name && !names.includes(name)) names.push(name)
        }
        setSupervisedTeams(names)
      })
      .catch(() => {
        if (!cancelled) setSupervisedTeams([])
      })
    return () => {
      cancelled = true
    }
  }, [open, operator])

  const handleEmailChange = (value: string) => {
    setEmail(value)
    // Revalida em tempo real somente depois que um erro já foi mostrado,
    // para o aviso sumir assim que o e-mail ficar válido.
    setEmailError((prev) => {
      if (!prev) return null
      const trimmed = value.trim()
      if (!trimmed) return 'O e-mail de acesso é obrigatório.'
      return EMAIL_REGEX.test(trimmed)
        ? null
        : 'Informe um e-mail válido (ex.: operador@empresa.com.br).'
    })
  }

  const handleEmailBlur = () => {
    const trimmed = email.trim()
    if (!trimmed) {
      setEmailError('O e-mail de acesso é obrigatório.')
      return
    }
    if (!EMAIL_REGEX.test(trimmed)) {
      setEmailError('Informe um e-mail válido (ex.: operador@empresa.com.br).')
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()

    if (!firstName.trim()) {
      setError('O Nome é obrigatório.')
      return
    }

    const trimmedEmail = email.trim()
    if (!trimmedEmail) {
      setEmailError('O e-mail de acesso é obrigatório.')
      setError('O e-mail de acesso é obrigatório.')
      return
    }
    if (!EMAIL_REGEX.test(trimmedEmail)) {
      setEmailError('Informe um e-mail válido (ex.: operador@empresa.com.br).')
      setError('Informe um e-mail válido.')
      return
    }

    const finalTeam = team === 'custom' ? customTeam.trim() : team

    // Map profile to legacy role for PB hooks compatibility
    const selectedProfile = profiles.find((p) => p.id === profileId)
    let mappedRole = 'tecnico'
    if (selectedProfile?.is_system || selectedProfile?.name.toLowerCase().includes('admin')) {
      mappedRole = 'admin'
    } else if (
      selectedProfile?.name.toLowerCase().includes('supervisor') ||
      selectedProfile?.name.toLowerCase().includes('gestor')
    ) {
      mappedRole = 'gestor'
    }

    try {
      setSaving(true)
      setError(null)

      const payload: any = {
        first_name: firstName.trim(),
        last_name: lastName.trim(),
        email: email.trim().toLowerCase(),
        team: finalTeam,
        type,
        extension: extension.trim(),
        mobile: mobile.trim(),
        phone: mobile.trim(),
        role: mappedRole,
        active,
        position: position.trim() || 'Operador',
      }

      if (profileId && profileId.trim()) {
        payload.profile_id = profileId.trim()
      }

      // Sem senha no payload: o backend gera a senha aleatória e envia o
      // e-mail de primeiro acesso com login, senha e link do portal.
      const saved = await onSave(payload)

      // Sincroniza os vínculos multi-equipe APÓS gravar o operador
      // (na criação o id só existe depois do onSave — vem do retorno de onSave,
      // nunca do lastSavedOperatorId, que só é preenchido em edição).
      if (canEditOperatorTeams) {
        const savedId =
          (isEditing && operator ? operator.id : '') ||
          (typeof saved === 'string'
            ? saved
            : saved && typeof saved === 'object' && 'id' in saved
              ? saved.id
              : '') ||
          lastSavedOperatorId.current ||
          ''
        if (savedId) {
          await syncOperatorTeams(savedId, teamsMulti)
        }
      }
      onOpenChange(false)
    } catch (err: any) {
      setError(getErrorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh] flex flex-col p-0 gap-0 overflow-hidden">
        <DialogHeader className="px-6 pt-6 pb-4 border-b border-border bg-card">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-blue-100 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300">
              <UserCheck className="h-6 w-6" />
            </div>
            <div>
              <DialogTitle className="text-xl font-bold">
                {isEditing ? `Editar Operador: ${operator.name}` : 'Cadastrar Novo Operador'}
              </DialogTitle>
              <DialogDescription className="text-xs text-muted-foreground mt-0.5">
                {isEditing
                  ? 'Atualize os dados cadastrais, perfil de acesso e configurações do operador.'
                  : 'Crie uma nova conta de operador com acesso ao sistema PocketBase.'}
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        {!isEditing && !permissions.isAdmin && (
          <div className="p-4 mx-6 mt-4 rounded-lg bg-amber-50 text-amber-800 border border-amber-200 text-xs">
            Apenas usuários com perfil Administrador têm permissão para cadastrar novos operadores.
          </div>
        )}

        <form onSubmit={handleSubmit} className="flex-1 flex flex-col min-h-0">
          <div className="flex-1 overflow-y-auto px-6 py-4 space-y-4">
            {error && (
              <div className="flex items-center gap-2 p-3 rounded-lg bg-red-50 text-red-700 border border-red-200 text-xs dark:bg-red-950/50 dark:border-red-900 dark:text-red-300">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {/* Identificação */}
            <div className="space-y-3">
              <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Dados Pessoais & Login
              </h4>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="first-name" className="text-xs font-semibold">
                    Nome <span className="text-red-500">*</span>
                  </Label>
                  <Input
                    id="first-name"
                    required
                    placeholder="Ex: Carlos"
                    value={firstName}
                    onChange={(e) => setFirstName(e.target.value)}
                    disabled={saving}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="last-name" className="text-xs font-semibold">
                    Sobrenome
                  </Label>
                  <Input
                    id="last-name"
                    placeholder="Ex: Eduardo Silva"
                    value={lastName}
                    onChange={(e) => setLastName(e.target.value)}
                    disabled={saving}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="email" className="text-xs font-semibold flex items-center gap-1.5">
                  <Mail className="h-3.5 w-3.5 text-muted-foreground" />
                  E-mail de Acesso (Login) <span className="text-red-500">*</span>
                </Label>
                <Input
                  id="email"
                  type="email"
                  inputMode="email"
                  autoComplete="off"
                  required
                  placeholder="operador@empresa.com.br"
                  value={email}
                  onChange={(e) => handleEmailChange(e.target.value)}
                  onBlur={handleEmailBlur}
                  aria-invalid={!!emailError}
                  aria-describedby={emailError ? 'email-error' : undefined}
                  className={emailError ? 'border-red-500 focus-visible:ring-red-500' : undefined}
                  disabled={saving}
                />
                {emailError && (
                  <p id="email-error" className="text-xs text-red-600 dark:text-red-400">
                    {emailError}
                  </p>
                )}
              </div>

              {/* Credenciais de primeiro acesso */}
              {!isEditing && (
                <div className="flex items-start gap-2 text-xs text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/40 p-3 rounded-lg border border-blue-200 dark:border-blue-900">
                  <Mail className="h-4 w-4 shrink-0 mt-0.5 text-blue-600 dark:text-blue-400" />
                  <div>
                    <p className="font-semibold">Credenciais enviadas por e-mail</p>
                    <p className="text-[11px] text-muted-foreground mt-0.5">
                      A senha de primeiro acesso será gerada automaticamente pelo sistema e enviada
                      por e-mail para o operador, junto com o link do portal. Nada é exibido em
                      tela. No primeiro login, ele deverá cadastrar uma nova senha pessoal.
                    </p>
                  </div>
                </div>
              )}
            </div>

            {/* Atribuição e Perfil */}
            <div className="space-y-3 pt-2 border-t border-border">
              <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Perfil de Acesso & Equipe
              </h4>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label
                    htmlFor="profile"
                    className="text-xs font-semibold flex items-center gap-1.5"
                  >
                    <Shield className="h-3.5 w-3.5 text-muted-foreground" />
                    Perfil de Acesso <span className="text-red-500">*</span>
                  </Label>
                  <Select value={profileId} onValueChange={setProfileId} disabled={saving}>
                    <SelectTrigger id="profile">
                      <SelectValue placeholder="Selecione um perfil..." />
                    </SelectTrigger>
                    <SelectContent>
                      {profiles.map((p) => (
                        <SelectItem key={p.id} value={p.id}>
                          <div className="flex items-center gap-2">
                            <span>{p.name}</span>
                            {p.is_system && (
                              <span className="text-[10px] text-amber-600 dark:text-amber-400 font-medium">
                                (Admin)
                              </span>
                            )}
                          </div>
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="position" className="text-xs font-semibold">
                    Cargo / Função
                  </Label>
                  <Input
                    id="position"
                    placeholder="Ex: Analista de Suporte N2"
                    value={position}
                    onChange={(e) => setPosition(e.target.value)}
                    disabled={saving}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="team" className="text-xs font-semibold">
                    Equipe Principal
                  </Label>
                  <Select value={team} onValueChange={setTeam} disabled={saving}>
                    <SelectTrigger id="team">
                      <SelectValue placeholder="Selecione a equipe principal..." />
                    </SelectTrigger>
                    <SelectContent>
                      {teams.map((t) => (
                        <SelectItem key={t} value={t}>
                          {t}
                        </SelectItem>
                      ))}
                      <SelectItem value="custom">+ Outra equipe...</SelectItem>
                    </SelectContent>
                  </Select>

                  {team === 'custom' && (
                    <Input
                      placeholder="Digite o nome da equipe..."
                      value={customTeam}
                      onChange={(e) => setCustomTeam(e.target.value)}
                      className="mt-2 text-xs"
                      disabled={saving}
                    />
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="type" className="text-xs font-semibold">
                    Tipo de Atendimento
                  </Label>
                  <Select
                    value={type}
                    onValueChange={(v) => setType(v as OperatorType)}
                    disabled={saving}
                  >
                    <SelectTrigger id="type">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Interno">Interno (Service Desk / Mesa)</SelectItem>
                      <SelectItem value="Externo">Externo (Campo / Visitas Técnicas)</SelectItem>
                      <SelectItem value="Misto">Misto (Interno + Externo)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              {/* Multi-equipe: vínculos operador ↔ equipes (muitos-para-muitos) */}
              <div className="space-y-1.5 pt-1">
                <Label className="text-xs font-semibold">Equipes do Operador</Label>
                <p className="text-[11px] text-muted-foreground">
                  O operador atende chamados de todas as equipes marcadas. A Equipe Principal
                  permanece como fallback para integrações existentes.
                </p>
                {teamsLinksLoading ? (
                  <div className="text-xs text-muted-foreground py-1">Carregando equipes…</div>
                ) : (
                  <div
                    className={
                      'flex flex-wrap gap-1.5 rounded-lg border border-border p-2.5' +
                      (canEditOperatorTeams ? '' : ' opacity-70')
                    }
                    role="group"
                    aria-label="Equipes do operador"
                  >
                    {teams.map((t) => {
                      const checked = teamsMulti.includes(t)
                      return (
                        <button
                          key={t}
                          type="button"
                          role="checkbox"
                          aria-checked={checked}
                          disabled={saving || !canEditOperatorTeams}
                          onClick={() => toggleTeamMulti(t)}
                          className={
                            'inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ' +
                            (checked
                              ? 'border-primary bg-primary text-primary-foreground'
                              : 'bg-background text-foreground border-border hover:bg-accent')
                          }
                        >
                          <Check className={'h-3 w-3' + (checked ? '' : ' invisible')} />
                          {t}
                        </button>
                      )
                    })}
                    {teamsMulti
                      .filter((n) => !teams.includes(n))
                      .map((t) => (
                        <span
                          key={t}
                          className="inline-flex items-center gap-1.5 rounded-full border border-dashed border-border px-3 py-1 text-xs text-muted-foreground"
                          title="Equipe sem fila correspondente (fora do padrão)"
                        >
                          <Check className="h-3 w-3" />
                          {t}
                        </span>
                      ))}
                  </div>
                )}
                {!canEditOperatorTeams && (
                  <p className="text-[11px] text-amber-700 dark:text-amber-400 flex items-center gap-1">
                    <Lock className="h-3 w-3" />
                    Sem permissão para editar as equipes deste operador (requer &quot;Equipes dos
                    Operadores&quot;).
                  </p>
                )}
              </div>
            </div>

            {/* Contato & Telefonia */}
            <div className="space-y-3 pt-2 border-t border-border">
              <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Contato & Ramal
              </h4>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label
                    htmlFor="extension"
                    className="text-xs font-semibold flex items-center gap-1.5"
                  >
                    <Phone className="h-3.5 w-3.5 text-muted-foreground" />
                    Ramal
                  </Label>
                  <Input
                    id="extension"
                    placeholder="Ex: 4022"
                    value={extension}
                    onChange={(e) => setExtension(e.target.value)}
                    disabled={saving}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label
                    htmlFor="mobile"
                    className="text-xs font-semibold flex items-center gap-1.5"
                  >
                    <Phone className="h-3.5 w-3.5 text-muted-foreground" />
                    Celular / WhatsApp
                  </Label>
                  <Input
                    id="mobile"
                    placeholder="(11) 98765-4321"
                    value={mobile}
                    onChange={(e) => setMobile(e.target.value)}
                    disabled={saving}
                  />
                </div>
              </div>
            </div>

            {/* Equipes que acompanha (somente supervisores/gestores) */}
            {operator?.role === 'gestor' && (
              <div className="p-3 rounded-xl border border-sky-200 bg-sky-50/60 dark:border-sky-900 dark:bg-sky-950/30">
                <div className="flex items-center gap-1.5">
                  <UsersRound className="h-3.5 w-3.5 shrink-0 text-sky-700 dark:text-sky-400" />
                  <p className="text-xs font-semibold text-sky-800 dark:text-sky-300">
                    Equipes que acompanha
                  </p>
                </div>
                {supervisedTeams.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    {supervisedTeams.map((teamName) => (
                      <Badge
                        key={teamName}
                        variant="outline"
                        className="text-[11px] font-medium border-sky-300 text-sky-800 dark:border-sky-800 dark:text-sky-300"
                      >
                        {teamName}
                      </Badge>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground mt-1.5">Sem equipes</p>
                )}
              </div>
            )}

            {/* Status Ativo */}
            <div className="flex items-center justify-between p-3 rounded-xl bg-muted/40 border border-border">
              <div className="space-y-0.5">
                <Label htmlFor="active-toggle" className="text-xs font-semibold cursor-pointer">
                  Status da Conta
                </Label>
                <p className="text-[11px] text-muted-foreground">
                  Operadores inativos não conseguem realizar login nem receber chamados.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span
                  className={`text-xs font-medium ${active ? 'text-emerald-600' : 'text-slate-400'}`}
                >
                  {active ? 'Ativo' : 'Inativo'}
                </span>
                <Switch
                  id="active-toggle"
                  checked={active}
                  onCheckedChange={setActive}
                  disabled={saving}
                />
              </div>
            </div>
          </div>

          <DialogFooter className="px-6 py-3 border-t border-border bg-card flex justify-between items-center">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={saving}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              className="bg-primary hover:bg-primary/90 text-primary-foreground font-semibold"
              disabled={saving || (!isEditing && !permissions.isAdmin)}
            >
              {saving ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Salvando...
                </>
              ) : isEditing ? (
                'Salvar Alterações'
              ) : (
                'Cadastrar Operador'
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
