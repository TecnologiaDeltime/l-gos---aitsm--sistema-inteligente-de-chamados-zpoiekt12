/// <reference path="../pb_data/types.d.ts" />

// ============================================================================
// 0811 — Ligado/desligado do alerta "Backoffice excedeu as horas do Nível 1"
// ----------------------------------------------------------------------------
// Semeia em system_settings (key = "global") o campo booleano
// backoffice_exhaustion_alert_enabled = true (padrão LIGADO, coerente com o
// cron backoffice_exhaustion_alert de 0.0.810; o e-mail em si também depende
// da chave backoffice_exhaustion_level1 estar ligada na Central de Alertas).
// Idempotente.
// ============================================================================

migrate(
  (app) => {
    const key = 'backoffice_exhaustion_alert_enabled'

    let settings = null
    try {
      settings = app.findFirstRecordByFilter('system_settings', 'key = "global"')
    } catch (_) {
      settings = null
    }

    if (!settings) {
      const col = app.findCollectionByNameOrId('system_settings')
      const rec = new Record(col)
      rec.set('key', 'global')
      rec.set(key, true)
      app.save(rec)
      return
    }

    // Campo vazio/ausente => semear; valor existente => preservar (idempotente)
    const raw = String(settings.getString(key) || '').trim()
    if (raw === '') {
      settings.set(key, true)
      app.save(settings)
    }
  },
  (app) => {
    try {
      const settings = app.findFirstRecordByFilter('system_settings', 'key = "global"')
      if (settings) {
        settings.set('backoffice_exhaustion_alert_enabled', false)
        app.save(settings)
      }
    } catch (_) {}
  },
)
