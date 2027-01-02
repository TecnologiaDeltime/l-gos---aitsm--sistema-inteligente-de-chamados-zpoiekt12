/// <reference path="../pb_data/types.d.ts" />

// ============================================================================
// 1733000005 — Fix: campo backoffice_exhaustion_alert_enabled em system_settings
// ----------------------------------------------------------------------------
// A migração 0811 gravou o valor no registro, mas o CAMPO nunca foi adicionado
// à coleção system_settings — o PocketBase descarta gravações de campo
// inexistente, então o seed foi um no-op (mesmo bug da 0694, corrigido na 0695).
// Este fix adiciona o BoolField e semeia true (padrão LIGADO, coerente com o
// cron backoffice_exhaustion_alert de 0.0.810; o e-mail em si também depende da
// chave backoffice_exhaustion_level1 na Central de Alertas). Idempotente.
// ============================================================================

migrate(
  (app) => {
    const key = 'backoffice_exhaustion_alert_enabled'

    // 1) Campo na coleção (mesmo padrão da 0691)
    const col = app.findCollectionByNameOrId('system_settings')
    if (col && !col.fields.getByName(key)) {
      col.fields.add(new BoolField({ name: key }))
      app.save(col)
    }

    // 2) Seed do registro global: vazio/ausente => true; valor existente => preservar
    let settings = null
    try {
      settings = app.findFirstRecordByFilter('system_settings', 'key = "global"')
    } catch (_) {
      settings = null
    }
    if (!settings) {
      const rec = new Record(col)
      rec.set('key', 'global')
      rec.set(key, true)
      app.save(rec)
      return
    }
    const raw = String(settings.getString(key) || '').trim()
    if (raw === '') {
      settings.set(key, true)
      app.save(settings)
    }
  },
  (app) => {
    try {
      const settings = app.findFirstRecordByFilter('system_settings', 'key = "global"')
      if (settings) settings.set('backoffice_exhaustion_alert_enabled', false)
      app.save(settings)
    } catch (_) {}
  },
)
