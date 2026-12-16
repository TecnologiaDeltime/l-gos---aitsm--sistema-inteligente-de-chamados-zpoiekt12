import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  ArrowLeft,
  Headset,
  MessageCircle,
  RefreshCw,
  Send,
  Bot,
  User,
  CircleDot,
  Link2,
  DoorOpen,
  ArrowRightLeft,
} from 'lucide-react'
import pb from '@/lib/pocketbase/client'
import { useAuth } from '@/hooks/use-auth'
import { usePermissions } from '@/hooks/use-permissions'
import { ChatTransferDialog } from '@/components/chat/ChatTransferDialog'
import {
  closeChatConversation,
  createTypingSignal,
  sendOperatorChatMessage,
  takeOverChatConversation,
  transferChatConversation,
} from '@/services/chat-central'
import { useChatTypingIndicator, typingLabel } from '@/hooks/use-chat-typing-indicator'
import { useChatReadReceipts } from '@/hooks/use-chat-read-receipts'
import { chatMyMessageIsRead } from '@/services/chat-central'
import { ChatReadTicks, chatReadTicksLabel } from '@/components/chat/ChatReadTicks'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import { formatDateTime } from '@/lib/date-format'

export interface ChatConversationRecord {
  id: string
  company: string
  company_label?: string
  visitor_kind: 'client' | 'collaborator'
  visitor_label: string
  status: 'ai' | 'waiting_operator' | 'with_operator' | 'closed'
  operator: string
  operator_name: string
  ticket: string
  handoff_reason: string
  last_message_at: string
  read_operator_at?: string
  read_visitor_at?: string
  typing_side?: string
  typing_user_id?: string
  typing_name?: string
  typing_at?: string
  expand?: {
    company?: { trade_name?: string; legal_name?: string }
    ticket?: { title?: string; ticket_number?: string }
    operator?: { id: string; name?: string }
  }
}

interface ChatMessage {
  id: string
  sender: 'visitor' | 'ai' | 'operator'
  author_name: string
  content: string
  created: string
}

const STATUS_META: Record<string, { label: string; className: string }> = {
  ai: {
    label: 'IA',
    className: 'bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/30',
  },
  waiting_operator: {
    label: 'Aguardando operador',
    className: 'bg-red-500/15 text-red-700 dark:text-red-400 border-red-500/30',
  },
  with_operator: {
    label: 'Em atendimento',
    className: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30',
  },
  closed: { label: 'Encerrada', className: 'bg-muted text-muted-foreground border-transparent' },
}

export function ConversationStatusBadge({ status }: { status: string }) {
  const meta = STATUS_META[status] ?? STATUS_META.ai
  return (
    <Badge variant="outline" className={meta.className}>
      {meta.label}
    </Badge>
  )
}

