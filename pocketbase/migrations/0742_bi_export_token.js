/**
 * 0742 — Exportação de BI: campo + token de API no system_settings.
 *
 * Adiciona o campo bi_export_token (texto) ao registro global de system_settings
 * e semeia um token aleatório ($security.randomString(32), com fallback
 * determinístico caso $security não exista no contexto de migração), seguindo o
 * mesmo padrão do token do Zabbix da 0694/0695. Idempotente: só semeia se o
 * campo estiver vazio, nunca sobrescreve token existente.
 *
 * Gotcha JSVM respeitado: app.findFirstRecordByFilter(coleção, filtro) com
 * SOMENTE 2 argumentos (assinatura com args extras falha em silêncio).
 */
migrate(
  (app) => {
    // 1) campo bi_export_token na coleção system_settings (idempotente)
    let col = null
    try {
      col = app.findCollectionByNameOrId('system_settings')
    } catch (e) {
      console.log('0742: coleção system_settings não encontrada:', e)
      return
    }
    try {
      if (!col.fields || !col.fields.getByName) {
        // estrutura inesperada — não segue adiante para não quebrar o apply
        console.log('0742: estrutura inesperada de fields em system_settings')
      }
    } catch (_) {}

    let hasField = false
    try {
      hasField = !!col.fields.getByName('bi_export_token')
    } catch (_) {
      hasField = false
    }
    if (!hasField) {
      col.fields.add(new TextField({ name: 'bi_export_token' }))
      app.save(col)
      console.log('0742: campo bi_export_token adicionado a system_settings')
    } else {
      console.log('0742: campo bi_export_token já existe em system_settings')
    }

    // 2) semente do token no registro global (idempotente)
    let globalRec = null
    try {
      globalRec = app.findFirstRecordByFilter('system_settings', 'key = "global"')
    } catch (e) {
      console.log('0742: registro global de system_settings não encontrado:', e)
      return
    }
    if (!globalRec) {
      console.log('0742: nada a semear — sem registro global em system_settings')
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

    if (!(globalRec.getString('bi_export_token') || '').trim()) {
      globalRec.set('bi_export_token', randomToken())
      app.save(globalRec)
      console.log('0742: token de exportação de BI semeado no registro global')
    } else {
      console.log('0742: token de exportação de BI já presente — nada a fazer')
    }
  },
  (app) => {
    // Down: remove o campo (o token vai junto — rota passa a responder 401 até
    // que o campo/token sejam recriados por nova migração).
    try {
      const col = app.findCollectionByNameOrId('system_settings')
      const f = col.fields.getByName('bi_export_token')
      if (f) {
        col.fields.removeByName('bi_export_token')
        app.save(col)
      }
    } catch (_) {}
  },
)
