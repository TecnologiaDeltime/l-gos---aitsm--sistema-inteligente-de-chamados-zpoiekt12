import { useState, useEffect, useMemo } from 'react'
import { useToast } from '@/hooks/use-toast'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Switch } from '@/components/ui/switch'
import { Card, CardContent } from '@/components/ui/card'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion'
import {
  getAuditLogs,
  getAuditLogAuthors,
  getAuditSettings,
  saveAuditSettings,
  parseAuditValues,
  type AuditLogRecord,
  type AuditSettings,
  type AuditOrigin,
} from '@/services/audit-logs'
import { Loader2, Search, ShieldCheck, ChevronLeft, ChevronRight } from 'lucide-react'

// ============================================================================
// AuditLogTab — aba "Log de Auditoria" em Configurações.
// Lista paginada (-created) com filtros de período, tipo de ação, origem,
// autor e busca livre; valores antes/depois expansíveis; seção de configuração
// (ligar/desligar, origens, coleções monitoradas e retenção).
// ============================================================================

const PER_PAGE = 25

const ORIGIN_LABELS: Record<AuditOrigin, string> = {
  operador: 'Operador',
  automacao: 'Automação',
  agente: 'Agente',
  sistema: 'Sistema',
}

const ACTION_LABELS: Record<string, string> = {
  criacao: 'Criação',
  atualizacao: 'Atualização',
  exclusao: 'Exclusão',
}

const ACTION_VARIANTS: Record<string, string> = {
  criacao: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300',
  atualizacao: 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300',
  exclusao: 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300',
}

const ORIGIN_VARIANTS: Record<AuditOrigin, string> = {
  operador: 'bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300',
  automacao: 'bg-purple-100 text-purple-800 dark:bg-purple-950 dark:text-purple-300',
  agente: 'bg-teal-100 text-teal-800 dark:bg-teal-950 dark:text-teal-300',
  sistema: 'bg-gray-100 text-gray-800 dark:bg-gray-800 dark:text-gray-300',
}

const TRACKABLE_COLLECTIONS = [
  { collection: 'tickets', label: 'Chamados' },
  { collection: 'clients', label: 'Clientes' },
  { collection: 'companies', label: 'Empresas' },
  { collection: 'contracts', label: 'Contratos' },
  { collection: 'users', label: 'Operadores (Usuários)' },
  { collection: 'queues', label: 'Filas' },
  { collection: 'projects', label: 'Projetos' },
  { collection: 'problem_records', label: 'Problemas' },
  { collection: 'change_requests', label: 'Mudanças' },
  { collection: 'configuration_items', label: 'Itens de Configuração (CMDB)' },
]

function formatDateTime(iso: string): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (isNaN(d.getTime())) return iso
  return d.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'medium' })
}

function formatFieldName(name: string): string {
  const map: Record<string, string> = {
    name: 'Nome',
    title: 'Título',
    subject: 'Assunto',
    description: 'Descrição',
    status: 'Status',
    priority: 'Prioridade',
    email: 'E-mail',
    phone: 'Telefone',
    active: 'Ativo',
    enabled: 'Ativado',
    role: 'Perfil',
    assigned_to: 'Responsável',
    company: 'Empresa',
    client: 'Cliente',
    password: 'Senha',
  }
  return map[name] || name
}

function formatValue(value: unknown): string {
  if (value === null || value === undefined) return ''
  if (typeof value === 'boolean') return value ? 'Sim' : 'Não'
  return String(value)
}

function AuditValuesDiff({ record }: { record: AuditLogRecord }) {
  const { oldValues, newValues } = parseAuditValues(record)
  const keys = Array.from(
    new Set([...Object.keys(oldValues || {}), ...Object.keys(newValues || {})]),
  )
  if (keys.length === 0) return null
  return (
    <Accordion type="single" collapsible className="mt-2">
      <AccordionItem value="values" className="border-b-0">
        <AccordionTrigger className="py-1.5 text-xs text-muted-foreground hover:no-underline">
          Valores antes / depois ({keys.length} campo{keys.length > 1 ? 's' : ''})
        </AccordionTrigger>
        <AccordionContent>
          <div className="space-y-1.5 rounded-md bg-muted/40 p-3 text-xs">
            {keys.map((key) => {
              const oldV = formatValue((oldValues || {})[key])
              const newV = formatValue((newValues || {})[key])
              return (
                <div key={key} className="grid grid-cols-[140px_1fr] gap-2">
                  <span className="font-medium text-muted-foreground">{formatFieldName(key)}</span>
                  <span>
                    {oldV && (
                      <span className="mr-2 text-red-600 dark:text-red-400 line-through">
                        {oldV}
                      </span>
                    )}
                    {newV && <span className="text-emerald-700 dark:text-emerald-400">{newV}</span>}
                    {!oldV && !newV && <span className="text-muted-foreground">—</span>}
                  </span>
                </div>
              )
            })}
          </div>
        </AccordionContent>
      </AccordionItem>
    </Accordion>
  )
}

