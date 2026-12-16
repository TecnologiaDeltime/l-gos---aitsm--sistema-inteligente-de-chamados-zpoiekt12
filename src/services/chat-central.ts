import pb from '@/lib/pocketbase/client'
import { useAuth } from '@/hooks/use-auth'

/** Base do backend (VITE_POCKETBASE_URL) — o frontend nunca hospeda /backend. */
const API_BASE = (import.meta.env.VITE_POCKETBASE_URL || window.location.origin).replace(/\/$/, '')

export type ChatSender = 'visitor' | 'ai' | 'operator'

export interface ChatMessageRecord {
  id: string
  sender: ChatSender
  author_name: string
  content: string
  created: string
}

export interface ChatSessionResponse {
  conversation_id: string
  status: 'ai' | 'waiting_operator' | 'with_operator' | 'closed'
  ticket_id: string
  messages: ChatMessageRecord[]
}

export type ChatVisitorContext = {
  kind: 'client' | 'collaborator'
  label: string
  /** true quando o admin está apenas visualizando o portal (modo suporte): chat desabilitado */
  supportMode: boolean
}

/**
 * Resolve o contexto do visitante do chat:
 * - Portal do Cliente (/portal): usuário autenticado (cliente / admin em modo suporte).
 * - Portal do Colaborador (/portal/colaborador): sessão de portal_collaborators.
 * Em modo suporte (impersonação/visualização), o chat fica desabilitado.
 */
export function getChatVisitorContext(
  opts: { supportMode?: boolean; authUserName?: string } = {},
): ChatVisitorContext | null {
  const isCollaboratorRoute = window.location.pathname.startsWith('/portal/colaborador')

  if (isCollaboratorRoute) {
    const name = sessionStorage.getItem('itsm_collaborator_name') || 'Colaborador'
    return { kind: 'collaborator', label: name, supportMode: false }
  }

  // Portal do Cliente: usa o token de auth do PocketBase (operador no modo suporte
  // não abre conversa — o chat é ocultado via `supportMode`).
  if (!pb.authStore.isValid) return null
  return {
    kind: 'client',
    label: opts.authUserName || 'Cliente',
    supportMode: !!opts.supportMode,
  }
}

/** Cria/recupera a conversa e envia uma mensagem do visitante. */
export async function sendChatMessage(
  conversationId: string,
  message: string,
): Promise<ChatSessionResponse> {
  const token = pb.authStore.token
  const res = await fetch(`${API_BASE}/backend/v1/chat/session`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ conversation_id: conversationId, message }),
  })
  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    throw new Error(err.error || 'Falha ao enviar a mensagem.')
  }
  return res.json()
}

/** Solicita transferência para operador humano (a IA avisa na conversa). */
export async function requestChatHandoff(conversationId: string, reason: string): Promise<void> {
  const token = pb.authStore.token
  await fetch(`${API_BASE}/backend/v1/chat/handoff`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ conversation_id: conversationId, reason }),
  })
}

// ---------- Transferência entre operadores (Central de Atendimento) ----------

/** Operador elegível a receber transferência de conversa. */
export interface ChatTransferOperator {
  id: string
  name: string
  email: string
  online: boolean
  last_activity?: string
  avatar?: string
}

/** Lista os operadores elegíveis a receber transferência (têm chat_attendance_operate). */
export async function listChatTransferOperators(): Promise<ChatTransferOperator[]> {
  const token = pb.authStore.token
  const res = await fetch(`${API_BASE}/backend/v1/chat/operators`, {
    method: 'GET',
    headers: { Authorization: `Bearer ${token}` },
  })
  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    throw new Error(err.error || 'Falha ao carregar a lista de operadores.')
  }
  const data = await res.json()
  return (data.operators || []) as ChatTransferOperator[]
}

/**
 * Transfere a conversa para outro operador: a propriedade muda para o destino
 * (que recebe notificação in-app) e o cliente vê a mensagem automática na conversa.
 */

// ---------- Escrita do operador na Central (via hook, createRule fechada) ----------

/** Resposta das rotas operator-message / operator-takeover. */
export interface ChatOperatorWriteResponse {
  ok: true
  status: 'ai' | 'waiting_operator' | 'with_operator' | 'closed'
  operator?: { id: string; name: string }
  messages?: ChatMessageRecord[]
}

/**
 * Envia uma mensagem do operador na conversa (POST /backend/v1/chat/operator-message).
 * Assumir a conversa automaticamente quando ela ainda está com a IA ou na fila.
 * As coleções de chat têm createRule = null: SEMPRE via hook, nunca pb.collection().
 */
export async function sendOperatorChatMessage(
  conversationId: string,
  message: string,
): Promise<ChatOperatorWriteResponse> {
  const token = pb.authStore.token
  const res = await fetch(`${API_BASE}/backend/v1/chat/operator-message`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ conversation_id: conversationId, message }),
  })
  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    throw new Error(err.error || 'Falha ao enviar a mensagem.')
  }
  return res.json()
}

/** Assume a conversa da fila/IA (POST /backend/v1/chat/operator-takeover). */
export async function takeOverChatConversation(
  conversationId: string,
): Promise<ChatOperatorWriteResponse> {
  const token = pb.authStore.token
  const res = await fetch(`${API_BASE}/backend/v1/chat/operator-takeover`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ conversation_id: conversationId }),
  })
  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    throw new Error(err.error || 'Falha ao assumir a conversa.')
  }
  return res.json()
}

/** Encerra a conversa (POST /backend/v1/chat/operator-close). */
export async function closeChatConversation(conversationId: string): Promise<void> {
  const token = pb.authStore.token
  const res = await fetch(`${API_BASE}/backend/v1/chat/operator-close`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ conversation_id: conversationId }),
  })
  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    throw new Error(err.error || 'Falha ao encerrar a conversa.')
  }
}

export async function transferChatConversation(
  conversationId: string,
  targetOperatorId: string,
  note?: string,
): Promise<void> {
  const token = pb.authStore.token
  const res = await fetch(`${API_BASE}/backend/v1/chat/transfer`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      conversation_id: conversationId,
      target_operator_id: targetOperatorId,
      note: note || '',
    }),
  })
  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    throw new Error(err.error || 'Falha ao transferir a conversa.')
  }
}
