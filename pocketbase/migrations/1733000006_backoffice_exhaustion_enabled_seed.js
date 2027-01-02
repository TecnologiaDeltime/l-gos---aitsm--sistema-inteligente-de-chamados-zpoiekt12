/// <reference path="../pb_data/types.d.ts" />

// ============================================================================
// 1733000006 — Seed forçado do flag backoffice_exhaustion_alert_enabled = true
// ----------------------------------------------------------------------------
// A 1733000005 adicionou o BoolField à coleção system_settings, mas o registro
// global nasceu com false (default do campo) e o guard "preservar valor
// existente" manteve false — pois getString() de bool false não retorna vazio.
// Como o campo acabou de nascer (nunca configurável na UI, bug puro), este fix
// força true (padrão LIGADO da 0811) quando o flag ainda está false E nenhuma
// configuração manual foi feita. Idempotente.
// ATENÇÃO: se o usuário DESLIGAR o alerta na UI depois, o valor false passa a
// ser legítimo — este migration roda uma única vez na história do banco.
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
    if (!settings) return

    if (settings.getBool(key) === false) {
      settings.set(key, true)
      app.save(settings)
      console.log('1733000006: backoffice_exhaustion_alert_enabled forçado para true')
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
