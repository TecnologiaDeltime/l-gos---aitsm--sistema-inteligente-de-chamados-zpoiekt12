// ============================================================================
// Notificações por WhatsApp — serviço de frontend
// ----------------------------------------------------------------------------
// O canal nasce SEMPRE desconectado (Conectores precisam ser liberados pelo
// administrador da organização). Enquanto isso, o app apenas:
//   1. Mostra o estado da conexão ("Desconectado — aguardando conexão…").
//   2. Permite ligar/desligar o canal e cada evento + editar templates.
//   3. Lê a fila de saída (whatsapp_queue) preenchida pelo hook
//      A0_whatsapp_notify (server-side) com status "pendente".
// Nenhuma API externa real é chamada — nada é enviado de verdade.
// Escrita nas coleções whatsapp_* somente via rota admin do hook
// A0_whatsapp_config (coleções API-only na migração 0572).
// ============================================================================

import pb from '@/lib/pocketbase/client'

export interface WhatsappChannelConfig {
  id: string
  scope: string
  enabled: boolean
  connection_status: string
  connection_detail: string
  created?: string
  updated?: string
}

export interface WhatsappEventConfig {
  id: string
  event_key: string
  label?: string
  description?: string
  enabled: boolean
  template: string
  created?: string
  updated?: string
}

export interface WhatsappQueueItem {
  id: string
  event_key: string
  ticket_id?: string
  ticket_number?: string
  recipient?: string
  recipient_name?: string
  message: string
  status: 'pendente' | 'enviada' | 'simulada' | 'falha'
  status_detail?: string
  created?: string
  updated?: string
}

export interface WhatsappEventDef {
  key: string
  label: string
  description: string
  /** Template padrão (mesmo texto do seed da migração 0572) */
  defaultTemplate: string
  /** Variáveis disponíveis no template, exibidas como chips na UI */
  vars: string[]
}

/** Catálogo de eventos notificáveis (espelha o seed da migração 0572) */
export const WHATSAPP_EVENT_CATALOG: WhatsappEventDef[] = [
  {
    key: 'ticket_created',
    label: 'Chamado criado',
    description: 'Notifica quando um novo chamado é aberto no sistema',
    defaultTemplate:
      '🎫 Novo chamado {{ticket}} aberto.\nCliente: {{cliente}}\nTítulo: {{titulo}}\nPrioridade: {{prioridade}}\nStatus: {{status}}',
    vars: ['ticket', 'cliente', 'titulo', 'prioridade', 'status', 'prazo', 'operador'],
  },
  {
    key: 'ticket_captured',
    label: 'Chamado capturado',
    description: 'Notifica quando um operador captura o chamado para atendimento',
    defaultTemplate:
      '👤 Chamado {{ticket}} capturado por {{operador}}.\nCliente: {{cliente}}\nStatus: {{status}}',
    vars: ['ticket', 'cliente', 'status', 'operador', 'prazo'],
  },
  {
    key: 'sla_response_near',
    label: 'SLA Resposta próximo do vencimento',
    description: 'Avisa quando o prazo de resposta está próximo de vencer (janela de 30 min)',
    defaultTemplate:
      '⏰ Atenção: SLA Resposta do chamado {{ticket}} vence em breve ({{prazo}}).\nCliente: {{cliente}}\nPrioridade: {{prioridade}}\nOperador: {{operador}}',
    vars: ['ticket', 'cliente', 'prioridade', 'prazo', 'operador'],
  },
  {
    key: 'sla_response_overdue',
    label: 'SLA Resposta vencido',
    description: 'Avisa quando o prazo de resposta foi violado',
    defaultTemplate:
      '🚨 SLA Resposta do chamado {{ticket}} VENCIDO (prazo: {{prazo}}).\nCliente: {{cliente}}\nPrioridade: {{prioridade}}',
    vars: ['ticket', 'cliente', 'prioridade', 'prazo', 'operador'],
  },
  {
    key: 'sla_solution_overdue',
    label: 'SLA Solução vencido',
    description: 'Avisa quando o prazo de solução foi violado',
    defaultTemplate:
      '🚨 SLA Solução do chamado {{ticket}} VENCIDO (prazo: {{prazo}}).\nCliente: {{cliente}}\nStatus: {{status}}\nPrioridade: {{prioridade}}',
    vars: ['ticket', 'cliente', 'status', 'prioridade', 'prazo', 'operador'],
  },
  {
    key: 'ticket_paused',
    label: 'Chamado pausado',
    description: 'Notifica quando o SLA do chamado é pausado',
    defaultTemplate:
      '⏸️ Chamado {{ticket}} com SLA pausado.\nCliente: {{cliente}}\nStatus: {{status}}\nOperador: {{operador}}',
    vars: ['ticket', 'cliente', 'status', 'operador'],
  },
  {
    key: 'ticket_resumed',
    label: 'Chamado retomado',
    description: 'Notifica quando o SLA do chamado é retomado',
    defaultTemplate:
      '▶️ Chamado {{ticket}} retomado (SLA em contagem).\nCliente: {{cliente}}\nStatus: {{status}}\nOperador: {{operador}}',
    vars: ['ticket', 'cliente', 'status', 'operador'],
  },
  {
    key: 'approval_requested',
    label: 'Aprovação solicitada',
    description: 'Notifica quando o chamado entra em fluxo de aprovação',
    defaultTemplate:
      '✅ Aprovação solicitada para o chamado {{ticket}}.\nCliente: {{cliente}}\nTítulo: {{titulo}}\nStatus: {{status}}\nOperador: {{operador}}',
    vars: ['ticket', 'cliente', 'titulo', 'status', 'operador'],
  },
  {
    key: 'period_closing_not_executed',
    label: 'Fechamento de Período não executado',
    description:
      'Alerta URGENTE: a janela automática terminou sem o fechamento do período ser criado. Enfileirado junto com o e-mail para os mesmos destinatários que têm telefone cadastrado.',
    defaultTemplate:
      '🚨 URGENTE: o Fechamento de Período de {{periodo}} (corte {{cutoff}}) NÃO foi executado.\nA janela automática ({{janela}}) já terminou.\nDispare manualmente em Relatórios > Fechamento de Período: {{link}}',
    vars: ['periodo', 'cutoff', 'janela', 'link'],
  },
]

