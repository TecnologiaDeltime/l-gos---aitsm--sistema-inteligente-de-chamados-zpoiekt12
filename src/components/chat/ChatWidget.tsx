import { useEffect, useRef, useState } from 'react'
import { MessageCircle, X, Send, Sparkles, Loader2, Headset } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import { useAuth } from '@/hooks/use-auth'
import {
  sendChatMessage,
  requestChatHandoff,
  getChatVisitorContext,
  ChatMessageRecord,
  ChatSessionResponse,
} from '@/services/chat-central'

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
  const scrollRef = useRef<HTMLDivElement>(null)
  const { user } = useAuth()

  const visitor = getChatVisitorContext({ supportMode, authUserName: user?.name })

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
    sendChatMessage(conversationId, '')
      .then((res) => {
        setStatus(res.status)
        setMessages(res.messages)
      })
      .catch(() => {})
  }, [open, greeted, conversationId])

  const handleSend = async () => {
    const text = draft.trim()
    if (!text || sending) return
    setSending(true)
    setDraft('')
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
      const res = await sendChatMessage(conversationId, text)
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
      await requestChatHandoff(conversationId, 'Solicitado pelo visitante no chat.')
      const res = await sendChatMessage(conversationId, '')
      setStatus(res.status)
      setMessages(res.messages)
    } catch {
      /* silencioso — a IA já respondeu na conversa */
    } finally {
      setSending(false)
    }
  }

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
                </div>
              </div>
            ))}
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
              onChange={(e) => setDraft(e.target.value)}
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
        aria-label={open ? 'Fechar atendimento' : 'Abrir atendimento via chat'}
        className="size-14 rounded-full shadow-lg"
      >
        <MessageCircle className="size-6" />
      </Button>
    </div>
  )
}
