import { useEffect, useRef } from 'react'
import { createReadSignal } from '@/services/chat-central'

/**
 * Marca a conversa como lida no servidor (confirmação de leitura) quando
 * ela está ABERTA E VISÍVEL:
 * - ao montar (conversa selecionada/aba aberta);
 * - quando chega mensagem nova (lastMessageCount muda);
 * - quando o usuário volta para a aba (document.visibilityState='visible').
 * NÃO marca quando o documento está oculto (aba em segundo plano) — o sinal
 * só dispara ao voltar. Falha de rede é silenciosa (sinal efêmero).
 */
export function useChatReadReceipts(
  conversationId: string,
  enabled: boolean,
  lastMessageCount: number,
  sessionToken?: string | null,
): void {
  const signalRef = useRef<(() => Promise<void>) | null>(null)
  const markRef = useRef<() => void>(() => {})

  // Um signal por conversa (closure segura no id). O token da sessão React é
  // repassado — o authStore pode estar limpo (rotinas de segurança do portal).
  useEffect(() => {
    signalRef.current =
      conversationId && enabled ? createReadSignal(conversationId, sessionToken) : null
    return () => {
      signalRef.current = null
    }
  }, [conversationId, enabled, sessionToken])

  markRef.current = () => {
    if (document.visibilityState === 'hidden') return
    void signalRef.current?.()
  }

  // Abriu a conversa → marca.
  useEffect(() => {
    if (!conversationId || !enabled) return
    markRef.current()
  }, [conversationId, enabled])

  // Chegou mensagem nova com a conversa aberta → marca de novo.
  useEffect(() => {
    if (!conversationId || !enabled || lastMessageCount === 0) return
    markRef.current()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastMessageCount])

  // Voltou para a aba com a conversa aberta → marca de novo.
  useEffect(() => {
    if (!conversationId || !enabled) return
    const onVisible = () => {
      if (document.visibilityState === 'visible') markRef.current()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [conversationId, enabled])
}