/** Estado fixo do canal: desconectado até o admin conectar via Conectores */
export const WHATSAPP_CONNECTION_STATE = {
  label: 'Desconectado',
  detail:
    'A conexão real é feita pelo administrador da organização via Conectores. Enquanto não estiver conectada, os eventos habilitados apenas entram na fila com status "pendente" e nada é enviado de verdade.',
} as const

/** Texto padrão do template de cada evento (mapa por chave) */
export const WHATSAPP_DEFAULT_TEMPLATES: Record<string, string> = Object.fromEntries(
  WHATSAPP_EVENT_CATALOG.map((d) => [d.key, d.defaultTemplate]),
)

function pbList<T>(collection: string, params?: Record<string, unknown>): Promise<T[]> {
  return pb
    .collection(collection)
    .getList<T>(1, 200, params)
    .then((r) => r.items)
}

/** Busca a configuração do canal (fallback local desconectado se não houver registro) */
export async function getWhatsappChannelConfig(): Promise<WhatsappChannelConfig> {
  try {
    const rec = await pb
      .collection('whatsapp_channel_config')
      .getFirstListItem<WhatsappChannelConfig>('scope = "global"')
    return rec
  } catch {
    return {
      id: 'fallback',
      scope: 'global',
      enabled: false,
      connection_status: 'disconnected',
      connection_detail: WHATSAPP_CONNECTION_STATE.detail,
    }
  }
}

/** Salva o toggle do canal via hook admin (coleção API-only) */
export async function saveWhatsappChannelConfig(enabled: boolean): Promise<void> {
  await pb.send('/backend/v1/admin/whatsapp-config', {
    method: 'POST',
    body: { channel_enabled: enabled },
  })
}

/** Busca as configurações de todos os eventos notificáveis */
export async function getWhatsappEventConfigs(): Promise<WhatsappEventConfig[]> {
  try {
    return await pbList<WhatsappEventConfig>('whatsapp_event_configs', {
      sort: '-created',
    })
  } catch {
    return []
  }
}

/** Salva (enabled + template) de um evento via hook admin */
export async function saveWhatsappEventConfig(
  eventKey: string,
  patch: { enabled?: boolean; template?: string },
): Promise<void> {
  await pb.send('/backend/v1/admin/whatsapp-config', {
    method: 'POST',
    body: { event_key: eventKey, ...patch },
  })
}

/** Lê a fila de saída (notificações enfileiradas pelo hook) */
export async function getWhatsappQueue(limit = 100): Promise<WhatsappQueueItem[]> {
  try {
    return await pbList<WhatsappQueueItem>('whatsapp_queue', {
      sort: '-created',
      limit,
    })
  } catch {
    return []
  }
}

/**
 * Enfileira uma notificação de teste (simulação). A fila é API-only: a escrita
 * passa pela mesma rota admin do hook (action "test"), com status "pendente" e
 * marcação de simulação — nada é enviado de verdade.
 */
export async function enqueueWhatsappNotification(input: {
  event_key: string
  ticket_number?: string
  recipient?: string
  recipient_name?: string
  message: string
  simulate?: boolean
}): Promise<WhatsappQueueItem | null> {
  try {
    const res = await pb.send<{ success?: boolean; item?: WhatsappQueueItem }>(
      '/backend/v1/admin/whatsapp-config',
      {
        method: 'POST',
        body: {
          action: 'enqueue_test',
          event_key: input.event_key,
          ticket_number: input.ticket_number || '',
          recipient: input.recipient || '—',
          recipient_name: input.recipient_name || 'Teste manual',
          message: input.message,
          simulate: input.simulate !== false,
        },
      },
    )
    return res?.item ?? null
  } catch {
    return null
  }
}

/** Label amigável de um evento (catálogo > chave bruta) */
export function whatsappEventLabel(eventKey: string): string {
  return WHATSAPP_EVENT_CATALOG.find((e) => e.key === eventKey)?.label ?? eventKey
}

/**
 * Interpolação local do template (usada apenas para o preview/simulação na UI).
 * A substituição real acontece no hook server-side.
 */
export function renderWhatsappTemplate(template: string, vars: Record<string, string>): string {
  return template.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k) => vars[k] || `{{${k}}}`)
}