export default function ChatCentralPage() {
  const { user } = useAuth()
  const { canAccessItem } = usePermissions()
  const navigate = useNavigate()
  const canOperate = canAccessItem('atendimento', 'chat_attendance_operate')

  const [conversations, setConversations] = useState<ChatConversationRecord[]>([])
  const [selectedId, setSelectedId] = useState('')
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [draft, setDraft] = useState('')
  const [loading, setLoading] = useState(true)
  const [sending, setSending] = useState(false)
  const [toast, setToast] = useState('')
  const [scope, setScope] = useState<'mine' | 'all'>('mine')
  const [transferOpen, setTransferOpen] = useState(false)
  const typingSignalRef = useRef<((typing: boolean) => Promise<void>) | null>(null)

  const loadConversations = useCallback(async () => {
    try {
      const recs = await pb.collection('chat_conversations').getList(1, 100, {
        sort: '-last_message_at',
        expand: 'company,ticket,operator',
      })
      setConversations(recs.items as unknown as ChatConversationRecord[])
    } catch {
      /* regras fechadas: só via hook? — tratamos abaixo */
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    loadConversations()
  }, [loadConversations])

  // Realtime: atualiza lista e mensagens abertas.
  useEffect(() => {
    const subs = [
      pb.collection('chat_conversations').subscribe('*', () => loadConversations()),
      pb.collection('chat_messages').subscribe('*', (e) => {
        const convId = (e.record as unknown as { conversation: string }).conversation
        if (convId === selectedId) {
          loadMessages(selectedId)
        }
      }),
    ]
    return () => {
      subs.forEach((p) => p.then((unsub) => unsub()).catch(() => {}))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, loadConversations])

  const loadMessages = useCallback(async (convId: string) => {
    if (!convId) return
    try {
      const recs = await pb.collection('chat_messages').getFullList({
        filter: `conversation='${convId}'`,
        sort: 'created',
      })
      setMessages(recs as unknown as ChatMessage[])
    } catch {
      setMessages([])
    }
  }, [])

  const handleSelect = (conv: ChatConversationRecord) => {
    setSelectedId(conv.id)
    loadMessages(conv.id)
  }

  // Escritas SEMPRE via hook (createRule/updateRule fechados nas coleções de chat):
  // o PocketBase rejeitaria pb.collection().create/update direto do navegador.
  const handleTakeOver = async () => {
    if (!selectedId) return
    try {
      await takeOverChatConversation(selectedId)
      setToast('Você assumiu a conversa.')
      loadMessages(selectedId)
      loadConversations()
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Não foi possível assumir a conversa.')
    }
  }

  const handleSendOperatorMessage = async () => {
    const text = draft.trim()
    if (!text || !selectedId) return
    setSending(true)
    setDraft('')
    // O indicador de quem envia sai na hora (o hook também limpa no backend).
    typingSignalRef.current?.(false)
    try {
      await sendOperatorChatMessage(selectedId, text)
      loadMessages(selectedId)
      loadConversations()
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Não foi possível enviar sua resposta.')
    } finally {
      setSending(false)
    }
  }

  const handleCloseConversation = async () => {
    if (!selectedId) return
    try {
      await closeChatConversation(selectedId)
      setToast('Conversa encerrada.')
      loadConversations()
      loadMessages(selectedId)
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Não foi possível encerrar a conversa.')
    }
  }

  const selected = conversations.find((c) => c.id === selectedId) ?? null

  // Sinal de digitação: cria por conversa selecionada (closure segura no id).
  useEffect(() => {
    typingSignalRef.current = selectedId ? createTypingSignal(selectedId) : null
    return () => {
      typingSignalRef.current = null
    }
  }, [selectedId])

  const handleDraftChange = (value: string) => {
    setDraft(value)
    if (value.trim() && typingSignalRef.current) typingSignalRef.current(true)
  }

  const typing = useChatTypingIndicator(selected, user?.id || '')
  const typingText = typingLabel(typing)

  // Confirmação de leitura: com a conversa aberta (e o documento visível),
  // marca como lida ao abrir, ao chegar mensagem nova e ao voltar para a aba.
  useChatReadReceipts(selectedId, !!selectedId && selected?.status !== 'closed', messages.length)

  const readTicksInfo = (m: ChatMessage) => {
    if (!selected) return null
    const isMine = m.sender === 'operator' && m.author_name === (user?.name || '')
    if (!isMine) return null
    // Só mensagens persistentes (com created) têm leitura resolvida.
    const read = chatMyMessageIsRead(selected, 'operator', m.created)
    return { read }
  }

  // "Minhas": conversas sob responsabilidade do operador + fila (aguardando
  // operador, ainda sem responsável). "Todas": visão de supervisão.
  const visibleConversations =
    scope === 'all'
      ? conversations
      : conversations.filter(
          (c) => c.operator === user?.id || (c.status === 'waiting_operator' && !c.operator),
        )

  const canTransferSelected =
    !!selected &&
    !!user &&
    canOperate &&
    selected.status !== 'closed' &&
    selected.status !== 'ai' &&
    (selected.operator === user.id ||
      (selected.status === 'waiting_operator' && !selected.operator))

  const handleTransfer = async (targetId: string, _targetName: string, note: string) => {
    if (!selectedId) return
    await transferChatConversation(selectedId, targetId, note)
    setToast('Conversa transferida com sucesso.')
    loadConversations()
    if (selectedId) loadMessages(selectedId)
  }

  return (
    <>
      {toast && (
        <div
          role="status"
          className="fixed bottom-4 left-1/2 z-50 -translate-x-1/2 rounded-md bg-foreground px-4 py-2 text-sm text-background shadow-lg"
        >
          {toast}
        </div>
      )}
      <div className="flex h-[calc(100dvh-9rem)] flex-col gap-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Button variant="ghost" size="icon" onClick={() => navigate('/')} aria-label="Voltar">
              <ArrowLeft className="size-4" />
            </Button>
            <div>
              <h1 className="flex items-center gap-2 text-lg font-semibold">
                <Headset className="size-5 text-amber-500" aria-hidden /> Central de Atendimento via
                Chat
              </h1>
              <p className="text-sm text-muted-foreground">
                Conversas de clientes nos portais (cliente e ponto focal), com assistente virtual de
                primeiro atendimento.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <div
              className="flex items-center rounded-md border p-0.5 text-xs"
              role="group"
              aria-label="Filtro de conversas"
            >
              <button
                type="button"
                onClick={() => setScope('mine')}
                aria-pressed={scope === 'mine'}
                className={cn(
                  'rounded-sm px-2.5 py-1 transition-colors',
                  scope === 'mine' ? 'bg-accent font-medium' : 'text-muted-foreground',
                )}
              >
                Minhas
              </button>
              <button
                type="button"
                onClick={() => setScope('all')}
                aria-pressed={scope === 'all'}
                className={cn(
                  'rounded-sm px-2.5 py-1 transition-colors',
                  scope === 'all' ? 'bg-accent font-medium' : 'text-muted-foreground',
                )}
              >
                Todas
              </button>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={loadConversations}
              aria-label="Atualizar lista"
            >
              <RefreshCw className="size-4" aria-hidden />
            </Button>
          </div>
        </div>

        <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 lg:grid-cols-[340px_1fr]">
          {/* Lista de conversas */}
          <div className="flex min-h-0 flex-col overflow-hidden rounded-xl border bg-card">
            <div className="border-b px-4 py-3 text-sm font-semibold">
              {scope === 'mine' ? 'Minhas conversas' : 'Todas as conversas'}
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">
              {loading ? (
                <p className="p-4 text-sm text-muted-foreground">Carregando…</p>
              ) : conversations.length === 0 ? (
                <p className="p-4 text-sm text-muted-foreground">
                  Nenhuma conversa ainda. Assim que um cliente abrir o chat nos portais, ela aparece
                  aqui.
                </p>
              ) : (
                visibleConversations.map((c) => {
                  const company = c.expand?.company
                  const label = company?.trade_name || company?.legal_name || c.visitor_label
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => handleSelect(c)}
                      className={cn(
                        'w-full border-b px-4 py-3 text-left transition-colors hover:bg-accent/50',
                        selectedId === c.id && 'bg-accent',
                      )}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-sm font-medium">{label}</span>
                        <ConversationStatusBadge status={c.status} />
                      </div>
                      {c.expand?.operator?.name && (
                        <p className="mt-1 truncate text-xs text-muted-foreground">
                          Resp.: {c.expand.operator.name}
                        </p>
                      )}
                      <p className="mt-1 truncate text-xs text-muted-foreground">
                        {c.visitor_kind === 'collaborator' ? 'Colaborador' : 'Cliente'} ·{' '}
                        {c.visitor_label}
                      </p>
                      {c.expand?.ticket && (
                        <p className="mt-1 flex items-center gap-1 text-xs text-amber-600 dark:text-amber-400">
                          <Link2 className="size-3" aria-hidden /> Chamado{' '}
                          {c.expand.ticket.ticket_number ?? ''}
                        </p>
                      )}
                      <p className="mt-1 text-[11px] text-muted-foreground">
                        {formatDateTime(c.last_message_at)}
                      </p>
                    </button>
                  )
                })
              )}
            </div>
          </div>

          {/* Conversa em split view */}
          <div className="flex min-h-0 flex-col overflow-hidden rounded-xl border bg-card">
            {!selected ? (
              <div className="flex h-full flex-col items-center justify-center gap-2 p-8 text-center">
                <MessageCircle className="size-8 text-muted-foreground" aria-hidden />
                <p className="text-sm text-muted-foreground">
                  Selecione uma conversa à esquerda para visualizar.
                </p>
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold">
                      {selected.expand?.company?.trade_name ||
                        selected.expand?.company?.legal_name ||
                        selected.visitor_label}
                    </span>
                    <ConversationStatusBadge status={selected.status} />
                    {selected.operator && selected.operator !== user?.id && (
                      <span className="text-xs text-muted-foreground">
                        Responsável: {selected.expand?.operator?.name || 'outro operador'}
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {canTransferSelected && (
                      <Button size="sm" variant="outline" onClick={() => setTransferOpen(true)}>
                        <ArrowRightLeft className="size-4" aria-hidden /> Transferir
                      </Button>
                    )}
                    {selected.status === 'waiting_operator' && canOperate && (
                      <Button size="sm" onClick={handleTakeOver}>
                        <CircleDot className="size-4" aria-hidden /> Assumir conversa
                      </Button>
                    )}
                    {selected.status === 'waiting_operator' && !canOperate && (
                      <span className="text-xs text-muted-foreground">
                        Somente leitura (sem permissão de operação)
                      </span>
                    )}
                    {selected.ticket ? (
                      <Button size="sm" variant="outline" asChild>
                        <Link to={`/tickets/${selected.ticket}`}>Ver chamado vinculado</Link>
                      </Button>
                    ) : (
                      canOperate && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => navigate(`/chamados/novo?from_chat=${selected.id}`)}
                        >
                          <DoorOpen className="size-4" aria-hidden /> Criar chamado a partir da
                          conversa
                        </Button>
                      )
                    )}
                    {selected.status !== 'closed' && canOperate && (
                      <Button size="sm" variant="ghost" onClick={handleCloseConversation}>
                        Encerrar
                      </Button>
                    )}
                  </div>
                </div>

                {typingText && (
                  <div
                    className="flex items-center gap-1.5 px-4 pt-2 text-xs text-muted-foreground"
                    role="status"
                    aria-live="polite"
                  >
                    <span className="flex gap-0.5" aria-hidden>
                      <span className="size-1.5 animate-bounce rounded-full bg-muted-foreground [animation-delay:0ms]" />
                      <span className="size-1.5 animate-bounce rounded-full bg-muted-foreground [animation-delay:150ms]" />
                      <span className="size-1.5 animate-bounce rounded-full bg-muted-foreground [animation-delay:300ms]" />
                    </span>
                    {typingText}
                  </div>
                )}
                <div
                  className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4"
                  role="log"
                  aria-label="Mensagens da conversa"
                >
                  {messages.map((m) => (
                    <div
                      key={m.id}
                      className={cn(
                        'flex w-full',
                        m.sender === 'visitor' ? 'justify-end' : 'justify-start',
                      )}
                    >
                      <div
                        className={cn(
                          'max-w-[80%] rounded-2xl px-3 py-2 text-sm whitespace-pre-wrap break-words',
                          m.sender === 'visitor'
                            ? 'rounded-br-sm bg-amber-500 text-amber-950'
                            : m.sender === 'operator'
                              ? 'rounded-bl-sm bg-emerald-500/90 text-emerald-950'
                              : 'rounded-bl-sm bg-muted text-foreground',
                        )}
                      >
                        <p className="mb-0.5 flex items-center gap-1 text-[11px] font-semibold opacity-70">
                          {m.sender === 'ai' ? (
                            <Bot className="size-3" aria-hidden />
                          ) : m.sender === 'operator' ? (
                            <User className="size-3" aria-hidden />
                          ) : null}
                          {m.author_name || (m.sender === 'ai' ? 'Assistente Virtual' : '')}
                        </p>
                        {m.content}
                        {(() => {
                          const ticks = readTicksInfo(m)
                          return ticks ? (
                            <span
                              className="mt-1 flex items-center justify-end gap-1 text-[10px]"
                              title={chatReadTicksLabel(ticks.read)}
                            >
                              <ChatReadTicks read={ticks.read} />
                              <span className="sr-only">{chatReadTicksLabel(ticks.read)}</span>
                            </span>
                          ) : null
                        })()}
                      </div>
                    </div>
                  ))}
                </div>

                {canOperate && selected.status !== 'closed' && (
                  <div className="flex items-center gap-2 border-t p-3">
                    <span id="op-msg-label" className="sr-only">
                      Responder
                    </span>
                    <Input
                      aria-labelledby="op-msg-label"
                      value={draft}
                      onChange={(e) => handleDraftChange(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault()
                          handleSendOperatorMessage()
                        }
                      }}
                      placeholder={
                        selected.status === 'with_operator'
                          ? 'Responder ao cliente…'
                          : 'Escreva para assumir e responder…'
                      }
                      disabled={sending}
                    />
                    <Button
                      size="icon"
                      onClick={handleSendOperatorMessage}
                      disabled={sending || !draft.trim()}
                      aria-label="Enviar resposta"
                    >
                      <Send className="size-4" />
                    </Button>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>
      <ChatTransferDialog
        open={transferOpen}
        onOpenChange={setTransferOpen}
        visitorLabel={selected?.visitor_label || ''}
        currentOperatorId={user?.id || ''}
        onConfirm={handleTransfer}
      />
    </>
  )
}
