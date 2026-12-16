import { useCallback, useEffect, useRef, useState } from 'react'
import { MessageCircle, X, Send, Loader2, Eye, ChevronDown } from 'lucide-react'
import { cn } from '@/lib/utils'
import pb from '@/lib/pocketbase/client'
import {
  getChatVisitorContext,
  sendChatMessage,
  requestChatHandoff,
  createTypingSignal,
  createReadSignal,
  chatMyMessageIsRead,
  type ChatMessageRecord,
  type ChatConversationTypingState,
} from '@/services/chat-central'
import { useChatTypingIndicator, typingLabel } from '@/hooks/use-chat-typing-indicator'
import { useAuth } from '@/hooks/use-auth'
import { Button } from '@/components/ui/button'

/**
 * Balão de chat flutuante do Portal do Cliente (primeiro atendimento por IA,
 * com handoff para operador). Também funciona NO MODO SUPORTE: quando um admin
 * visualiza o portal de um cliente, o balão aparece com o selo "modo suporte" e
 * conversa como visitante de TESTE na empresa visualizada (supportCompanyId),
 * usando a sessão de auth do admin — o ponto focal da empresa não é afetado.
 * A impersonação de COLABORADOR (modo leitura) continua escondendo o balão
 * (prop `hidden`, passada pelo CollaboratorDashboard).
 */
