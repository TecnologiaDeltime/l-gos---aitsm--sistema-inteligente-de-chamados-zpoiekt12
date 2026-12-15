/**
 * 0695 — Zabbix: correção do seed do token (idempotente).
 *
 * A 0694 foi aplicada, porém o registro global (key = "global") ficou com
 * zabbix_webhook_token vazio e zabbix_dedup_hours = 0 — sem token, o webhook
 * responde sempre 401. Esta migração semeia o token ($security.randomString(32),
 * com fallback determinístico caso $security não exista no contexto de migração)
 * e a janela de dedupe (24h) no registro global, sem sobrescrever valores já
 * preenchidos.
 */
migrate(
  (app) => {
    let globalRec = null
    try {
      globalRec = app.findFirstRecordByFilter('system_settings', 'key = "global"')
    } catch (e) {
      console.log('0695: registro global de system_settings não encontrado:', e)
    }

    if (!globalRec) {
      console.log('0695: nada a fazer — sem registro global em system_settings')
      return
    }

    const randomToken = function () {
      try {
        if (typeof $security !== 'undefined' && $security.randomString) {
          return $security.randomString(32)
        }
      } catch (_) {}
      // Fallback: token aleatório de 32 caracteres sem depender de $security
      const chars = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'
      let out = ''
      for (let i = 0; i < 32; i++) {
        out += chars.charAt(Math.floor(Math.random() * chars.length))
      }
      return out
    }

    let shouldSave = false
    if (!(globalRec.getString('zabbix_webhook_token') || '').trim()) {
      globalRec.set('zabbix_webhook_token', randomToken())
      shouldSave = true
    }
    if (globalRec.getInt('zabbix_dedup_hours') === 0) {
      globalRec.set('zabbix_dedup_hours', 24)
      shouldSave = true
    }
    if (shouldSave) {
      app.save(globalRec)
      console.log('0695: token/janela de dedupe Zabbix semeados no registro global')
    } else {
      console.log('0695: token e dedupe já presentes — nada a fazer')
    }
  },
  (app) => {
    // Down: não remove o token (quebraria webhooks já configurados no Zabbix);
    // operação reversa sem efeito.
  },
)
