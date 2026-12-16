import { useCallback, useEffect, useRef, useState } from 'react'
import { MessageCircle, X, Send, Sparkles, Loader2, Headset } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import { useAuth } from '@/hooks/use-auth'
import { pb } from '@/lib/pocketbase/client'
import {
  sendChatMessage,
  requestChatHandoff,
  getChatVisitorContext,
  createTypingSignal,
  chatMyMessageIsRead,
  type ChatConversationTypingState,
} from '@/services/chat-central'
import { useChatTypingIndicator, typingLabel } from '@/hooks/use-chat-typing-indicator'
import { useChatReadReceipts } from '@/hooks/use-chat-read-receipts'
import { ChatReadTicks, chatReadTicksLabel } from '@/components/chat/ChatReadTicks'
import type { ChatMessageRecord, ChatSessionResponse } from '@/services/chat-central'

const GREETING =
  'Olá! 👋 Eu sou o assistente virtual da central de atendimento. Como posso te ajudar hoje? Posso abrir um chamado, dar notícias de um chamado existente ou chamar um atendente pra você — é só conversar comigo.'

interface ChatWidgetProps {
  /** Empresa selecionada no modo suporte do admin (impersonação) — chat oculto */
  supportMode?: boolean
}

export function ChatWidget({ supportMode = false }: ChatWidgetProps) {
  const [open, setOpen] = useState(false)
  const [messages, setMessages] = useState<ChatMessageRecord[]>([])
  const [conversationId, setConversationId] = useState('')
  const [status, setStatus] = useState<ChatSessionResponse['status'] | null>(null)
  const [draft, setDraft] = useState('')
  const [sending, setSending] = useState(false)
  const [greeted, setGreeted] = useState(false)
  const [conversationMeta, setConversationMeta] = useState<ChatConversationTypingState | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const typingSignalRef = useRef<((typing: boolean) => Promise<void>) | null>(null)
  const { user, token } = useAuth()

  // A sessão do portal vive no contexto React (useAuth) — o authStore do
  // PocketBase pode ser limpo por rotinas de segurança sem que a sessão acabe.
  // Sem o token do contexto, o balão some silenciosamente e os envios dariam 401.
  const sessionToken = token ?? undefined

  const visitor = getChatVisitorContext({
    supportMode,
    authUserName: user?.name,
    token,
  })

  const refreshTyping = useCallback(async (id: string) => {
    try {
      const meta = await getChatConversationMeta(id)
      setConversationMeta(meta)
    } catch {
      /* indicador é efêmero — falha é silenciosa */
    }
  }, [])

  useEffect(() => {
    if (!supportMode) sessionStorage.removeItem('chat_conversation_id')
    const saved = sessionStorage.getItem('chat_conversation_id')
    if (saved) setConversationId(saved)
  }, [supportMode])

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight })
  }, [messages, open])

  // Ao abrir pela primeira vez, recupera o estado da conversa (a saudação é
  // gravada pelo hook de backend na criação).
  useEffect(() => {
    if (!open || greeted) return
    setGreeted(true)
    if (!conversationId) return
    sendChatMessage(conversationId, '', sessionToken)
      .then((res) => {
        setStatus(res.status)
        setMessages(res.messages)
      })
      .catch(() => {})
  }, [open, greeted, conversationId])

  // Realtime: subscribe na conversa para o indicador de digitação do operador
  // (typing_* muda via hook) e nas mensagens novas.
  useEffect(() => {
    if (!open || !conversationId) return
    let unsubConv: (() => void) | undefined
    let unsubMsgs: (() => void) | undefined
    let cancelled = false
    ;(async () => {
      try {
        unsubConv = await pb.collection('chat_conversations').subscribe(conversationId, () => {
          refreshTyping(conversationId)
        })
        unsubMsgs = await pb.collection('chat_messages').subscribe('*', () => {
          // mensagem nova do operador: o indicador cai no próximo refresh
          refreshTyping(conversationId)
        })
      } catch {
        /* realtime indisponível — indicador só fica obsoleto */
      }
    })()
    return () => {
      cancelled = true
      void unsubConv?.()
      void unsubMsgs?.()
    }
  }, [open, conversationId, refreshTyping])

  const handleSend = async () => {
    const text = draft.trim()
    if (!text || sending) return
    setSending(true)
    setDraft('')
    typingSignalRef.current?.(false)
    setMessages((prev) => [
      ...prev,
      {
        id: `local-${Date.now()}`,
        sender: 'visitor',
        author_name: 'Você',
        content: text,
        created: '',
      },
    ])
    try {
      const res = await sendChatMessage(conversationId, text, sessionToken)
      setConversationId(res.conversation_id)
      sessionStorage.setItem('chat_conversation_id', res.conversation_id)
      setStatus(res.status)
      setMessages(res.messages)
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          sender: 'ai',
          author_name: 'Assistente',
          content: 'Ops, tive um probleminha pra enviar. Pode tentar de novo?',
          created: '',
        },
      ])
    } finally {
      setSending(false)
    }
  }

  const handleRequestOperator = async () => {
    if (!conversationId || sending) return
    setSending(true)
    try {
      await requestChatHandoff(conversationId, 'Solicitado pelo visitante no chat.', sessionToken)
      const res = await sendChatMessage(conversationId, '', sessionToken)
      setStatus(res.status)
      setMessages(res.messages)
    } catch {
      /* silencioso — a IA já respondeu na conversa */
    } finally {
      setSending(false)
    }
  }

  const handleDraftChange = (value: string) => {
    setDraft(value)
    if (!conversationId) return
    if (!typingSignalRef.current)
      typingSignalRef.current = createTypingSignal(conversationId, sessionToken)
    if (value.trim()) typingSignalRef.current(true)
  }

  const typing = useChatTypingIndicator(
    conversationMeta,
    '', // o widget nunca é o operador — sem viewerId para esconder
  )
  const typingText = typing?.side === 'operator' ? typingLabel(typing) : ''

  // Confirmação de leitura: com o chat aberto e o documento visível, marca como
  // lida ao abrir, ao chegar mensagem nova e ao voltar para a aba. O servidor
  // resolve o lado (visitante) pela sessão — nunca confia no body.
  useChatReadReceipts(conversationId, !!conversationId && open, messages.length, sessionToken)

  const myLastRead = (m: ChatMessageRecord) =>
    m.sender === 'visitor' ? chatMyMessageIsRead(conversationMeta, 'visitor', m.created) : null

  if (!visitor || visitor.supportMode) return null

  return (
    <div className="fixed bottom-4 right-4 z-50 flex flex-col items-end gap-3 print:hidden">
      {open && (
        <div className="flex h-[min(70dvh,560px)] w-[min(92vw,400px)] flex-col overflow-hidden rounded-2xl border bg-card shadow-xl">
          <header className="flex items-center justify-between gap-2 bg-amber-500 px-4 py-3 text-amber-950">
            <div className="flex items-center gap-2">
              <Sparkles className="size-4" aria-hidden />
              <div className="leading-tight">
                <p className="text-sm font-semibold">Atendimento</p>
                <p className="text-xs opacity-80">Assistente virtual</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Fechar chat"
              className="rounded-md p-1 hover:bg-amber-600/40"
            >
              <X className="size-4" />
            </button>
          </header>

          <div
            ref={scrollRef}
            className="flex-1 space-y-3 overflow-y-auto p-4"
            role="log"
            aria-live="polite"
          >
            {messages.length === 0 ? (
              <div className="flex justify-start">
                <div className="max-w-[85%] rounded-2xl rounded-bl-sm bg-muted px-3 py-2 text-sm">
                  <p className="mb-0.5 text-[11px] font-semibold opacity-70">Assistente Virtual</p>
                  {GREETING}
                </div>
              </div>
            ) : null}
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
                    'max-w-[85%] rounded-2xl px-3 py-2 text-sm whitespace-pre-wrap break-words',
                    m.sender === 'visitor'
                      ? 'rounded-br-sm bg-amber-500 text-amber-950'
                      : 'rounded-bl-sm bg-muted text-foreground',
                  )}
                >
                  {m.sender !== 'visitor' && (
                    <p className="mb-0.5 text-[11px] font-semibold opacity-70">{m.author_name}</p>
                  )}
                  {m.content}
                  {(() => {
                    const read = myLastRead(m)
                    return read === null ? null : (
                      <span
                        className="mt-1 flex items-center justify-end gap-1 text-[10px]"
                        title={chatReadTicksLabel(read)}
                      >
                        <ChatReadTicks read={read} />
                        <span className="sr-only">{chatReadTicksLabel(read)}</span>
                      </span>
                    )
                  })()}
                </div>
              </div>
            ))}
            {typingText && (
              <div
                className="flex items-center gap-1.5 text-xs text-muted-foreground"
                role="status"
                aria-live="polite"
              >
                <span className="flex gap-0.5" aria-hidden>
                  <span className="size-1.5 animate-bounce rounded-full bg-muted-foreground" />
                  <span className="size-1.5 animate-bounce rounded-full bg-muted-foreground [animation-delay:150ms]" />
                  <span className="size-1.5 animate-bounce rounded-full bg-muted-foreground [animation-delay:300ms]" />
                </span>
                {typingText}
              </div>
            )}
            {sending && (
              <div className="flex justify-start">
                <div className="rounded-2xl rounded-bl-sm bg-muted px-3 py-2">
                  <Loader2 className="size-4 animate-spin text-muted-foreground" aria-hidden />
                </div>
              </div>
            )}
          </div>

          {status === 'waiting_operator' && (
            <p className="border-t px-4 py-2 text-xs text-muted-foreground">
              Sua conversa está na fila para o próximo atendente disponível. 👍
            </p>
          )}
          {status === 'with_operator' && (
            <p className="flex items-center gap-1.5 border-t px-4 py-2 text-xs text-muted-foreground">
              <Headset className="size-3.5" aria-hidden /> Um atendente está com você agora.
            </p>
          )}

          <div className="flex items-center gap-2 border-t p-3">
            <span className="sr-only" id="chat-input-label">
              Mensagem
            </span>
            <Input
              aria-labelledby="chat-input-label"
              value={draft}
              onChange={(e) => handleDraftChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault()
                  handleSend()
                }
              }}
              placeholder="Escreva sua mensagem…"
              disabled={sending || status === 'closed'}
            />
            <Button
              size="icon"
              onClick={handleSend}
              disabled={sending || !draft.trim()}
              aria-label="Enviar mensagem"
            >
              <Send className="size-4" />
            </Button>
          </div>
          {status !== 'with_operator' && status !== 'waiting_operator' && (
            <button
              type="button"
              onClick={handleRequestOperator}
              className="px-4 pb-3 text-left text-xs text-muted-foreground underline-offset-2 hover:underline"
            >
              Prefiro falar com um atendente
            </button>
          )}
        </div>
      )}

      <Button
        size="lg"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label={open ? 'Fechar atendimento via chat' : 'Abrir atendimento via chat'}
        className="size-14 rounded-full shadow-lg"
      >
        <MessageCircle className="size-6" />
      </Button>
    </div>
  )
}

/** Busca o estado de digitação (e status) da conversa para o widget. */
async function getChatConversationMeta(id: string): Promise<ChatConversationTypingState | null> {
  const rec = await pb.collection('chat_conversations').getOne(id, {
    fields: 'typing_side,typing_user_id,typing_name,typing_at,read_operator_at,read_visitor_at',
  })
  return {
    typing_side: rec?.typing_side,
    typing_user_id: rec?.typing_user_id,
    typing_name: rec?.typing_name,
    typing_at: rec?.typing_at,
    read_operator_at: rec?.read_operator_at,
    read_visitor_at: rec?.read_visitor_at,
  }
}
