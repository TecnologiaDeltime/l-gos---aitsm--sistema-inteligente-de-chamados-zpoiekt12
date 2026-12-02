import { useState, useEffect } from 'react'
import {
  Shield,
  UserPlus,
  RefreshCw,
  Search,
  Building2,
  Users,
  CheckCircle2,
  AlertCircle,
  ExternalLink,
  Copy,
  Send,
  Loader2,
} from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useToast } from '@/hooks/use-toast'
import {
  getClientPortalAccessManagement,
  generatePortalUser,
  resendPortalUserCredentials,
  ClientPortalAccessItem,
} from '@/services/client-portal'

export default function ClientPortalSettingsTab() {
  const { toast } = useToast()
  const [loading, setLoading] = useState(true)
  const [data, setData] = useState<ClientPortalAccessItem[]>([])
  const [searchTerm, setSearchTerm] = useState('')

  // Modal para gerar/atribuir acesso
  const [createModalOpen, setCreateModalOpen] = useState(false)
  const [selectedClient, setSelectedClient] = useState<ClientPortalAccessItem | null>(null)
  const [userName, setUserName] = useState('')
  const [userEmail, setUserEmail] = useState('')
  const [userRole, setUserRole] = useState<'cliente_gestor' | 'cliente_solicitante'>(
    'cliente_gestor',
  )
  const [submitting, setSubmitting] = useState(false)
  // Reenvio de credenciais (gera senha nova no backend e envia por e-mail)
  const [resendingId, setResendingId] = useState<string | null>(null)

  const loadData = async () => {
    try {
      setLoading(true)
      const clients = await getClientPortalAccessManagement()
      setData(clients)
    } catch (err: any) {
      toast({
        title: 'Erro ao carregar dados do portal',
        description: err?.message || 'Falha na comunicação com o backend.',
        variant: 'destructive',
      })
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadData()
  }, [])

  const filteredClients = data.filter(
    (c) =>
      c.company.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      c.company.cnpj?.includes(searchTerm) ||
      c.portalUsers.some((u) => u.email.toLowerCase().includes(searchTerm.toLowerCase())),
  )

  const handleOpenCreateModal = (client: ClientPortalAccessItem) => {
    setSelectedClient(client)
    // Se tiver contato focal point, pré-preenche
    const focal = client.contacts.find((ct) => ct.isFocalPoint) || client.contacts[0]
    if (focal) {
      setUserName(focal.name)
      setUserEmail(focal.email)
    } else {
      setUserName(`${client.company.name} (Gestor)`)
      setUserEmail(client.company.email || '')
    }
    setUserRole('cliente_gestor')
    setCreateModalOpen(true)
  }

  const handleGenerateUser = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!selectedClient) return
    try {
      setSubmitting(true)
      // v0.0.609 — a senha NÃO é definida no frontend: o backend gera a senha
      // aleatória e envia o e-mail de primeiro acesso (login + senha + link).
      const res = await generatePortalUser({
        companyId: selectedClient.company.id,
        name: userName,
        email: userEmail,
        role: userRole,
      })
      toast({
        title:
          res.email_sent === false
            ? 'Acesso provisionado, mas e-mail não enviado'
            : 'Acesso provisionado com sucesso!',
        description: res.message,
        variant: res.email_sent === false ? 'destructive' : 'default',
      })
      setCreateModalOpen(false)
      loadData()
    } catch (err: any) {
      toast({
        title: 'Erro ao criar usuário',
        description: err?.message || 'Falha ao processar solicitação.',
        variant: 'destructive',
      })
    } finally {
      setSubmitting(false)
    }
  }

  // v0.0.609 — reenvio de credenciais do ponto focal: SEM senha no frontend.
  // O backend gera a nova senha, atualiza o registro e envia o e-mail inline.
  const handleResendCredentials = async (usr: { id: string; name: string }) => {
    try {
      setResendingId(usr.id)
      const res = await resendPortalUserCredentials(usr.id)
      toast({
        title:
          res.email_sent === false
            ? 'Credenciais reenviadas, mas e-mail não enviado'
            : 'Credenciais enviadas por e-mail',
        description: res.message || `Novas credenciais enviadas para o e-mail de ${usr.name}.`,
        variant: res.email_sent === false ? 'destructive' : 'default',
      })
      loadData()
    } catch (err: any) {
      toast({
        title: 'Erro ao reenviar credenciais',
        description: err?.message || 'Falha ao reenviar credenciais.',
        variant: 'destructive',
      })
    } finally {
      setResendingId(null)
    }
  }

  const copyToClipboard = (text: string, label: string) => {
    navigator.clipboard.writeText(text)
    toast({ title: `${label} copiado!`, description: text })
  }

  return (
    <div className="space-y-6">
      <Card className="border-amber-500/20 shadow-sm">
        <CardHeader>
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div>
              <CardTitle className="text-xl flex items-center gap-2">
                <Shield className="h-5 w-5 text-amber-500" />
                Gestão do Portal do Cliente
              </CardTitle>
              <CardDescription>
                Controle de acessos, provisionamento automático e pontos focais do Portal do
                Cliente.
              </CardDescription>
            </div>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={loadData}
                disabled={loading}
                className="gap-2"
              >
                <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
                Atualizar
              </Button>
              <Button
                size="sm"
                className="bg-amber-600 hover:bg-amber-700 text-white gap-2"
                onClick={() => window.open('/portal', '_blank')}
              >
                <ExternalLink className="h-4 w-4" />
                Acessar Portal
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="rounded-lg bg-amber-500/10 border border-amber-500/30 p-4 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-3">
            <CheckCircle2 className="h-5 w-5 text-amber-600 flex-shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="font-semibold text-sm">Regra de Provisionamento Imediato</p>
              <p>
                Todo cliente cadastrado em <strong>Empresas/Clientes</strong> recebe imediatamente
                um usuário gestor do portal. Aqui você visualiza todos os acessos gerados, cria
                usuários adicionais para solicitantes ou pontos focais e reenvia credenciais — a
                senha é gerada automaticamente pelo sistema e enviada por e-mail, nunca exibida em
                tela.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Filtrar por empresa, CNPJ ou e-mail de acesso..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="pl-9"
              />
            </div>
          </div>

          {loading ? (
            <div className="py-12 text-center text-sm text-muted-foreground">
              <RefreshCw className="h-6 w-6 animate-spin mx-auto mb-2 text-amber-500" />
              Carregando clientes e acessos do portal...
            </div>
          ) : filteredClients.length === 0 ? (
            <div className="py-12 text-center text-sm text-muted-foreground border rounded-lg">
              Nenhum cliente encontrado.
            </div>
          ) : (
            <div className="space-y-4">
              {filteredClients.map((client) => {
                const hasUsers = client.portalUsers.length > 0
                return (
                  <div
                    key={client.company.id}
                    className="border rounded-lg p-4 bg-card hover:border-amber-500/40 transition-colors space-y-3"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border-b pb-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <Building2 className="h-4 w-4 text-amber-500" />
                          <span className="font-bold text-base">{client.company.name}</span>
                          {hasUsers ? (
                            <Badge
                              variant="outline"
                              className="bg-emerald-500/10 text-emerald-600 border-emerald-500/30 text-xs"
                            >
                              Acesso Ativo ({client.portalUsers.length})
                            </Badge>
                          ) : (
                            <Badge
                              variant="outline"
                              className="bg-rose-500/10 text-rose-600 border-rose-500/30 text-xs"
                            >
                              Sem Acesso
                            </Badge>
                          )}
                        </div>
                        <p className="text-xs text-muted-foreground mt-0.5">
                          {client.company.cnpj
                            ? `CNPJ: ${client.company.cnpj}`
                            : 'CNPJ não informado'}
                          {client.company.email ? ` • E-mail: ${client.company.email}` : ''}
                          {` • Horas contratadas: ${client.company.hours_contracted || 0}h`}
                        </p>
                      </div>

                      <div className="flex items-center gap-2 self-start sm:self-auto">
                        <Button
                          size="sm"
                          variant="outline"
                          className="border-amber-500/50 bg-amber-500/10 hover:bg-amber-500/20 text-amber-800 dark:text-amber-300 gap-1.5 font-semibold text-xs"
                          title="Acessar o portal com a visão desta empresa (Modo Suporte Administrador)"
                          onClick={() => {
                            sessionStorage.setItem('itsm_portal_support_company', client.company.id)
                            window.open(`/portal?company=${client.company.id}`, '_blank')
                          }}
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                          Acessar como Cliente
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          className="border-amber-500/30 hover:bg-amber-500/10 text-amber-700 dark:text-amber-300 gap-1.5"
                          onClick={() => handleOpenCreateModal(client)}
                        >
                          <UserPlus className="h-4 w-4" />
                          Criar/Liberar Usuário
                        </Button>
                      </div>
                    </div>

                    {/* Lista de usuários de acesso ao portal */}
                    <div className="space-y-2">
                      <p className="text-xs font-semibold text-muted-foreground flex items-center gap-1.5">
                        <Users className="h-3.5 w-3.5" />
                        Usuários com Acesso ao Portal:
                      </p>
                      {client.portalUsers.length === 0 ? (
                        <p className="text-xs italic text-muted-foreground pl-2">
                          Nenhum usuário de portal gerado ainda. Clique em "Criar/Liberar Usuário"
                          acima.
                        </p>
                      ) : (
                        <div className="grid gap-2 sm:grid-cols-2 md:grid-cols-3">
                          {client.portalUsers.map((usr) => (
                            <div
                              key={usr.id}
                              className="border rounded-md p-2.5 bg-muted/30 text-xs flex flex-col justify-between gap-2"
                            >
                              <div>
                                <div className="flex items-center justify-between gap-1">
                                  <span className="font-semibold truncate">{usr.name}</span>
                                  <Badge
                                    className={
                                      usr.role === 'cliente_gestor'
                                        ? 'bg-amber-500/15 text-amber-600 border-amber-500/30 text-[10px]'
                                        : 'bg-blue-500/15 text-blue-600 border-blue-500/30 text-[10px]'
                                    }
                                  >
                                    {usr.role === 'cliente_gestor' ? 'Ponto Focal' : 'Solicitante'}
                                  </Badge>
                                </div>
                                <p className="text-muted-foreground truncate select-all">
                                  {usr.email}
                                </p>
                              </div>

                              <div className="flex items-center gap-1.5 pt-1 border-t">
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  className="h-7 text-[11px] px-2 gap-1 text-muted-foreground hover:text-foreground"
                                  onClick={() => copyToClipboard(usr.email, 'E-mail de acesso')}
                                >
                                  <Copy className="h-3 w-3" />
                                  Copiar
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  className="h-7 text-[11px] px-2 gap-1 text-sky-600 hover:text-sky-700"
                                  title="Reenviar credenciais por e-mail (gera nova senha)"
                                  disabled={resendingId === usr.id}
                                  onClick={() => handleResendCredentials(usr)}
                                >
                                  {resendingId === usr.id ? (
                                    <Loader2 className="h-3 w-3 animate-spin" />
                                  ) : (
                                    <Send className="h-3 w-3" />
                                  )}
                                  Reenviar credenciais
                                </Button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Contatos / Pontos Focais Cadastrados */}
                    {client.contacts.length > 0 && (
                      <div className="pt-2 text-xs text-muted-foreground flex flex-wrap gap-2 items-center">
                        <span className="font-semibold">Pontos Focais da Empresa:</span>
                        {client.contacts.map((ct) => (
                          <Badge
                            key={ct.id}
                            variant="secondary"
                            className={
                              ct.isFocalPoint
                                ? 'border-amber-500/40 text-amber-700 dark:text-amber-300'
                                : ''
                            }
                          >
                            {ct.name} ({ct.email}) {ct.isFocalPoint && '★'}
                          </Badge>
                        ))}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Modal Criar/Liberar Usuário */}
      <Dialog open={createModalOpen} onOpenChange={setCreateModalOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Liberar Acesso ao Portal</DialogTitle>
            <DialogDescription>
              {selectedClient?.company.name} — Crie ou atualize credenciais para um ponto focal ou
              solicitante.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleGenerateUser} className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold">Nome Completo</label>
              <Input
                required
                value={userName}
                onChange={(e) => setUserName(e.target.value)}
                placeholder="Ex: João Silva"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold">E-mail de Login</label>
              <Input
                type="email"
                required
                value={userEmail}
                onChange={(e) => setUserEmail(e.target.value)}
                placeholder="Ex: joao@cliente.com.br"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold">Perfil de Acesso no Portal</label>
              <Select value={userRole} onValueChange={(v: any) => setUserRole(v)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="cliente_gestor">
                    Ponto Focal / Gestor (Aprova/Reprova chamados e vê métricas)
                  </SelectItem>
                  <SelectItem value="cliente_solicitante">
                    Solicitante Padrão (Abre chamados e acompanha andamento)
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="rounded-lg bg-sky-500/10 border border-sky-500/30 p-3 text-xs text-sky-900 dark:text-sky-200">
              Uma senha aleatória será gerada pelo sistema e enviada por e-mail junto com o link de
              acesso ao portal. A senha não é exibida em tela.
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setCreateModalOpen(false)}>
                Cancelar
              </Button>
              <Button
                type="submit"
                disabled={submitting}
                className="bg-amber-600 hover:bg-amber-700 text-white"
              >
                {submitting ? 'Salvando...' : 'Liberar Acesso Imediato'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
