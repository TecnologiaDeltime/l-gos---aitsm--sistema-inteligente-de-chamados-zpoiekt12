import { useEffect, useRef, useState } from 'react'
import {
  CHAT_TYPING_TTL_MS,
  readTypingState,
  type ChatConversationTypingState,
  type ChatTypingState,
} from '@/services/chat-central'

/**
 * Indicador "Digitando..." derivado do realtime da conversa (subscribe no
 * registro de chat_conversations). Expira sozinho CHAT_TYPING_TTL_MS depois
 * do último sinal (heartbeat de ~3s do frontend, TTL de 8s no cliente).
 */
export function useChatTypingIndicator(
  conversation: ChatConversationTypingState | null | undefined,
  viewerId: string,
): ChatTypingState | null {
  const [typing, setTyping] = useState<ChatTypingState | null>(null)
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null)

  useEffect(() => {
    const update = () => setTyping(readTypingState(conversation, viewerId))
    update()
    // Verifica expiração a cada 1s (o indicador some ~8s após o último sinal,
    // mesmo sem novo evento realtime).
    timerRef.current = setInterval(update, 1000)
    return () => {
      if (timerRef.current) clearInterval(timerRef.current)
      timerRef.current = null
    }
  }, [conversation, viewerId])

  return typing
}

/** Label do indicador, no idioma do sistema. */
export function typingLabel(typing: ChatTypingState | null): string {
  if (!typing) return ''
  const name = typing.name.trim()
  return name ? `${name} está digitando…` : 'Digitando…'
}

export const CHAT_TYPING_TTL = CHAT_TYPING_TTL_MS
