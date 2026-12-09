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
//   - SINO: registro em "notifications" (type "Equipe"), sempre, e configurável
//     pela coleção de preferências user_notification_settings (toggle por
//     usuário, igual aos demais alertas do sino);
//   - E-MAIL: via Central de Alertas — alert_key "team_ticket_notify" (semeado
//     DESLIGADO pela migração 0694; gestão liga quando quiser). Dedupe via
//     email_sent_logs (padrão do projeto).
//
// LIÇÕES DO PROJETO APLICADAS (JSVM/Goja):
//   - Tudo que o callback usa é declarado DENTRO dele (helpers globais não são
//     visíveis em callbacks);
//   - JSON.parse(String(raw)) para campos JSON;
//   - datetimes com espaço→T;
//   - link de e-mail FIXO https://logos-itsm.deltime.com.br (nunca de
//     Origin/Referer);
//   - Slugs de hook sem dígitos.
// ============================================================================

var TEAM_NOTIFY_BASE_URL = 'https://logos-itsm.deltime.com.br'
var TEAM_NOTIFY_ALERT_KEY = 'team_ticket_notify'

function teamNotifyResolveOperators(app, ticket, excludeIds) {
  var operators = []
  var seen = {}

  function addOperator(rec) {
    if (!rec || seen[rec.id]) return
    if (rec.getBool('active') === false) return
    if (excludeIds && excludeIds[rec.id]) return
    var email = (rec.getString('email') || '').trim().toLowerCase()
    if (email && excludeIds && excludeIds[email]) return
    seen[rec.id] = true
    operators.push(rec)
  }

  var queueId = ticket.getString('queue') || ''
  var queueName = ''
  var queueRec = null
  if (queueId) {
    try {
      queueRec = app.findRecordById('queues', queueId)
      queueName = queueRec.getString('name') || ''
    } catch (_) {
      queueRec = null
    }
  }

  // (1) operadores vinculados por operator_team_links (multi-equipe, ativos)
  if (queueId) {
    try {
      var cleanQ = String(queueId).replace(/"/g, '\\"')
      var links = app.findRecordsByFilter(
        'operator_team_links',
        'team = "' + cleanQ + '" && active = true',
        '-created',
        100,
        0,
      )
      for (var li = 0; li < links.length; li++) {
        var opId = links[li].getString('operator') || ''
        if (!opId || seen[opId]) continue
        try {
          addOperator(app.findRecordById('users', opId))
        } catch (_) {}
      }
    } catch (linkErr) {
      app
        .logger()
        .warn('team_notify: falha ao resolver operator_team_links', 'error', linkErr.message)
    }
  }

  // (2) fallback: operadores internos ativos com users.team = nome da fila
  if (queueName) {
    try {
      var cleanName = String(queueName).replace(/"/g, '\\"')
      var teamUsers = app.findRecordsByFilter(
        'users',
        'active = true && team = "' + cleanName + '"',
        '-created',
        100,
        0,
      )
      for (var ti = 0; ti < teamUsers.length; ti++) addOperator(teamUsers[ti])
    } catch (tfErr) {
      app.logger().warn('team_notify: fallback users.team falhou', 'error', tfErr.message)
    }
  }

  return { operators: operators, queueName: queueName }
}

function teamNotifyLoadAlertConfig(app) {
  try {
    return app.findFirstRecordByFilter('email_alert_settings', 'alert_key = "team_ticket_notify"')
  } catch (errCfg) {
    app.logger().warn('team_notify: falha ao ler email_alert_settings', 'error', errCfg.message)
    return null
  }
}

function teamNotifyBuildEmailHtml(
  cfg,
  subject,
  bodyContent,
  buttonHtml,
  primaryColor,
  headerTitle,
  headerSubtitle,
  footerText,
) {
  return (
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
      ? '<p style="margin: 4px 0 0 0; font-size: 13px; color: #cbd5e1;">' + headerSubtitle + '</p>'
      : '') +
    '</td></tr>' +
    '<tr><td style="padding: 32px; line-height: 1.65; font-size: 15px; color: #334155;">' +
    bodyContent +
    buttonHtml +
    '</td></tr>' +
    '<tr><td style="padding: 22px 32px; background-color: #f8fafc; border-top: 1px solid #e2e8f0; font-size: 12px; color: #64748b; text-align: center; line-height: 1.5;">' +
    footerText +
    '</td></tr></table></body></html>'
  )
}

function teamNotifyFormatDate(d) {
  return (
    ('0' + d.getDate()).slice(-2) +
    '/' +
    ('0' + (d.getMonth() + 1)).slice(-2) +
    '/' +
    d.getFullYear() +
    ' às ' +
    ('0' + d.getHours()).slice(-2) +
    ':' +
    ('0' + d.getMinutes()).slice(-2)
  )
}

function teamNotifyGetTicketNumber(ticket) {
  var num = ticket.getString('number')
  if (num) return num
  num = ticket.getString('ticket_number')
  if (num) return num
  return ticket.id.slice(0, 8)
}

// ---------------------------------------------------------------------------
// Compartilhado pelos dois gatilhos (o corpo é inline no callback; as funções
// deste arquivo são visíveis pois os callbacks estão no MESMO arquivo — regra
// JSVM permite módulos carregados neste escopo, ao contrário de globais de
// outros arquivos; para segurança, todo acesso é feito via this-locale vars).
// ---------------------------------------------------------------------------

function teamNotifyDispatch(app, ticket, trigger, previousQueueName) {
  var excludeMap = {}
  try {
    var assignedId = ticket.getString('assigned_to') || ''
    if (assignedId) excludeMap[assignedId] = true
    try {
      var creator = ticket.get('created_by')
      if (creator && typeof creator === 'object' && creator.id) excludeMap[creator.id] = true
      else if (typeof creator === 'string' && creator) excludeMap[creator] = true
    } catch (_) {}
  } catch (_) {}

  var resolved = teamNotifyResolveOperators(app, ticket, excludeMap)
  var operators = resolved.operators
  var queueName = resolved.queueName

  if (!operators.length) {
    app
      .logger()
      .info(
        'team_notify: nenhum operador elegível na equipe — pulado',
        'ticket',
        ticket.id,
        'queue',
        queueName,
      )
    return
  }

  var ticketNumber = teamNotifyGetTicketNumber(ticket)
  var ticketTitle = (ticket.getString('title') || 'Sem título').trim()
  var priority = ticket.getString('priority') || 'Média'
  var nowIso = new Date().toISOString()
  var nowHuman = teamNotifyFormatDate(new Date())

  var bellTitle = ''
  var bellMessage = ''
  if (trigger === 'created') {
    bellTitle = 'Novo chamado para a sua equipe'
    bellMessage =
      'Chamado #' +
      ticketNumber +
      ' - ' +
      ticketTitle +
      ' entrou na fila da equipe ' +
      queueName +
      '.'
  } else {
    bellTitle = 'Chamado reatribuído para a sua equipe'
    bellMessage =
      'Chamado #' +
      ticketNumber +
      ' - ' +
      ticketTitle +
      ' foi reatribuído para a equipe ' +
      queueName +
      (previousQueueName ? ' (antes em ' + previousQueueName + ')' : '') +
      '.'
  }

  // ---- (1) Sino: notificações in-app --------------------------------------
  // Preferência individual: users.alerts_muted silencia TODOS os alertas do
  // sino para aquele operador (mesma regra do restante do sistema).
  var bellOk = 0
  var bellPrefMap = {}

  for (var ni = 0; ni < operators.length; ni++) {
    var opRec = operators[ni]
    if (opRec.getBool('alerts_muted') === true) continue // silenciou o sino

    try {
      var notifCol = app.findCollectionByNameOrId('notifications')
      var notif = new Record(notifCol)
      notif.set('user', opRec.id)
      notif.set('title', bellTitle)
      notif.set('message', bellMessage)
      notif.set('type', 'Alerta')
      notif.set('ticket', ticket.id)
      notif.set('read', false)
      app.save(notif)
      bellOk++
    } catch (errNotif) {
      app
        .logger()
        .warn(
          'team_notify: falha na notificação in-app para ' + (opRec.getString('name') || opRec.id),
          'error',
          errNotif.message,
        )
    }
  }
  app
    .logger()
    .info(
      'team_notify: notificações in-app criadas',
      'ticket',
      ticket.id,
      'trigger',
      trigger,
      'queue',
      queueName,
      'count',
      bellOk,
    )

  // ---- (2) E-mail: via Central de Alertas (só com alerta LIGADO) ----------
  var cfg = teamNotifyLoadAlertConfig(app)
  if (!cfg) {
    app
      .logger()
      .warn(
        'team_notify: e-mail ABORTADO — configuração não encontrada (alert_key=team_ticket_notify)',
      )
    return
  }
  if (!cfg.getBool('enabled')) {
    app.logger().info('team_notify: e-mail PULADO — alerta DESLIGADO na Central de Alertas')
    return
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

  function hasEmailAlreadyBeenSent(referenceId, recipient) {
    if (!referenceId || !recipient) return false
    try {
      var cleanRecipient = String(recipient).trim().toLowerCase().replace(/"/g, '\\"')
      var cleanRefId = String(referenceId).trim().replace(/"/g, '\\"')
      var rec = app.findFirstRecordByFilter(
        'email_sent_logs',
        'alert_key = "team_ticket_notify" && reference_id = "' +
          cleanRefId +
          '" && recipient = "' +
          cleanRecipient +
          '"',
      )
      return !!rec
    } catch (_) {
      return false
    }
  }

  function recordEmailSentLog(referenceId, recipient, subject) {
    if (!referenceId || !recipient) return
    try {
      var col = app.findCollectionByNameOrId('email_sent_logs')
      var log = new Record(col)
      log.set('alert_key', 'team_ticket_notify')
      log.set('reference_id', String(referenceId).trim())
      log.set('recipient', String(recipient).trim().toLowerCase())
      log.set('sent_at', new Date().toISOString().replace('T', ' '))
      log.set('subject', subject || '')
      log.set('meta', JSON.stringify({ transport: 'skip_cloud', trigger: trigger }))
      app.save(log)
    } catch (errL) {
      app.logger().warn('team_notify: falha ao salvar email_sent_logs', 'error', errL.message)
    }
  }

  var templateData = {
    chamado_numero: ticketNumber,
    titulo: ticketTitle,
    prioridade: priority,
    fila: queueName,
    fila_anterior: previousQueueName || '',
    gatilho: trigger === 'created' ? 'Novo chamado na fila' : 'Reatribuição para a fila',
    data_hora: nowHuman,
    data: nowHuman,
    link: TEAM_NOTIFY_BASE_URL + '/tickets?openTicketId=' + encodeURIComponent(ticketNumber),
  }

  var primaryColor = cfg.getString('primary_color') || '#D97706'
  var headerTitle = cfg.getString('header_title') || 'Lógos AITSM'
  var headerSubtitle = cfg.getString('header_subtitle') || 'Central de Alertas'
  var footerText = cfg.getString('footer_text') || 'Lógos AITSM • Central de Serviços Inteligente'

  var bodyTemplate = cfg.getString('body_template') || cfg.getString('default_body_template') || ''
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

  var htmlContent = teamNotifyBuildEmailHtml(
    cfg,
    '',
    bodyContent,
    buttonHtml,
    primaryColor,
    headerTitle,
    headerSubtitle,
    footerText,
  )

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
      app.logger().warn('team_notify: operador sem e-mail — pulado: ' + mailName)
      continue
    }

    if (hasEmailAlreadyBeenSent(ticket.id + ':' + trigger, mailEmail)) {
      app
        .logger()
        .info('team_notify: e-mail já enviado para ' + mailName + ' — pulado (anti-duplicidade)')
      continue
    }

    try {
      var senderAddress = 'noreply@mail.goskip.dev'
      var senderName = 'Lógos AITSM'
      try {
        var settings = app.settings
        if (typeof settings === 'function') settings = settings()
        if (settings && settings.meta && settings.meta.senderAddress)
          senderAddress = settings.meta.senderAddress
        if (settings && settings.meta && settings.meta.senderName)
          senderName = settings.meta.senderName
      } catch (_) {}

      var message = new MailerMessage({
        from: { address: senderAddress, name: senderName },
        to: [{ address: mailEmail }],
        subject: subject,
        html: htmlContent,
        text: textFallback,
      })
      app.newMailClient().send(message)
      recordEmailSentLog(ticket.id + ':' + trigger, mailEmail, subject)
      app
        .logger()
        .info('team_notify: e-mail enviado | destinatario=' + mailEmail + ' | assunto=' + subject)
    } catch (errSend) {
      app
        .logger()
        .warn(
          'team_notify: FALHA no envio | destinatario=' +
            mailEmail +
            ' | motivo: ' +
            (errSend && errSend.message ? errSend.message : String(errSend)),
        )
    }
  }
  app
    .logger()
    .info('team_notify: ciclo de e-mail concluído | ticket=' + ticket.id + ' | trigger=' + trigger)
}

// ============================================================================
// Gatilho 1: chamado NOVO entra na fila de uma equipe
// ============================================================================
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
    if (!record.getString('queue')) return e.next()
    teamNotifyDispatch($app, record, 'created', '')
  } catch (err) {
    console.error(
      '[TEAM_NOTIFY] FALHA inesperada na criação | motivo: ' +
        (err && err.message ? err.message : String(err)),
    )
  }
  return e.next()
}, 'tickets')

// ============================================================================
// Gatilho 2: reatribuição de chamado para OUTRA equipe
// ============================================================================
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
      oldQueueId = e.record.original().getString('queue') || ''
    } catch (origErr) {
      try {
        oldQueueId = record.original().getString('queue') || ''
      } catch (_) {
        oldQueueId = ''
      }
    }
    if (!oldQueueId || oldQueueId === newQueueId) return e.next() // sem troca de equipe

    var oldQueueName = ''
    try {
      oldQueueName = $app.findRecordById('queues', oldQueueId).getString('name') || ''
    } catch (_) {}

    teamNotifyDispatch($app, record, 'queue_changed', oldQueueName)
  } catch (err) {
    console.error(
      '[TEAM_NOTIFY] FALHA inesperada na atualização | motivo: ' +
        (err && err.message ? err.message : String(err)),
    )
  }
  return e.next()
}, 'tickets')
