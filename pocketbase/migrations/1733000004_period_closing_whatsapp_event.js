// Migração 1733000004 (v0.0.807): evento de WhatsApp do alerta de fechamento
// de período NÃO executado.
//
// Semeia em whatsapp_event_configs o evento period_closing_not_executed
// (habilitado), com o template padrão usado pelo hook
// A9_period_closing_auto.js quando enfileira o alerta em whatsapp_queue.
// O dedupe (email_sent_logs, alert_key "period_closing_not_executed_whatsapp")
// é feito inline no próprio hook — nada adicional é criado aqui.
migrate(
  (app) => {
    var existing = null
    try {
      existing = app.findFirstRecordByFilter(
        'whatsapp_event_configs',
        'event_key = "period_closing_not_executed"',
      )
    } catch (_) {
      existing = null
    }
    if (existing) return

    var col = app.findCollectionByNameOrId('whatsapp_event_configs')
    var rec = new Record(col)
    rec.set('event_key', 'period_closing_not_executed')
    rec.set('label', 'Fechamento de Período não executado')
    rec.set(
      'description',
      'Alerta URGENTE: a janela automática terminou sem o fechamento do período ser criado (cron period_closing_auto, v0.0.807). Enfileirado junto com o e-mail para os mesmos destinatários que têm telefone cadastrado.',
    )
    rec.set('enabled', true)
    rec.set(
      'template',
      '🚨 URGENTE: o Fechamento de Período de {{periodo}} (corte {{cutoff}}) NÃO foi executado.\nA janela automática ({{janela}}) já terminou.\nDispare manualmente em Relatórios > Fechamento de Período: {{link}}',
    )
    app.save(rec)
  },
  (app) => {
    try {
      var rec = app.findFirstRecordByFilter(
        'whatsapp_event_configs',
        'event_key = "period_closing_not_executed"',
      )
      if (rec) app.delete(rec)
    } catch (_) {}
  },
)
