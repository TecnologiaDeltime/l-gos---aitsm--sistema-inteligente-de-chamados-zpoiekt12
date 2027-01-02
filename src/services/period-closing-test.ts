import pb from '@/lib/pocketbase/client'

export interface AlertTestRecipient {
  name: string
  email: string
  phone: string
  email_status: 'pending' | 'sent' | 'deduped' | 'failed'
  whatsapp_status: 'pending' | 'queued' | 'deduped' | 'failed' | 'no_phone'
}

export interface AlertTestResult {
  ok: boolean
  email_sent: number
  whatsapp_queued: number
  cutoff: string
  period_label: string
  whatsapp_channel_enabled: boolean
  whatsapp_event_enabled: boolean
  whatsapp_block_reason: string
  recipients: AlertTestRecipient[]
}

/**
 * Dispara a versão de TESTE do alerta "Fechamento de Período NÃO executado"
 * (rota POST /backend/v1/period-closing/alert-test, hook
 * A9_period_closing_test.js). Requer a permissão settings_period_closing_time
 * (ou role admin). Não cria fechamento e não afeta o dedupe real do mês.
 */
export async function sendPeriodClosingAlertTest(): Promise<AlertTestResult> {
  return (await pb.send('/backend/v1/period-closing/alert-test', {
    method: 'POST',
    body: {},
  })) as AlertTestResult
}
