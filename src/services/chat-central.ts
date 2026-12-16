import { pb } from '@/lib/pocketbase/client'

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
  /** true quando o admin está visualizando o portal (modo suporte): o chat
   * conversa como visitante de TESTE na empresa visualizada. */
  supportMode: boolean
  /** Empresa do cliente visualizada no modo suporte (nula fora dele). */
  supportCompanyId?: string | null
}

/**
 * Resolve o contexto do visitante do chat:
 * - Portal do Cliente (/portal): usuário autenticado (cliente / admin em modo suporte).
 * - Portal do Colaborador (/portal/colaborador): sessão de portal_collaborators.
 * Em modo suporte (admin visualizando o portal do cliente), o chat continua
 * disponível como visitante de TESTE na empresa visualizada (supportCompanyId);
 * a impersonação de colaborador (modo leitura) é escondida pela prop `hidden`.
 */
export function getChatVisitorContext(
  opts: {
    supportMode?: boolean
    supportCompanyId?: string
    authUserName?: string
    token?: string | null
  } = {},
): ChatVisitorContext | null {
  const isCollaboratorRoute = window.location.pathname.startsWith('/portal/colaborador')

  if (isCollaboratorRoute) {
    const name = sessionStorage.getItem('itsm_collaborator_name') || 'Colaborador'
    return { kind: 'collaborator', label: name, supportMode: false }
  }

  // Portal do Cliente: a sessão válida é a do contexto de auth (useAuth). O
  // authStore do PocketBase pode ser limpo por rotinas de segurança do portal
  // (heartbeat/401 em chamadas de dados) sem que a sessão do portal acabe — se
  // dependêssemos só dele, o balão do chat sumiria para um ponto focal logado.
  // Em modo suporte SEM empresa ainda selecionada, o widget se esconde
  // (conversa precisa de empresa para ser criada no hook).
  const token = opts.token || (pb.authStore.isValid ? pb.authStore.token : '')
  if (!token) return null
  return {
    kind: 'client',
    label: opts.authUserName || 'Cliente',
    supportMode: !!opts.supportMode,
    supportCompanyId: opts.supportCompanyId || null,
  }
}

/** Cria/recupera a conversa e envia uma mensagem do visitante. */
export async function sendChatMessage(
  conversationId: string,
  message: string,
  sessionToken?: string | null,
  supportCompanyId?: string | null,
): Promise<ChatSessionResponse> {
  const token = sessionToken || pb.authStore.token
  const res = await fetch(`${API_BASE}/backend/v1/chat/session`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      conversation_id: conversationId,
      message,
      // Modo suporte: diz ao hook em qual empresa o admin está testando.
      // Sessões com empresa própria (ponto focal/colaborador) ignoram este campo.
      ...(supportCompanyId ? { company_id: supportCompanyId } : {}),
    }),
  })
  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    throw new Error(err.error || 'Falha ao enviar a mensagem.')
  }
  return res.json()
}

