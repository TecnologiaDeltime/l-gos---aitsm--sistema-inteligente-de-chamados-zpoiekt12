import pb from '@/lib/pocketbase/client'

export interface ZabbixSettings {
  id?: string
  zabbix_enabled: boolean
  zabbix_webhook_token: string
  zabbix_default_priority: 'Baixa' | 'Média' | 'Alta' | 'Crítica'
  zabbix_default_queue: string
  zabbix_default_category: string
  zabbix_default_company: string
  zabbix_dedup_hours: number
}

export interface ZabbixIngestLogEntry {
  id: string
  event_id: string
  host: string
  host_ip: string
  trigger_name: string
  severity: number
  event_value: string
  result: string
  detail: string
  ticket_id: string
  ticket_number: string
  source_ip: string
  created: string
}

export interface ZabbixSimulationResult {
  ok: boolean
  action?: 'ticket_created' | 'interaction_added' | 'resolved_accompaniment' | 'none'
  ticket_id?: string
  ticket_number?: string
  host?: string
  message?: string
  error?: string
}

export const ZABBIX_WEBHOOK_PATH = '/backend/v1/zabbix/webhook'

export function zabbixWebhookUrl(token: string): string {
  const baseUrl = (import.meta.env.VITE_POCKETBASE_URL || window.location.origin).replace(/\/$/, '')
  return `${baseUrl}${ZABBIX_WEBHOOK_PATH}?token=${encodeURIComponent(token || '')}`
}

export const zabbixMonitoringService = {
  async getSettings(): Promise<ZabbixSettings> {
    try {
      const records = await pb.collection('system_settings').getList<any>(1, 1, {
        filter: 'key = "global"',
        requestKey: null,
      })

      if (records.items.length > 0) {
        const item = records.items[0]
        return {
          id: item.id,
          zabbix_enabled: item.zabbix_enabled ?? false,
          zabbix_webhook_token: item.zabbix_webhook_token || '',
          zabbix_default_priority: item.zabbix_default_priority || 'Média',
          zabbix_default_queue: item.zabbix_default_queue || '',
          zabbix_default_category: item.zabbix_default_category || '',
          zabbix_default_company: item.zabbix_default_company || '',
          zabbix_dedup_hours: Number(item.zabbix_dedup_hours) || 24,
        }
      }
    } catch (e) {
      console.warn('Erro ao carregar configurações do Zabbix de system_settings:', e)
    }

    return {
      zabbix_enabled: false,
      zabbix_webhook_token: '',
      zabbix_default_priority: 'Média',
      zabbix_default_queue: '',
      zabbix_default_category: '',
      zabbix_default_company: '',
      zabbix_dedup_hours: 24,
    }
  },

  async saveSettings(settings: ZabbixSettings): Promise<ZabbixSettings> {
    const payload = {
      zabbix_enabled: !!settings.zabbix_enabled,
      zabbix_webhook_token: (settings.zabbix_webhook_token || '').trim(),
      zabbix_default_priority: settings.zabbix_default_priority,
      zabbix_default_queue: settings.zabbix_default_queue || '',
      zabbix_default_category: settings.zabbix_default_category || '',
      zabbix_default_company: settings.zabbix_default_company || '',
      zabbix_dedup_hours: Number(settings.zabbix_dedup_hours) || 24,
    }

    let recordId = settings.id
    if (!recordId) {
      const records = await pb.collection('system_settings').getList<any>(1, 1, {
        filter: 'key = "global"',
        requestKey: null,
      })
      recordId = records.items.length > 0 ? records.items[0].id : ''
    }

    if (recordId) {
      const updated = await pb.collection('system_settings').update<any>(recordId, payload)
      return { ...settings, id: updated.id }
    }

    const created = await pb
      .collection('system_settings')
      .create<any>({ ...payload, key: 'global' })
    return { ...settings, id: created.id }
  },

  async getIngestLog(limit = 25): Promise<ZabbixIngestLogEntry[]> {
    const records = await pb.collection('zabbix_ingest_log').getList<any>(1, limit, {
      sort: '-created',
      requestKey: null,
    })
    return (records.items || []).map((item: any) => ({
      id: item.id,
      event_id: item.event_id || '',
      host: item.host || '',
      host_ip: item.host_ip || '',
      trigger_name: item.trigger_name || '',
      severity: Number(item.severity) || 0,
      event_value: item.event_value || '',
      result: item.result || '',
      detail: item.detail || '',
      ticket_id: item.ticket_id || '',
      ticket_number: item.ticket_number || '',
      source_ip: item.source_ip || '',
      created: item.created || '',
    }))
  },

  /**
   * Dispara um teste no webhook real, simulando o payload enviado pelo
   * Media Type / Webhook do Zabbix.
   */
  async simulateWebhookEvent(params: {
    token: string
    host: string
    triggerName: string
    severity: number
    eventValue: 'PROBLEM' | 'RESOLVED'
    message: string
  }): Promise<ZabbixSimulationResult> {
    const url = zabbixWebhookUrl(params.token)

    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        event_id: 'sim-' + Math.random().toString(36).substring(2, 10),
        host: params.host,
        trigger_name: params.triggerName,
        severity: params.severity,
        event_value: params.eventValue,
        message: params.message,
        datetime: new Date().toISOString(),
      }),
    })

    const data = await response.json()
    return data
  },
}
