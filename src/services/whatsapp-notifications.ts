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
  label: string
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
  /** Variáveis disponíveis no template, exibidas como chips na UI */
  vars: string[]
}

/** Catálogo de eventos notificáveis (espelha o seed da migração 0572) */
export const WHATSAPP_EVENT_CATALOG: WhatsappEventDef[] = [
  {
    key: 'ticket_created',
    label: 'Chamado criado',
    description: 'Notifica quando um novo chamado é aberto no sistema',
    vars: ['ticket', 'cliente', 'titulo', 'prioridade', 'status', 'prazo', 'operador'],
  },
  {
    key: 'ticket_captured',
    label: 'Chamado capturado',
    description: 'Notifica quando um operador captura o chamado para atendimento',
    vars: ['ticket', 'cliente', 'status', 'operador', 'prazo'],
  },
  {
    key: 'sla_response_near',
    label: 'SLA Resposta próximo do vencimento',
    description: 'Avisa quando o prazo de resposta está próximo de vencer',
    vars: ['ticket', 'cliente', 'prioridade', 'prazo', 'operador'],
  },
  {
    key: 'sla_response_overdue',
    label: 'SLA Resposta vencido',
    description: 'Avisa quando o prazo de resposta foi violado',
    vars: ['ticket', 'cliente', 'prioridade', 'prazo', 'operador'],
  },
  {
    key: 'sla_solution_overdue',
    label: 'SLA Solução vencido',
    description: 'Avisa quando o prazo de solução foi violado',
    vars: ['ticket', 'cliente', 'status', 'prioridade', 'prazo', 'operador'],
  },
  {
    key: 'ticket_paused',
    label: 'Chamado pausado',
    description: 'Notifica quando o SLA do chamado é pausado',
    vars: ['ticket', 'cliente', 'status', 'operador'],
  },
  {
    key: 'ticket_resumed',
    label: 'Chamado retomado',
    description: 'Notifica quando o SLA do chamado é retomado',
    vars: ['ticket', 'cliente', 'status', 'operador'],
  },
  {
    key: 'approval_requested',
    label: 'Aprovação solicitada',
    description: 'Notifica quando o chamado entra em fluxo de aprovação',
    vars: ['ticket', 'cliente', 'titulo', 'status', 'operador'],
  },
]

/** Texto padrão do template de cada evento (usado como fallback na UI) */
export const WHATSAPP_DEFAULT_TEMPLATES: Record<string, string> = {
  ticket_created:
    '🔔 Novo chamado {{ticket}} registrado.\nCliente: {{cliente}}\nTítulo: {{titulo}}\nPrioridade: {{prioridade}}\nStatus: {{status}}',
  ticket_captured:
    '👤 Chamado {{ticket}} capturado por {{operador}}.\nCliente: {{cliente}}\nStatus: {{status}}',
  sla_response_near:
    '⏰ Atenção: SLA Resposta do chamado {{ticket}} vence em breve ({{prazo}}).\nCliente: {{cliente}}\nPrioridade: {{prioridade}}\nOperador: {{operador}}',
  sla_response_overdue:
    '🚨 SLA Resposta do chamado {{ticket}} VENCIDO (prazo: {{prazo}}).\nCliente: {{cliente}}\nPrioridade: {{prioridade}}',
  sla_solution_overdue:
    '🚨 SLA Solução do chamado {{ticket}} VENCIDO (prazo: {{prazo}}).\nCliente: {{cliente}}\nStatus: {{status}}\nPrioridade: {{prioridade}}',
  ticket_paused:
    '⏸️ Chamado {{ticket}} com SLA pausado.\nCliente: {{cliente}}\nStatus: {{status}}\nOperador: {{operador}}',
  ticket_resumed:
    '▶️ Chamado {{ticket}} retomado (SLA em contagem).\nCliente: {{cliente}}\nStatus: {{status}}\nOperador: {{operador}}',
  approval_requested:
    '✅ Aprovação solicitada para o chamado {{ticket}}.\nCliente: {{cliente}}\nTítulo: {{titulo}}\nStatus: {{status}}\nOperador: {{operador}}',
}

function pbList<T>(collection: string, params?: Record<string, unknown>): Promise<T[]> {
  return pb
    .collection(collection)
    .getList<T>(1, 200, params)
    .then((r) => r.items)
}

/** Busca a configuração do canal (cria um fallback local se não houver registro) */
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
      connection_detail:
        'Desconectado — aguardando conexão pelo administrador da organização (Conectores)',
    }
  }
}

/** Salva o toggle do canal via hook admin (as regras da coleção são API-only) */
export async function saveWhatsappChannelEnabled(enabled: boolean): Promise<void> {
  await pb.send('/backend/v1/admin/whatsapp-config', {
    method: 'POST',
    body: { channel_enabled: enabled },
  })
}

/** Busca a configuração de todos os eventos notificáveis */
export async function listWhatsappEventConfigs(): Promise<WhatsappEventConfig[]> {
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
export async function listWhatsappQueue(limit = 100): Promise<WhatsappQueueItem[]> {
  try {
    return await pbList<WhatsappQueueItem>('whatsapp_queue', {
      sort: '-created',
      limit,
    })
  } catch {
    return []
  }
}

/** Expõe as variáveis disponíveis de um evento (para os chips da UI) */
export function getEventVars(eventKey: string): string[] {
  return WHATSAPP_EVENT_CATALOG.find((e) => e.key === eventKey)?.vars ?? []
}

/** Expõe o label amigável de um evento da fila */
export function getEventLabel(eventKey: string): string {
  return WHATSAPP_EVENT_CATALOG.find((e) => e.key === eventKey)?.label ?? eventKey
}

/**
 * Interpolação local do template (usada apenas para o preview na UI).
 * A substituição real acontece no hook server-side.
 */
export function previewWhatsappTemplate(template: string, vars: Record<string, string>): string {
  return template.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k) => vars[k] || `{{${k}}}`)
}

/** Exemplo de valores para o preview dos templates */
export const WHATSAPP_PREVIEW_VARS: Record<string, string> = {
  ticket: 'TKT-2026-0042',
  cliente: 'Empresa Exemplo Ltda',
  titulo: 'Impressora não responde',
  status: 'Em atendimento',
  prioridade: 'Alta',
  prazo: '12/06/2026 17:00',
  operador: 'Maria Silva',
}