export function ChatWidget({
  supportMode = false,
  supportCompanyId,
  hidden = false,
}: {
  /** Admin visualizando o portal do cliente (modo suporte). */
  supportMode?: boolean
  /** Empresa do cliente sendo visualizada no modo suporte (obrigatória para abrir conversa). */
  supportCompanyId?: string | null
  /** Esconde o widget por completo (impersonação de colaborador / modo leitura). */
  hidden?: boolean
}) {
  const { user, token } = useAuth()

  const visitor = getChatVisitorContext({
    supportMode: supportMode && !hidden,
    supportCompanyId: supportMode && !hidden ? supportCompanyId : undefined,
    authUserName: user?.name,
    token,
  })

  // O chat de modo suporte só abre com empresa definida: sem ela o hook não
  // tem onde criar a conversa. Impersonação de colaborador esconde o balão.
  const visible = !!visitor && !(visitor.supportMode && !supportCompanyId) && !hidden

  const [open, setOpen] = useState(false)
  const [messages, setMessages] = useState<ChatMessageRecord[]>([])
  const [conversationId, setConversationId] = useState<string | null>(null)
  const [status, setStatus] = useState<string>('ai')
  const [input, setInput] = useState('')
  const [sending, setSending] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [conversationState, setConversationState] = useState<ChatConversationTypingState | null>(
    null,
  )
  const [hasRecoverable, setHasRecoverable] = useState(false)
  const bottomRef = useRef<HTMLDivElement>(null)
  const typingSignalRef = useRef<((typing: boolean) => Promise<void>) | null>(null)
  const [readCount, setReadCount] = useState(0)

  const mySide = 'visitor' as const

  // ---------- Armazenamento local da conversa (chave por contexto) ----------

  const storageKey = visitor
    ? visitor.supportMode
      ? `logos_chat_support_${supportCompanyId || 'none'}`
      : 'logos_chat_client'
    : null

  const loadStored = useCallback(() => {
    if (!storageKey) return null
    try {
      const raw = localStorage.getItem(storageKey)
      if (!raw) return null
      const parsed = JSON.parse(raw) as { conversationId?: string; status?: string }
      return parsed.conversationId ? parsed : null
    } catch {
      return null
    }
  }, [storageKey])

  const storeConversation = useCallback(
    (id: string | null, st: string | null) => {
      if (!storageKey) return
      try {
        if (!id) {
          localStorage.removeItem(storageKey)
          return
        }
        localStorage.setItem(storageKey, JSON.stringify({ conversationId: id, status: st }))
      } catch {
        /* ignore */
      }
    },
    [storageKey],
  )

  // ---------- Carrega conversa existente ao montar / mudar contexto ----------

  const refreshConversation = useCallback(
    async (id: string, opts?: { silent?: boolean }) => {
      if (!opts?.silent) setLoading(true)
      try {
        const res = await sendChatMessage(id, '', token, visitor?.supportCompanyId)
        setConversationId(res.conversation_id)
        setStatus(res.status)
        setMessages(res.messages || [])
        setHasRecoverable(res.status !== 'closed')
        if (res.status === 'closed') {
          storeConversation(null, null)
        } else {
          storeConversation(res.conversation_id, res.status)
        }
      } catch (err) {
        // Conversa órfã (expirada/limpa): recupera o balão para nova conversa.
        if (err instanceof Error && /não encontrada/i.test(err.message)) {
          storeConversation(null, null)
          setConversationId(null)
          setMessages([])
          setStatus('ai')
          setHasRecoverable(false)
        } else if (!opts?.silent) {
          setError(err instanceof Error ? err.message : 'Falha ao carregar o chat.')
        }
      } finally {
        if (!opts?.silent) setLoading(false)
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [token, visitor?.supportCompanyId, storeConversation],
  )

  useEffect(() => {
    if (!visible || !visitor) return
    const stored = loadStored()
    if (stored?.conversationId) {
      setConversationId(stored.conversationId)
      setStatus(stored.status || 'ai')
      setHasRecoverable(true)
      void refreshConversation(stored.conversationId, { silent: true })
    } else {
      setConversationId(null)
      setMessages([])
      setStatus('ai')
      setHasRecoverable(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, visitor?.kind, visitor?.supportMode, loadStored, refreshConversation])

  // ---------- Envio de mensagem ----------

  const handleSend = useCallback(async () => {
    const text = input.trim()
    if (!text || sending || !visitor) return
    setError(null)
    setSending(true)
    try {
      const res = await sendChatMessage(conversationId || '', text, token, visitor.supportCompanyId)
      setConversationId(res.conversation_id)
      setStatus(res.status)
      setMessages(res.messages || [])
      storeConversation(res.conversation_id, res.status)
      setHasRecoverable(res.status !== 'closed')
      setInput('')
      typingSignalRef.current?.(false)
      setReadCount((c) => c + 1)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao enviar a mensagem.')
    } finally {
      setSending(false)
    }
  }, [input, sending, visitor, conversationId, token, storeConversation])

  // ---------- Handoff ----------

  const handleHandoff = useCallback(async () => {
    if (!conversationId || sending) return
    setError(null)
    setSending(true)
    try {
      await requestChatHandoff(conversationId, 'Solicitado pelo visitante no chat.', token)
      const res = await sendChatMessage(conversationId, '', token, visitor?.supportCompanyId)
      setConversationId(res.conversation_id)
      setStatus(res.status)
      setMessages(res.messages || [])
      storeConversation(res.conversation_id, res.status)
      setReadCount((c) => c + 1)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao solicitar atendente.')
    } finally {
      setSending(false)
    }
  }, [conversationId, sending, token, visitor?.supportCompanyId, storeConversation])

  // ---------- Digitação ----------

  useEffect(() => {
    typingSignalRef.current = conversationId ? createTypingSignal(conversationId, token) : null
    return () => {
      typingSignalRef.current = null
    }
  }, [conversationId, token])

  const handleInputChange = (value: string) => {
    setInput(value)
    if (value.trim()) void typingSignalRef.current?.(true)
  }

  // ---------- Leitura ----------

  const markRead = useCallback(() => {
    if (conversationId && open && visible) {
      const signal = createReadSignal(conversationId, token)
      void signal()
    }
  }, [conversationId, open, visible, token])

  useEffect(() => {
    if (open && conversationId) markRead()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, conversationId, readCount])

  // ---------- Realtime: digitação + leitura (updates em chat_conversations) ----------

  useEffect(() => {
    if (!conversationId || !visible) return
    let cancelled = false
    const sub = pb
      .collection('chat_conversations')
      .subscribe(conversationId, (e: any) => {
        if (e?.record && !cancelled) {
          setConversationState(e.record as ChatConversationTypingState)
        }
      })
      .catch(() => {
        /* realtime é best-effort: sem ele, chat segue funcional */
      })
    return () => {
      cancelled = true
      void sub
        .then(() => pb.collection('chat_conversations').unsubscribe(conversationId))
        .catch(() => {})
    }
  }, [conversationId, visible])

  // ---------- Indicador de digitação ----------

  const typing = useChatTypingIndicator(conversationState, user?.id || '')

  // ---------- Auto-scroll ----------

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, typing])

  // ---------- Render ----------

  if (!visible || !visitor) return null

  return (
    <>
      {open && (
        <div className="fixed bottom-24 right-5 z-50 w-[92vw] max-w-sm rounded-2xl border bg-background shadow-2xl flex flex-col max-h-[70dvh] motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-2">
          {visitor.supportMode && (
            <div className="flex items-center gap-2 bg-amber-100 text-amber-900 dark:bg-amber-500/20 dark:text-amber-200 px-3 py-2 text-xs font-medium border-b">
              <Eye className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Modo suporte — testando como visitante da empresa visualizada</span>
            </div>
          )}
          <div className="flex items-center justify-between px-4 py-3 border-b">
            <div className="flex flex-col">
              <span className="text-sm font-semibold">Atendimento</span>
              <span className="text-xs text-muted-foreground">
                {status === 'closed'
                  ? 'Conversa encerrada'
                  : status === 'ai'
                    ? 'Assistente virtual'
                    : 'Com atendente'}
              </span>
            </div>
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7"
              aria-label="Fechar chat"
              onClick={() => setOpen(false)}
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
          <div className="flex-1 overflow-y-auto px-3 py-2 space-y-1" role="log" aria-live="polite">
            {loading ? (
              <div className="flex items-center justify-center py-8 text-muted-foreground">
                <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
              </div>
            ) : messages.length === 0 ? (
              <div className="py-6 px-2 text-center text-sm text-muted-foreground">
                Olá! 👋 Como podemos ajudar você hoje?
              </div>
            ) : (
              <>
                {messages.map((m) => {
                  const mine = m.sender === mySide
                  const isRead = mine && chatMyMessageIsRead(conversationState, mySide, m.created)
                  return (
                    <div key={m.id} className={cn('flex', mine ? 'justify-end' : 'justify-start')}>
                      <div
                        className={cn(
                          'max-w-[85%] rounded-2xl px-3 py-2 text-sm whitespace-pre-wrap break-words',
                          mine
                            ? 'bg-primary text-primary-foreground rounded-br-sm'
                            : 'bg-muted text-foreground rounded-bl-sm',
                        )}
                      >
                        {m.content}
                        <div
                          className={cn(
                            'mt-0.5 flex items-center justify-end gap-1 text-[10px]',
                            mine ? 'text-primary-foreground/70' : 'text-muted-foreground',
                          )}
                        >
                          {mine && (
                            <span aria-label={isRead ? 'Lida' : 'Enviada'}>
                              {isRead ? '✓✓' : '✓'}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  )
                })}
                <div ref={bottomRef} />
              </>
            )}
          </div>
          {typing && (
            <div className="px-4 pb-1 text-xs italic text-muted-foreground">
              {typingLabel(typing)}
            </div>
          )}
          {error && (
            <div className="px-4 pb-2 text-xs text-rose-600 dark:text-rose-400" role="alert">
              {error}
            </div>
          )}
          <div className="flex items-center gap-2 border-t p-2">
            <input
              value={input}
              onChange={(e) => handleInputChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault()
                  void handleSend()
                }
              }}
              placeholder={status === 'closed' ? 'Conversa encerrada' : 'Digite sua mensagem…'}
              disabled={sending || status === 'closed'}
              className="flex-1 rounded-lg border bg-transparent px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
              aria-label="Mensagem"
            />
            <Button
              size="icon"
              className="h-9 w-9 shrink-0"
              aria-label="Enviar mensagem"
              onClick={() => void handleSend()}
              disabled={sending || !input.trim() || status === 'closed'}
            >
              {sending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Send className="h-4 w-4" />
              )}
            </Button>
          </div>
          {status === 'ai' && conversationId && (
            <>
              <div className="border-t p-2">
                <Button
                  variant="outline"
                  size="sm"
                  className="w-full"
                  onClick={() => void handleHandoff()}
                  disabled={sending}
                >
                  Falar com um atendente
                </Button>
              </div>
              <div className="border-t p-2">
                <Button
                  variant="ghost"
                  size="sm"
                  className="w-full text-muted-foreground"
                  onClick={() => {
                    storeConversation(null, null)
                    setConversationId(null)
                    setMessages([])
                    setStatus('ai')
                    setHasRecoverable(false)
                    setOpen(false)
                  }}
                >
                  Encerrar e começar nova conversa
                </Button>
              </div>
            </>
          )}
        </div>
      )}
      <button
        type="button"
        onClick={() => {
          setOpen((v) => !v)
          if (!open) markRead()
        }}
        aria-label={open ? 'Fechar chat de atendimento' : 'Abrir chat de atendimento'}
        aria-expanded={open}
        className={cn(
          'fixed bottom-5 right-5 z-50 flex h-14 w-14 items-center justify-center rounded-full shadow-lg',
          'bg-primary text-primary-foreground hover:bg-primary/90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
          'motion-safe:animate-in motion-safe:fade-in motion-safe:zoom-in-50',
        )}
      >
        {open ? (
          <ChevronDown className="h-6 w-6" aria-hidden="true" />
        ) : (
          <MessageCircle className="h-6 w-6" aria-hidden="true" />
        )}
        {visitor.supportMode && (
          <span
            className="absolute -top-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full bg-amber-500 text-amber-950"
            title="Modo suporte"
          >
            <Eye className="h-3 w-3" aria-hidden="true" />
          </span>
        )}
      </button>
    </>
  )
}
