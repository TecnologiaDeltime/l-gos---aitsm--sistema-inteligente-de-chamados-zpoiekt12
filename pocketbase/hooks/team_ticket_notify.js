/// <reference path="../pb_data/types.d.ts" />

// ============================================================================
// team_ticket_notify — Notificação por EQUIPE no chamado (Central de Alertas)
// ----------------------------------------------------------------------------
// Gatilhos:
//   (1) onRecordAfterCreateSuccess("tickets"): chamado novo entra na fila de
//       uma equipe → notifica os operadores da equipe;
//   (2) onRecordAfterUpdateSuccess("tickets"): reatribuição de chamado para
//       OUTRA equipe → notifica os operadores da nova equipe (a antiga não).
//
// DESTINATÁRIOS (multi-equipe v0.0.693):
//   - operadores com vínculo ATIVO na coleção operator_team_links (team = fila
//     do chamado) — Joãozinho vinculado a Nível 1/2/3 recebe de todas;
//   - fallback: operadores internos ativos com users.team = nome da fila.
//   Excluídos: o próprio operador atribuído (recebe notificação de atribuição
//   própria), o criador do chamado e inativos.
//
// CANAIS:
//   - SINO: registro em "notifications" (type "Atribuição", valor válido do
//     select), sempre (respeitando users.alerts_muted);
//   - E-MAIL: via Central de Alertas — alert_key "team_ticket_notify" (semeado
//     DESLIGADO pela migração 0674; gestão liga quando quiser). Dedupe via
//     email_sent_logs (padrão do projeto).
//
// LIÇÕES DO PROJETO APLICADAS (JSVM/Goja):
//   - TODA a lógica INLINE dentro de cada callback — funções de topo NÃO são
//     visíveis dentro dos callbacks (PoolJSVM executa cada um em VM separada);
//   - JSON.parse(String(raw)) para campos JSON;
//   - datetimes com espaço→T;
//   - link de e-mail FIXO https://logos-itsm.deltime.com.br (nunca de
//     Origin/Referer);
//   - Slugs de hook sem dígitos (team_ticket_notify).
// ============================================================================