function AuditSettingsSection({
  settings,
  onSaved,
}: {
  settings: AuditSettings
  onSaved: (s: AuditSettings) => void
}) {
  const { toast } = useToast()
  const [saving, setSaving] = useState(false)
  const [draft, setDraft] = useState<AuditSettings>(settings)
  useEffect(() => setDraft(settings), [settings])

  const trackedMap = useMemo(() => {
    const map = new Map<string, boolean>()
    for (const item of settings.tracked_collections || []) {
      map.set(item.collection, item.enabled)
    }
    return map
  }, [settings])

  const trackedByCollection = (collection: string): boolean => trackedMap.get(collection) ?? true

  const toggleTracked = (collection: string, enabled: boolean) => {
    setDraft((prev) => {
      const list = [...(prev.tracked_collections || [])]
      const idx = list.findIndex((c) => c.collection === collection)
      if (idx >= 0) list[idx] = { collection, enabled }
      else list.push({ collection, enabled })
      return { ...prev, tracked_collections: list }
    })
  }

  const handleSave = async () => {
    setSaving(true)
    try {
      const saved = await saveAuditSettings({
        enabled: draft.enabled,
        log_operador: draft.log_operador,
        log_automacao: draft.log_automacao,
        log_agente: draft.log_agente,
        log_sistema: draft.log_sistema,
        tracked_collections: draft.tracked_collections,
        retention_days: draft.retention_days,
      })
      onSaved(saved)
      toast({ title: 'Configurações de auditoria salvas' })
    } catch {
      toast({ title: 'Erro ao salvar configurações de auditoria', variant: 'destructive' })
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card className="border-primary/30">
      <CardContent className="space-y-4 pt-4">
        <div className="flex items-center justify-between">
          <div>
            <div className="flex items-center gap-2 font-medium">
              <ShieldCheck className="h-4 w-4" /> Auditoria do sistema
            </div>
            <p className="text-sm text-muted-foreground">
              Registra tudo que acontece no Lógos AITSM — por operador, automação, agente ou sistema
              — sem gravar senhas ou credenciais.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Label htmlFor="audit-enabled" className="text-sm text-muted-foreground">
              {draft.enabled ? 'Ativada' : 'Desativada'}
            </Label>
            <Switch
              id="audit-enabled"
              checked={draft.enabled}
              onCheckedChange={(v) => setDraft({ ...draft, enabled: v })}
            />
          </div>
        </div>

        {draft.enabled && (
          <>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {(
                [
                  ['log_operador', 'Registrar operador'],
                  ['log_automacao', 'Registrar automação'],
                  ['log_agente', 'Registrar agente'],
                  ['log_sistema', 'Registrar sistema'],
                ] as const
              ).map(([field, label]) => (
                <div
                  key={field}
                  className="flex items-center justify-between rounded-md border p-2.5"
                >
                  <Label htmlFor={`audit-${field}`} className="text-sm">
                    {label}
                  </Label>
                  <Switch
                    id={`audit-${field}`}
                    checked={draft[field]}
                    onCheckedChange={(v) => setDraft({ ...draft, [field]: v })}
                  />
                </div>
              ))}
            </div>

            <div>
              <Label className="text-sm font-medium">Coleções monitoradas</Label>
              <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {TRACKABLE_COLLECTIONS.map(({ collection, label }) => (
                  <div
                    key={collection}
                    className="flex items-center justify-between rounded-md border p-2.5"
                  >
                    <span className="text-sm">{label}</span>
                    <Switch
                      id={`audit-track-${collection}`}
                      checked={trackedByCollection(collection)}
                      onCheckedChange={(v) => toggleTracked(collection, v)}
                    />
                  </div>
                ))}
              </div>
              <p className="mt-1.5 text-xs text-muted-foreground">
                Coleções fora da lista não são registradas. Desligar tudo equivale a monitorar todas
                as listadas.
              </p>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
              <div className="w-full sm:w-56">
                <Label htmlFor="audit-retention" className="text-sm">
                  Retenção dos logs (dias)
                </Label>
                <Input
                  id="audit-retention"
                  type="number"
                  min={7}
                  max={3650}
                  value={draft.retention_days}
                  onChange={(e) =>
                    setDraft({ ...draft, retention_days: parseInt(e.target.value, 10) || 90 })
                  }
                />
                <p className="mt-1 text-xs text-muted-foreground">
                  Registros mais antigos são apagados automaticamente (rotina diária às 4h).
                </p>
              </div>
              <Button onClick={handleSave} disabled={saving}>
                {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Salvar configuração
              </Button>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  )
}

export default function AuditLogTab() {
  const [settings, setSettings] = useState<AuditSettings | null>(null)
  const [settingsLoading, setSettingsLoading] = useState(true)
  const [logs, setLogs] = useState<AuditLogRecord[]>([])
  const [totalItems, setTotalItems] = useState(0)
  const [totalPages, setTotalPages] = useState(1)
  const [loading, setLoading] = useState(true)

  const [startDate, setStartDate] = useState('')
  const [endDate, setEndDate] = useState('')
  const [actionType, setActionType] = useState('')
  const [origin, setOrigin] = useState<AuditOrigin | ''>('')
  const [author, setAuthor] = useState('')
  const [search, setSearch] = useState('')
  const [appliedSearch, setAppliedSearch] = useState('')
  const [page, setPage] = useState(1)

  const [authors, setAuthors] = useState<string[]>([])

  useEffect(() => {
    getAuditSettings()
      .then(setSettings)
      .catch(() => {})
      .finally(() => setSettingsLoading(false))
    getAuditLogAuthors()
      .then(setAuthors)
      .catch(() => {})
  }, [])

  useEffect(() => {
    setLoading(true)
    getAuditLogs({
      startDate: startDate || undefined,
      endDate: endDate || undefined,
      actionType: actionType || undefined,
      origin: origin || undefined,
      author: author === 'all' ? undefined : author || undefined,
      search: appliedSearch || undefined,
      page,
      perPage: PER_PAGE,
    })
      .then((res) => {
        setLogs(res.items)
        setTotalItems(res.totalItems)
        setTotalPages(Math.max(1, res.totalPages))
      })
      .catch(() => {
        setLogs([])
        setTotalItems(0)
        setTotalPages(1)
      })
      .finally(() => setLoading(false))
  }, [startDate, endDate, actionType, origin, author, appliedSearch, page])

  const hasActiveFilters =
    !!startDate || !!endDate || !!actionType || !!origin || !!author || !!appliedSearch

  const clearFilters = () => {
    setStartDate('')
    setEndDate('')
    setActionType('')
    setOrigin('')
    setAuthor('')
    setSearch('')
    setAppliedSearch('')
    setPage(1)
  }

  return (
    <div className="space-y-4" data-testid="audit-log-tab">
      {settingsLoading ? (
        <div className="flex items-center justify-center py-8 text-muted-foreground">
          <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Carregando configuração…
        </div>
      ) : settings ? (
        <AuditSettingsSection settings={settings} onSaved={setSettings} />
      ) : null}

      {/* Filtros */}
      <Card>
        <CardContent className="grid gap-3 pt-4 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <Label htmlFor="audit-start">Data inicial</Label>
            <Input
              id="audit-start"
              type="date"
              value={startDate}
              onChange={(e) => {
                setPage(1)
                setStartDate(e.target.value)
              }}
            />
          </div>
          <div>
            <Label htmlFor="audit-end">Data final</Label>
            <Input
              id="audit-end"
              type="date"
              value={endDate}
              onChange={(e) => {
                setPage(1)
                setEndDate(e.target.value)
              }}
            />
          </div>
          <div>
            <Label htmlFor="audit-action-type">Tipo de ação</Label>
            <Select
              value={actionType || 'all'}
              onValueChange={(v) => {
                setPage(1)
                setActionType(v === 'all' ? '' : v)
              }}
            >
              <SelectTrigger id="audit-action-type">
                <SelectValue placeholder="Todas" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todas</SelectItem>
                <SelectItem value="criacao">Criação</SelectItem>
                <SelectItem value="atualizacao">Atualização</SelectItem>
                <SelectItem value="exclusao">Exclusão</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label htmlFor="audit-origin">Origem</Label>
            <Select
              value={origin || 'all'}
              onValueChange={(v) => {
                setPage(1)
                setOrigin(v === 'all' ? '' : (v as AuditOrigin))
              }}
            >
              <SelectTrigger id="audit-origin">
                <SelectValue placeholder="Todas" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todas</SelectItem>
                <SelectItem value="operador">Operador</SelectItem>
                <SelectItem value="automacao">Automação</SelectItem>
                <SelectItem value="agente">Agente</SelectItem>
                <SelectItem value="sistema">Sistema</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label htmlFor="audit-author">Autor</Label>
            <Select
              value={author || 'all'}
              onValueChange={(v) => {
                setPage(1)
                setAuthor(v === 'all' ? '' : v)
              }}
            >
              <SelectTrigger id="audit-author">
                <SelectValue placeholder="Todos" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todos</SelectItem>
                {authors.map((name) => (
                  <SelectItem key={name} value={name}>
                    {name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label htmlFor="audit-search">Busca livre</Label>
            <div className="flex gap-2">
              <Input
                id="audit-search"
                placeholder="Descrição, entidade, rótulo ou ID…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    setPage(1)
                    setAppliedSearch(search)
                  }
                }}
              />
              <Button
                variant="outline"
                size="icon"
                aria-label="Aplicar busca"
                onClick={() => {
                  setPage(1)
                  setAppliedSearch(search)
                }}
              >
                <Search className="h-4 w-4" />
              </Button>
            </div>
          </div>
          {hasActiveFilters && (
            <div className="sm:col-span-2 lg:col-span-3">
              <Button variant="ghost" size="sm" onClick={clearFilters}>
                Limpar filtros
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Lista de logs */}
      <Card>
        <CardContent className="pt-4">
          {loading ? (
            <div className="flex items-center justify-center py-8 text-muted-foreground">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Carregando logs…
            </div>
          ) : logs.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">
              Nenhum registro encontrado para os filtros atuais.
            </p>
          ) : (
            <div className="space-y-2">
              {logs.map((log) => (
                <div key={log.id} className="rounded-lg border p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    {log.action_type && ACTION_LABELS[log.action_type] && (
                      <span
                        className={`rounded-full px-2 py-0.5 text-xs font-medium ${ACTION_VARIANTS[log.action_type] || ''}`}
                      >
                        {ACTION_LABELS[log.action_type]}
                      </span>
                    )}
                    {log.origin && ORIGIN_LABELS[log.origin] && (
                      <span
                        className={`rounded-full px-2 py-0.5 text-xs font-medium ${ORIGIN_VARIANTS[log.origin] || ''}`}
                      >
                        {ORIGIN_LABELS[log.origin]}
                      </span>
                    )}
                    <span className="text-sm font-medium">
                      {log.actor_name || 'Desconhecido'}
                      {log.actor_role ? (
                        <span className="ml-1 text-xs font-normal text-muted-foreground">
                          ({log.actor_role})
                        </span>
                      ) : null}
                    </span>
                    <span className="ml-auto text-xs text-muted-foreground">
                      {formatDateTime(log.created)}
                    </span>
                  </div>
                  <p className="mt-1.5 text-sm text-muted-foreground">
                    {log.description || log.action || '—'}
                  </p>
                  <AuditValuesDiff record={log} />
                </div>
              ))}
            </div>
          )}

          {/* Paginação */}
          {totalItems > PER_PAGE && (
            <div className="mt-4 flex items-center justify-between">
              <p className="text-xs text-muted-foreground">
                Página {page} de {totalPages} — {totalItems} registro(s)
              </p>
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={page <= 1 || loading}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  <ChevronLeft className="h-4 w-4" /> Anterior
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={page >= totalPages || loading}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                >
                  Próxima <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
