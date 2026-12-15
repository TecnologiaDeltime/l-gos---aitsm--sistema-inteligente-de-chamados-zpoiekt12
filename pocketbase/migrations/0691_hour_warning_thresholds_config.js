/// <reference path="../pb_data/types.d.ts" />

// ============================================================================
// 0691 — Limiares configuráveis do alerta preventivo de estouro de horas.
// ----------------------------------------------------------------------------
// Campo hour_warning_thresholds (texto, ex.: "80,95") em system_settings.
// Sem seed: ausente/vazio = padrão 80,95 definido no hook
// hours_exhaustion_preventive.js. Idempotente.
// ============================================================================

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('system_settings')
    if (col && !col.fields.getByName('hour_warning_thresholds')) {
      col.fields.add(
        new TextField({
          name: 'hour_warning_thresholds',
          max: 60,
        }),
      )
      app.save(col)
    }
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('system_settings')
      col.fields.removeByName('hour_warning_thresholds')
      app.save(col)
    } catch (_) {}
  },
)