// ---------------------------------------------------------------------------
// GATILHO 1: chamado NOVO entra na fila de uma equipe
// ---------------------------------------------------------------------------
onRecordAfterCreateSuccess(function (e) {
  var record = null
  try {
    record = e.record
  } catch (_) {
    record = null
  }
  if (!record) return e.next()

  try {
    var collectionName = record.collection().name
    if (collectionName !== 'tickets') return e.next()
  } catch (errCol) {
    console.error('[TEAM_NOTIFY] falha ao resolver coleção: ' + String(errCol))
    return e.next()
  }

  try {
    var queueId = record.getString('queue') || ''
    if (!queueId) return e.next()

    // ====== LÓGICA 100% INLINE (equipe → operadores → sino + e-mail) ======
    var APP = $app
    var BASE_URL = 'https://logos-itsm.deltime.com.br'
    var ALERT_KEY = 'team_ticket_notify'
    var trigger = 'created'
    var previousQueueName = ''

    // ---- Destinatários excluídos: responsável + criador do chamado ----
    var excludeMap = {}
    try {
      var assignedId = record.getString('assigned_to') || ''
      if (assignedId) excludeMap[assignedId] = true
    } catch (_) {}
    try {
      var creator = record.get('created_by')
      if (creator && typeof creator === 'object' && creator.id) excludeMap[creator.id] = true
      else if (typeof creator === 'string' && creator) excludeMap[creator] = true
    } catch (_) {}
    try {
      var authId = e.auth ? e.auth.id : ''
      if (authId) excludeMap[authId] = true
    } catch (_) {}

    // ---- Nome da fila (equipe) do chamado ----
    var queueName = ''
    try {
      queueName = APP.findRecordById('queues', queueId).getString('name') || ''
    } catch (_) {
      queueName = ''
    }

    // ---- (1) operadores vinculados por operator_team_links (ativos) ----
    var operators = []
    var seen = {}
    function addOperator(rec) {
      if (!rec || seen[rec.id]) return
      try {
        if (rec.getBool('active') === false) return
      } catch (_) {}
      if (excludeMap[rec.id]) return
      var email = (rec.getString('email') || '').trim().toLowerCase()
      if (email && excludeMap[email]) return
      seen[rec.id] = true
      operators.push(rec)
    }

    try {
      var cleanQ = String(queueId).replace(/"/g, '\\"')
      var links = APP.findRecordsByFilter(
        'operator_team_links',
        'team = "' + cleanQ + '" && active = true',
        '-created',
        100,
        0,
      )
      for (var li = 0; li < links.length; li++) {
        var linkOpId = links[li].getString('operator') || ''
        if (!linkOpId || seen[linkOpId]) continue
        try {
          addOperator(APP.findRecordById('users', linkOpId))
        } catch (_) {}
      }
    } catch (linkErr) {
      console.warn(
        '[TEAM_NOTIFY] falha ao resolver operator_team_links: ' +
          (linkErr && linkErr.message ? linkErr.message : String(linkErr)),
      )
    }

    // ---- (2) fallback: operadores internos ativos com users.team = fila ----
    if (queueName) {
      try {
        var cleanName = String(queueName).replace(/"/g, '\\"')
        var teamUsers = APP.findRecordsByFilter(
          'users',
          'active = true && team = "' + cleanName + '"',
          '-created',
          100,
          0,
        )
        for (var ti = 0; ti < teamUsers.length; ti++) addOperator(teamUsers[ti])
      } catch (tfErr) {
        console.warn(
          '[TEAM_NOTIFY] fallback users.team falhou: ' +
            (tfErr && tfErr.message ? tfErr.message : String(tfErr)),
        )
      }
    }

    if (!operators.length) {
      APP.logger().info(
        'team_notify: nenhum operador elegível na equipe — pulado',
        'ticket',
        record.id,
        'queue',
        queueName,
        'trigger',
        trigger,
      )
      return e.next()
    }

    var ticketNumber =
      record.getString('number') || record.getString('ticket_number') || record.id.slice(0, 8)
    var ticketTitle = (record.getString('title') || 'Sem título').trim()
    var priority = record.getString('priority') || 'Média'
    var nowHuman = ''
    try {
      var dNow = new Date()
      nowHuman =
        ('0' + dNow.getDate()).slice(-2) +
        '/' +
        ('0' + (dNow.getMonth() + 1)).slice(-2) +
        '/' +
        dNow.getFullYear() +
        ' às ' +
        ('0' + dNow.getHours()).slice(-2) +
        ':' +
        ('0' + dNow.getMinutes()).slice(-2)
    } catch (_) {
      nowHuman = ''
    }

    var bellTitle = 'Novo chamado para a sua equipe'
    var bellMessage =
      'Chamado #' +
      ticketNumber +
      ' - ' +
      ticketTitle +
      ' entrou na fila da equipe ' +
      queueName +
      '.'

    // ---- (a) SINO: notificações in-app (users.alerts_muted silencia) ----
    var bellOk = 0
    for (var ni = 0; ni < operators.length; ni++) {
      var opRec = operators[ni]
      try {
        if (opRec.getBool('alerts_muted') === true) continue
      } catch (_) {}
      try {
        var notifCol = APP.findCollectionByNameOrId('notifications')
        var notif = new Record(notifCol)
        notif.set('user', opRec.id)
        notif.set('title', bellTitle)
        notif.set('message', bellMessage)
        notif.set('type', 'Atribuição')
        notif.set('ticket', record.id)
        notif.set('read', false)
        APP.save(notif)
        bellOk++
      } catch (errNotif) {
        console.warn(
          '[TEAM_NOTIFY] falha na notificação in-app para ' +
            (opRec.getString('name') || opRec.id) +
            ': ' +
            (errNotif && errNotif.message ? errNotif.message : String(errNotif)),
        )
      }
    }
    APP.logger().info(
      'team_notify: notificações in-app criadas',
      'ticket',
      record.id,
      'trigger',
      trigger,
      'queue',
      queueName,
      'count',
      bellOk,
    )

    // ---- (b) E-MAIL: só com o alerta LIGADO na Central de Alertas ----
    var cfg = null
    try {
      cfg = APP.findFirstRecordByFilter('email_alert_settings', 'alert_key = "' + ALERT_KEY + '"')
    } catch (errCfg) {
      cfg = null
    }
    if (!cfg) {
      APP.logger().warn(
        'team_notify: e-mail ABORTADO — configuração não encontrada (alert_key=' + ALERT_KEY + ')',
      )
      return e.next()
    }
    if (!cfg.getBool('enabled')) {
      APP.logger().info('team_notify: e-mail PULADO — alerta DESLIGADO na Central de Alertas')
      return e.next()
    }

    var templateData = {
      chamado_numero: ticketNumber,
      titulo: ticketTitle,
      prioridade: priority,
      fila: queueName,
      fila_anterior: previousQueueName,
      gatilho: 'Novo chamado na fila',
      data_hora: nowHuman,
      data: nowHuman,
      link: BASE_URL + '/tickets?openTicketId=' + encodeURIComponent(ticketNumber),
    }

    function interpolate(template, data) {
      if (!template) return ''
      var result = template
      if (data && typeof data === 'object') {
        var keys = Object.keys(data)
        for (var i = 0; i < keys.length; i++) {
          var val = data[keys[i]] == null ? '' : String(data[keys[i]])
          result = result.replace(new RegExp('\\{\\{\\s*' + keys[i] + '\\s*\\}\\}', 'gi'), val)
        }
      }
      return result.replace(/\{\{\s*[a-zA-Z0-9_\-.]+\s*\}\}/g, '')
    }

    var primaryColor = cfg.getString('primary_color') || '#D97706'
    var headerTitle = cfg.getString('header_title') || 'Lógos AITSM'
    var headerSubtitle = cfg.getString('header_subtitle') || 'Central de Alertas • Chamados'
    var footerText = cfg.getString('footer_text') || 'Lógos AITSM • Central de Serviços Inteligente'

    var bodyTemplate =
      cfg.getString('body_template') || cfg.getString('default_body_template') || ''
    var bodyContent = interpolate(bodyTemplate, templateData)
    var buttonLabel = interpolate(cfg.getString('button_label') || 'Acessar', templateData)
    var buttonUrl = interpolate(cfg.getString('button_url_template') || '', templateData)
    var showButton = Boolean(cfg.getBool('show_button') && buttonUrl)

    var buttonHtml = ''
    if (showButton) {
      buttonHtml =
        '<table role="presentation" border="0" cellpadding="0" cellspacing="0" style="margin: 28px 0 16px 0;">' +
        '<tr><td align="center" style="border-radius: 6px; background-color: ' +
        primaryColor +
        ';">' +
        '<a href="' +
        buttonUrl +
        '" target="_blank" style="font-size: 15px; font-family: -apple-system, BlinkMacSystemFont, \'Segoe UI\', Roboto, Arial, sans-serif; color: #ffffff; text-decoration: none; padding: 12px 26px; border-radius: 6px; border: 1px solid ' +
        primaryColor +
        '; display: inline-block; font-weight: 600;">' +
        buttonLabel +
        '</a></td></tr></table>'
    }

    var htmlContent =
      '<!DOCTYPE html><html><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"></head>' +
      '<body style="margin: 0; padding: 24px; font-family: -apple-system, BlinkMacSystemFont, \'Segoe UI\', Roboto, Arial, sans-serif; background-color: #f1f5f9; color: #0f172a;">' +
      '<table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" style="max-width: 600px; margin: 0 auto; background: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0,0,0,0.1);">' +
      '<tr><td style="padding: 28px 32px; background: linear-gradient(135deg, #17181C 0%, #262930 100%); border-bottom: 3px solid ' +
      primaryColor +
      '; text-align: left;">' +
      '<span style="font-size: 20px; font-weight: 800; color: #FCD34D; letter-spacing: -0.5px;">' +
      headerTitle +
      '</span>' +
      (headerSubtitle
        ? '<p style="margin: 4px 0 0 0; font-size: 13px; color: #cbd5e1;">' +
          headerSubtitle +
          '</p>'
        : '') +
      '</td></tr>' +
      '<tr><td style="padding: 32px; line-height: 1.65; font-size: 15px; color: #334155;">' +
      bodyContent +
      buttonHtml +
      '</td></tr>' +
      '<tr><td style="padding: 22px 32px; background-color: #f8fafc; border-top: 1px solid #e2e8f0; font-size: 12px; color: #64748b; text-align: center; line-height: 1.5;">' +
      footerText +
      '</td></tr></table></body></html>'

    var textFallback = bodyContent
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
    var subjectTemplate =
      cfg.getString('subject_template') ||
      cfg.getString('default_subject_template') ||
      'Novo chamado na sua equipe: #{{chamado_numero}}'
    var subject = interpolate(subjectTemplate, templateData)

    for (var ei = 0; ei < operators.length; ei++) {
      var mailOp = operators[ei]
      var mailName = mailOp.getString('name') || 'Operador'
      var mailEmail = (mailOp.getString('email') || '').trim().toLowerCase()
      if (!mailEmail) {
        console.warn('[TEAM_NOTIFY] operador sem e-mail — pulado: ' + mailName)
        continue
      }

      // anti-duplicidade: alert_key + reference_id + recipient (email_sent_logs)
      var referenceId = record.id + ':' + trigger
      var alreadySent = false
      try {
        var cleanRecipient = String(mailEmail).trim().toLowerCase().replace(/"/g, '\\"')
        var cleanRefId = String(referenceId).trim().replace(/"/g, '\\"')
        var dupLog = APP.findFirstRecordByFilter(
          'email_sent_logs',
          'alert_key = "' +
            ALERT_KEY +
            '" && reference_id = "' +
            cleanRefId +
            '" && recipient = "' +
            cleanRecipient +
            '"',
        )
        alreadySent = !!dupLog
      } catch (_) {
        alreadySent = false
      }
      if (alreadySent) {
        APP.logger().info(
          'team_notify: e-mail já enviado para ' + mailName + ' — pulado (anti-duplicidade)',
        )
        continue
      }

      try {
        var senderAddress = 'noreply@mail.goskip.dev'
        var senderName = 'Lógos AITSM'
        try {
          var s = APP.settings
          if (typeof s === 'function') s = s()
          if (s && s.meta && s.meta.senderAddress) senderAddress = s.meta.senderAddress
          if (s && s.meta && s.meta.senderName) senderName = s.meta.senderName
        } catch (_) {}

        var message = new MailerMessage({
          from: { address: senderAddress, name: senderName },
          to: [{ address: mailEmail }],
          subject: subject,
          html: htmlContent,
          text: textFallback,
        })
        APP.newMailClient().send(message)

        try {
          var logCol = APP.findCollectionByNameOrId('email_sent_logs')
          var log = new Record(logCol)
          log.set('alert_key', ALERT_KEY)
          log.set('reference_id', String(referenceId).trim())
          log.set('recipient', String(mailEmail).trim().toLowerCase())
          log.set('sent_at', new Date().toISOString().replace('T', ' '))
          log.set('subject', subject || '')
          log.set('meta', JSON.stringify({ transport: 'skip_cloud', trigger: trigger }))
          APP.save(log)
        } catch (errL) {
          console.warn(
            '[TEAM_NOTIFY] falha ao salvar email_sent_logs: ' +
              (errL && errL.message ? errL.message : String(errL)),
          )
        }
        APP.logger().info(
          'team_notify: e-mail enviado | destinatario=' + mailEmail + ' | assunto=' + subject,
        )
      } catch (errSend) {
        console.warn(
          '[TEAM_NOTIFY] FALHA no envio | destinatario=' +
            mailEmail +
            ' | motivo: ' +
            (errSend && errSend.message ? errSend.message : String(errSend)),
        )
      }
    }
    APP.logger().info(
      'team_notify: ciclo de e-mail concluído | ticket=' + record.id + ' | trigger=' + trigger,
    )
  } catch (err) {
    console.error(
      '[TEAM_NOTIFY] FALHA inesperada na criação | motivo: ' +
        (err && err.message ? err.message : String(err)),
    )
  }
  return e.next()
}, 'tickets')

// ---------------------------------------------------------------------------
// GATILHO 2: reatribuição de chamado para OUTRA equipe
// ---------------------------------------------------------------------------
onRecordAfterUpdateSuccess(function (e) {
  var record = null
  try {
    record = e.record
  } catch (_) {
    record = null
  }
  if (!record) return e.next()

  try {
    var collectionName = record.collection().name
    if (collectionName !== 'tickets') return e.next()
  } catch (errCol) {
    console.error('[TEAM_NOTIFY] falha ao resolver coleção (update): ' + String(errCol))
    return e.next()
  }

  try {
    var newQueueId = record.getString('queue') || ''
    if (!newQueueId) return e.next()

    var oldQueueId = ''
    try {
      oldQueueId = record.original().getString('queue') || ''
    } catch (_) {
      oldQueueId = ''
    }
    if (!oldQueueId || oldQueueId === newQueueId) return e.next() // sem troca de equipe

    var previousQueueName = ''
    try {
      previousQueueName = $app.findRecordById('queues', oldQueueId).getString('name') || ''
    } catch (_) {
      previousQueueName = ''
    }

    // ====== LÓGICA 100% INLINE (equipe → operadores → sino + e-mail) ======
    var APP = $app
    var BASE_URL = 'https://logos-itsm.deltime.com.br'
    var ALERT_KEY = 'team_ticket_notify'
    var trigger = 'queue_changed'

    // ---- Destinatários excluídos: responsável + criador + quem moveu ----
    var excludeMap = {}
    try {
      var assignedId = record.getString('assigned_to') || ''
      if (assignedId) excludeMap[assignedId] = true
    } catch (_) {}
    try {
      var creator = record.get('created_by')
      if (creator && typeof creator === 'object' && creator.id) excludeMap[creator.id] = true
      else if (typeof creator === 'string' && creator) excludeMap[creator] = true
    } catch (_) {}
    try {
      var authId = e.auth ? e.auth.id : ''
      if (authId) excludeMap[authId] = true
    } catch (_) {}

    var queueName = ''
    try {
      queueName = APP.findRecordById('queues', newQueueId).getString('name') || ''
    } catch (_) {
      queueName = ''
    }

    var operators = []
    var seen = {}
    function addOperator(rec) {
      if (!rec || seen[rec.id]) return
      try {
        if (rec.getBool('active') === false) return
      } catch (_) {}
      if (excludeMap[rec.id]) return
      var email = (rec.getString('email') || '').trim().toLowerCase()
      if (email && excludeMap[email]) return
      seen[rec.id] = true
      operators.push(rec)
    }

    try {
      var cleanQ = String(newQueueId).replace(/"/g, '\\"')
      var links = APP.findRecordsByFilter(
        'operator_team_links',
        'team = "' + cleanQ + '" && active = true',
        '-created',
        100,
        0,
      )
      for (var li = 0; li < links.length; li++) {
        var linkOpId = links[li].getString('operator') || ''
        if (!linkOpId || seen[linkOpId]) continue
        try {
          addOperator(APP.findRecordById('users', linkOpId))
        } catch (_) {}
      }
    } catch (linkErr) {
      console.warn(
        '[TEAM_NOTIFY] falha ao resolver operator_team_links: ' +
          (linkErr && linkErr.message ? linkErr.message : String(linkErr)),
      )
    }

    if (queueName) {
      try {
        var cleanName = String(queueName).replace(/"/g, '\\"')
        var teamUsers = APP.findRecordsByFilter(
          'users',
          'active = true && team = "' + cleanName + '"',
          '-created',
          100,
          0,
        )
        for (var ti = 0; ti < teamUsers.length; ti++) addOperator(teamUsers[ti])
      } catch (tfErr) {
        console.warn(
          '[TEAM_NOTIFY] fallback users.team falhou: ' +
            (tfErr && tfErr.message ? tfErr.message : String(tfErr)),
        )
      }
    }

    if (!operators.length) {
      APP.logger().info(
        'team_notify: nenhum operador elegível na equipe — pulado',
        'ticket',
        record.id,
        'queue',
        queueName,
        'trigger',
        trigger,
      )
      return e.next()
    }

    var ticketNumber =
      record.getString('number') || record.getString('ticket_number') || record.id.slice(0, 8)
    var ticketTitle = (record.getString('title') || 'Sem título').trim()
    var priority = record.getString('priority') || 'Média'
    var nowHuman = ''
    try {
      var dNow = new Date()
      nowHuman =
        ('0' + dNow.getDate()).slice(-2) +
        '/' +
        ('0' + (dNow.getMonth() + 1)).slice(-2) +
        '/' +
        dNow.getFullYear() +
        ' às ' +
        ('0' + dNow.getHours()).slice(-2) +
        ':' +
        ('0' + dNow.getMinutes()).slice(-2)
    } catch (_) {
      nowHuman = ''
    }

    var bellTitle = 'Chamado reatribuído para a sua equipe'
    var bellMessage =
      'Chamado #' +
      ticketNumber +
      ' - ' +
      ticketTitle +
      ' foi reatribuído para a equipe ' +
      queueName +
      (previousQueueName ? ' (antes em ' + previousQueueName + ')' : '') +
      '.'

    // ---- (a) SINO: notificações in-app (users.alerts_muted silencia) ----
    var bellOk = 0
    for (var ni = 0; ni < operators.length; ni++) {
      var opRec = operators[ni]
      try {
        if (opRec.getBool('alerts_muted') === true) continue
      } catch (_) {}
      try {
        var notifCol = APP.findCollectionByNameOrId('notifications')
        var notif = new Record(notifCol)
        notif.set('user', opRec.id)
        notif.set('title', bellTitle)
        notif.set('message', bellMessage)
        notif.set('type', 'Atribuição')
        notif.set('ticket', record.id)
        notif.set('read', false)
        APP.save(notif)
        bellOk++
      } catch (errNotif) {
        console.warn(
          '[TEAM_NOTIFY] falha na notificação in-app para ' +
            (opRec.getString('name') || opRec.id) +
            ': ' +
            (errNotif && errNotif.message ? errNotif.message : String(errNotif)),
        )
      }
    }
    APP.logger().info(
      'team_notify: notificações in-app criadas',
      'ticket',
      record.id,
      'trigger',
      trigger,
      'queue',
      queueName,
      'count',
      bellOk,
    )

    // ---- (b) E-MAIL: só com o alerta LIGADO na Central de Alertas ----
    var cfg = null
    try {
      cfg = APP.findFirstRecordByFilter('email_alert_settings', 'alert_key = "' + ALERT_KEY + '"')
    } catch (errCfg) {
      cfg = null
    }
    if (!cfg) {
      APP.logger().warn(
        'team_notify: e-mail ABORTADO — configuração não encontrada (alert_key=' + ALERT_KEY + ')',
      )
      return e.next()
    }
    if (!cfg.getBool('enabled')) {
      APP.logger().info('team_notify: e-mail PULADO — alerta DESLIGADO na Central de Alertas')
      return e.next()
    }

    var templateData = {
      chamado_numero: ticketNumber,
      titulo: ticketTitle,
      prioridade: priority,
      fila: queueName,
      fila_anterior: previousQueueName,
      gatilho: 'Reatribuição para a fila',
      data_hora: nowHuman,
      data: nowHuman,
      link: BASE_URL + '/tickets?openTicketId=' + encodeURIComponent(ticketNumber),
    }

    function interpolate(template, data) {
      if (!template) return ''
      var result = template
      if (data && typeof data === 'object') {
        var keys = Object.keys(data)
        for (var i = 0; i < keys.length; i++) {
          var val = data[keys[i]] == null ? '' : String(data[keys[i]])
          result = result.replace(new RegExp('\\{\\{\\s*' + keys[i] + '\\s*\\}\\}', 'gi'), val)
        }
      }
      return result.replace(/\{\{\s*[a-zA-Z0-9_\-.]+\s*\}\}/g, '')
    }

    var primaryColor = cfg.getString('primary_color') || '#D97706'
    var headerTitle = cfg.getString('header_title') || 'Lógos AITSM'
    var headerSubtitle = cfg.getString('header_subtitle') || 'Central de Alertas • Chamados'
    var footerText = cfg.getString('footer_text') || 'Lógos AITSM • Central de Serviços Inteligente'

    var bodyTemplate =
      cfg.getString('body_template') || cfg.getString('default_body_template') || ''
    var bodyContent = interpolate(bodyTemplate, templateData)
    var buttonLabel = interpolate(cfg.getString('button_label') || 'Acessar', templateData)
    var buttonUrl = interpolate(cfg.getString('button_url_template') || '', templateData)
    var showButton = Boolean(cfg.getBool('show_button') && buttonUrl)

    var buttonHtml = ''
    if (showButton) {
      buttonHtml =
        '<table role="presentation" border="0" cellpadding="0" cellspacing="0" style="margin: 28px 0 16px 0;">' +
        '<tr><td align="center" style="border-radius: 6px; background-color: ' +
        primaryColor +
        ';">' +
        '<a href="' +
        buttonUrl +
        '" target="_blank" style="font-size: 15px; font-family: -apple-system, BlinkMacSystemFont, \'Segoe UI\', Roboto, Arial, sans-serif; color: #ffffff; text-decoration: none; padding: 12px 26px; border-radius: 6px; border: 1px solid ' +
        primaryColor +
        '; display: inline-block; font-weight: 600;">' +
        buttonLabel +
        '</a></td></tr></table>'
    }

    var htmlContent =
      '<!DOCTYPE html><html><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"></head>' +
      '<body style="margin: 0; padding: 24px; font-family: -apple-system, BlinkMacSystemFont, \'Segoe UI\', Roboto, Arial, sans-serif; background-color: #f1f5f9; color: #0f172a;">' +
      '<table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" style="max-width: 600px; margin: 0 auto; background: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0,0,0,0.1);">' +
      '<tr><td style="padding: 28px 32px; background: linear-gradient(135deg, #17181C 0%, #262930 100%); border-bottom: 3px solid ' +
      primaryColor +
      '; text-align: left;">' +
      '<span style="font-size: 20px; font-weight: 800; color: #FCD34D; letter-spacing: -0.5px;">' +
      headerTitle +
      '</span>' +
      (headerSubtitle
        ? '<p style="margin: 4px 0 0 0; font-size: 13px; color: #cbd5e1;">' +
          headerSubtitle +
          '</p>'
        : '') +
      '</td></tr>' +
      '<tr><td style="padding: 32px; line-height: 1.65; font-size: 15px; color: #334155;">' +
      bodyContent +
      buttonHtml +
      '</td></tr>' +
      '<tr><td style="padding: 22px 32px; background-color: #f8fafc; border-top: 1px solid #e2e8f0; font-size: 12px; color: #64748b; text-align: center; line-height: 1.5;">' +
      footerText +
      '</td></tr></table></body></html>'

    var textFallback = bodyContent
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
    var subjectTemplate =
      cfg.getString('subject_template') ||
      cfg.getString('default_subject_template') ||
      'Chamado reatribuído para a sua equipe: #{{chamado_numero}}'
    var subject = interpolate(subjectTemplate, templateData)

    for (var ei = 0; ei < operators.length; ei++) {
      var mailOp = operators[ei]
      var mailName = mailOp.getString('name') || 'Operador'
      var mailEmail = (mailOp.getString('email') || '').trim().toLowerCase()
      if (!mailEmail) {
        console.warn('[TEAM_NOTIFY] operador sem e-mail — pulado: ' + mailName)
        continue
      }

      // anti-duplicidade: alert_key + reference_id + recipient (email_sent_logs)
      var referenceId = record.id + ':' + trigger
      var alreadySent = false
      try {
        var cleanRecipient = String(mailEmail).trim().toLowerCase().replace(/"/g, '\\"')
        var cleanRefId = String(referenceId).trim().replace(/"/g, '\\"')
        var dupLog = APP.findFirstRecordByFilter(
          'email_sent_logs',
          'alert_key = "' +
            ALERT_KEY +
            '" && reference_id = "' +
            cleanRefId +
            '" && recipient = "' +
            cleanRecipient +
            '"',
        )
        alreadySent = !!dupLog
      } catch (_) {
        alreadySent = false
      }
      if (alreadySent) {
        APP.logger().info(
          'team_notify: e-mail já enviado para ' + mailName + ' — pulado (anti-duplicidade)',
        )
        continue
      }

      try {
        var senderAddress = 'noreply@mail.goskip.dev'
        var senderName = 'Lógos AITSM'
        try {
          var s = APP.settings
          if (typeof s === 'function') s = s()
          if (s && s.meta && s.meta.senderAddress) senderAddress = s.meta.senderAddress
          if (s && s.meta && s.meta.senderName) senderName = s.meta.senderName
        } catch (_) {}

        var message = new MailerMessage({
          from: { address: senderAddress, name: senderName },
          to: [{ address: mailEmail }],
          subject: subject,
          html: htmlContent,
          text: textFallback,
        })
        APP.newMailClient().send(message)

        try {
          var logCol = APP.findCollectionByNameOrId('email_sent_logs')
          var log = new Record(logCol)
          log.set('alert_key', ALERT_KEY)
          log.set('reference_id', String(referenceId).trim())
          log.set('recipient', String(mailEmail).trim().toLowerCase())
          log.set('sent_at', new Date().toISOString().replace('T', ' '))
          log.set('subject', subject || '')
          log.set('meta', JSON.stringify({ transport: 'skip_cloud', trigger: trigger }))
          APP.save(log)
        } catch (errL) {
          console.warn(
            '[TEAM_NOTIFY] falha ao salvar email_sent_logs: ' +
              (errL && errL.message ? errL.message : String(errL)),
          )
        }
        APP.logger().info(
          'team_notify: e-mail enviado | destinatario=' + mailEmail + ' | assunto=' + subject,
        )
      } catch (errSend) {
        console.warn(
          '[TEAM_NOTIFY] FALHA no envio | destinatario=' +
            mailEmail +
            ' | motivo: ' +
            (errSend && errSend.message ? errSend.message : String(errSend)),
        )
      }
    }
    APP.logger().info(
      'team_notify: ciclo de e-mail concluído | ticket=' + record.id + ' | trigger=' + trigger,
    )
  } catch (err) {
    console.error(
      '[TEAM_NOTIFY] FALHA inesperada na atualização | motivo: ' +
        (err && err.message ? err.message : String(err)),
    )
  }
  return e.next()
}, 'tickets')