/** Solicita transferência para operador humano (a IA avisa na conversa). */
export async function requestChatHandoff(
  conversationId: string,
  reason: string,
  sessionToken?: string | null,
): Promise<void> {
  const token = sessionToken || pb.authStore.token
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

/** Estado de digitação + confirmação de leitura persistidos em chat_conversations (via hook). */
export interface ChatConversationTypingState {
  typing_side?: string
  typing_user_id?: string
  typing_name?: string
  typing_at?: string
  read_operator_at?: string
  read_visitor_at?: string
}

/** Quem está digitando (resolvido e ainda dentro da janela de expiração). */
export interface ChatTypingState {
  side: 'operator' | 'visitor'
  userId: string
  name: string
  at: number
}

/** Janela (ms) em que o indicador de digitação ainda vale sem atualização. */
export const CHAT_TYPING_TTL_MS = 8000

/** Intervalo mínimo (ms) entre sinais de digitação (throttle no frontend). */
export const CHAT_TYPING_SIGNAL_INTERVAL_MS = 3000

/** Lê o estado de digitação da conversa; null quando não há ninguém digitando. */
export function readTypingState(
  conversation: ChatConversationTypingState | null | undefined,
  viewerId: string,
): ChatTypingState | null {
  if (!conversation) return null
  const side = conversation.typing_side
  const userId = conversation.typing_user_id
  if (!side || !userId) return null
  if (viewerId && userId === viewerId) return null // quem digita não vê o próprio indicador
  const at = conversation.typing_at ? new Date(conversation.typing_at).getTime() : 0
  if (!at || Date.now() - at > CHAT_TYPING_TTL_MS) return null // expirado
  return {
    side: side === 'operator' ? 'operator' : 'visitor',
    userId,
    name: conversation.typing_name || '',
    at,
  }
}

/**
 * Sinaliza que o participante está (ou parou de) digitar, com throttle local:
 * em modo "digitando" só reenvia a cada CHAT_TYPING_SIGNAL_INTERVAL_MS; o
 * "parou" (typing=false) passa direto. Escrita via rota do hook
 * (POST /backend/v1/chat/typing) — as coleções de chat não aceitam escrita
 * do navegador.
 */
export function createTypingSignal(conversationId: string, sessionToken?: string | null) {
  const token = sessionToken || pb.authStore.token
  let lastSent = 0
  return async (typing: boolean): Promise<void> => {
    const now = Date.now()
    if (typing && now - lastSent < CHAT_TYPING_SIGNAL_INTERVAL_MS) return
    lastSent = now
    try {
      await fetch(`${API_BASE}/backend/v1/chat/typing`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ conversation_id: conversationId, typing }),
      })
    } catch {
      /* indicador é efêmero: falha de rede não deve incomodar o usuário */
    }
  }
}

// ---------- Confirmação de leitura (ticks) ----------

/** Intervalo mínimo (ms) entre marcações de leitura (agrupamento no frontend). */
export const CHAT_READ_SIGNAL_INTERVAL_MS = 2000

/**
 * As MINHAS mensagens (mySide) já foram lidas pelo outro lado?
 * Lida quando a mensagem é anterior ou igual ao último read_*_at do destinatário.
 * Mensagem local/otimista (created vazio) ainda não tem estado de leitura.
 */
export function chatMyMessageIsRead(
  conversation: { read_operator_at?: string; read_visitor_at?: string } | null | undefined,
  mySide: 'operator' | 'visitor',
  messageCreated: string,
): boolean {
  if (!conversation || !messageCreated) return false
  const raw = mySide === 'operator' ? conversation.read_visitor_at : conversation.read_operator_at
  if (!raw) return false
  const readAt = new Date(raw).getTime()
  const msgAt = new Date(messageCreated).getTime()
  if (!Number.isFinite(readAt) || !Number.isFinite(msgAt)) return false
  return msgAt <= readAt
}

/**
 * Marca a conversa como lida (POST /backend/v1/chat/read, via hook — as coleções
 * de chat não aceitam escrita do navegador). Agrupa chamadas: envia na hora e
 * deixa uma chamada final agendada dentro da janela, para a última marcação
 * nunca se perder em rajada de mensagens. Falha de rede é silenciosa.
 */
export function createReadSignal(
  conversationId: string,
  sessionToken?: string | null,
): () => Promise<void> {
  const token = sessionToken || pb.authStore.token
  let lastSent = 0
  let trailing: ReturnType<typeof setTimeout> | null = null
  const send = async (): Promise<void> => {
    lastSent = Date.now()
    try {
      await fetch(`${API_BASE}/backend/v1/chat/read`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ conversation_id: conversationId }),
      })
    } catch {
      /* leitura é sinal efêmero: falha de rede não deve incomodar o usuário */
    }
  }
  return () => {
    const wait = CHAT_READ_SIGNAL_INTERVAL_MS - (Date.now() - lastSent)
    if (wait <= 0) {
      if (trailing) {
        clearTimeout(trailing)
        trailing = null
      }
      return send()
    }
    if (!trailing) {
      trailing = setTimeout(() => {
        trailing = null
        void send()
      }, wait)
    }
    return Promise.resolve()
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
