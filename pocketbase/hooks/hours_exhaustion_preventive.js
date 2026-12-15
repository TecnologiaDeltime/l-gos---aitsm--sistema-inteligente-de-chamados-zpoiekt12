// Cron: ALERTA PREVENTIVO DE ESTOURO DE HORAS (núcleo da 0.0.734).
//
// Roda a cada 10 minutos. Para cada contrato ATIVO com acordo de horas, calcula
// o consumo por nível de atendimento (Backoffice é subárea do Nível 1 — seu
// consumo debita de hours_level1) somando as durações das interações dos
// chamados do contrato cuja fila pertence ao nível.
//
// Percentuais de aviso lidos de system_settings.hour_warning_thresholds
// (texto "80,95" — migração 0691; ausente/vazio = padrão 80,95).
//
// Ao cruzar um percentual ainda não notificado para o par contrato+nível:
//   - Notificação in-app (notifications, type="Alerta") para perfis admin/gestor
//   - E-mail com template da email_alert_settings, APENAS se o alerta
//     correspondente estiver ligado na Central de Alertas (migração 0690):
//       * maior percentual  -> hours_exhaustion_critical
//       * demais percentuais -> hours_exhaustion_warning_80
//
// Dedupe: ledger em email_sent_logs (alert_key "hours_exhaustion_preventive",
// reference_id = contrato_nivel_percentuall_usuario) — o mesmo aviso do mesmo
// contrato/nível nunca é reenviado em execuções seguintes.
//
// Padrões seguidos (JSVM): escopo próprio, tudo inline, cronAdd('nome','agenda',fn);
// consumo calculado como em level_consumption_alerts.js (0.0.730).
cronAdd('hours_exhaustion_preventive', '*/10 * * * *', function () {
  var LEDGER_KEY = 'hours_exhaustion_preventive'

  // Níveis e campos de horas contratadas no contrato. Backoffice (subárea do
  // Nível 1) soma ao consumo de hours_level1 — regra permanente do projeto.
  var LEVELS = [
    { key: 'nivel1', label: 'Nível 1', field: 'hours_level1', queueLabels: 'Nível 1|Backoffice' },
    { key: 'nivel2', label: 'Nível 2', field: 'hours_level2', queueLabels: 'Nível 2' },
    { key: 'nivel3', label: 'Nível 3', field: 'hours_level3', queueLabels: 'Nível 3' },
    {
      key: 'consultoria',
      label: 'Consultoria',
      field: 'hours_consultoria',
      queueLabels: 'Consultoria',
    },
    {
      key: 'administrativo',
      label: 'Administrativo',
      field: 'hours_administrativo',
      queueLabels: 'Administrativo',
    },
  ]

  function p2(n) {
    return (n < 10 ? '0' : '') + n
  }
  function fmtDate(d) {
    return (
      p2(d.getDate()) +
      '/' +
      p2(d.getMonth() + 1) +
      '/' +
      d.getFullYear() +
      ' ' +
      p2(d.getHours()) +
      ':' +
      p2(d.getMinutes())
    )
  }
  function renderTpl(tpl, vars) {
    var out = String(tpl || '')
    for (var k in vars) {
      out = out.split('{{' + k + '}}').join(vars[k])
    }
    return out
  }
  function escapeHtml(s) {
    return String(s == null ? '' : s)
      .split('&')
      .join('&amp;')
      .split('<')
      .join('&lt;')
      .split('>')
      .join('&gt;')
  }

  // ---- Percentuais configurados (system_settings.hour_warning_thresholds) ----
  var thresholds = [80, 95]
  try {
    var settings = $app.findFirstRecordByFilter('system_settings', 'key = "global"')
    if (settings) {
      var rawTh = String(settings.getString('hour_warning_thresholds') || '').trim()
      if (rawTh !== '') {
        var parsed = []
        var parts = rawTh.split(',')
        for (var pi = 0; pi < parts.length; pi++) {
          var n = Math.round(parseFloat(parts[pi]))
          if (n > 0 && n <= 100 && parsed.indexOf(n) === -1) parsed.push(n)
        }
        if (parsed.length > 0) {
          parsed.sort(function (a, b) {
            return a - b
          })
          thresholds = parsed
        }
      }
    }
  } catch (errSettings) {
    $app
      .logger()
      .warn(
        'hours_exhaustion_preventive: falha ao ler thresholds, usando padrão 80,95',
        'error',
        String(errSettings),
      )
  }
  var maxThreshold = thresholds[thresholds.length - 1]

  // ---- Templates da Central de Alertas (0690): ligados/desligados lá ----
  var alertSettings = {}
  var alertKeys = ['hours_exhaustion_warning_80', 'hours_exhaustion_critical']
  for (var ak = 0; ak < alertKeys.length; ak++) {
    try {
      alertSettings[alertKeys[ak]] = $app.findFirstRecordByFilter(
        'email_alert_settings',
        'alert_key = "' + alertKeys[ak] + '"',
      )
    } catch (_) {
      alertSettings[alertKeys[ak]] = null
    }
  }

  // ---- Destinatários: perfis admin/gestor ----
  var recipients = []
  try {
    recipients = $app.findRecordsByFilter('users', 'role = "admin" || role = "gestor"', '', 0, 0)
  } catch (errUsers) {
    $app
      .logger()
      .error(
        'hours_exhaustion_preventive: falha ao buscar destinatários',
        'error',
        String(errUsers),
      )
    return
  }
  if (recipients.length === 0) return

  // ---- Contratos ativos ----
  var contracts = []
  try {
    contracts = $app.findRecordsByFilter('contracts', 'status = "Ativo"', '-created', 0, 0)
  } catch (errContracts) {
    $app
      .logger()
      .error(
        'hours_exhaustion_preventive: falha ao buscar contratos',
        'error',
        String(errContracts),
      )
    return
  }
  if (contracts.length === 0) return

  var notifCol = $app.findCollectionByNameOrId('notifications')
  var ledgerCol = $app.findCollectionByNameOrId('email_sent_logs')
  var queueLevelCache = {}

  function queueLevel(queueId) {
    if (!queueId) return ''
    if (queueLevelCache[queueId] !== undefined) return queueLevelCache[queueId]
    var lv = ''
    try {
      lv = $app.findRecordById('queues', queueId).getString('level')
    } catch (_) {}
    queueLevelCache[queueId] = lv
    return lv
  }

  function alreadySent(refId) {
    try {
      $app.findFirstRecordByFilter(
        'email_sent_logs',
        'alert_key = "' + LEDGER_KEY + '" && reference_id = "' + refId + '"',
      )
      return true
    } catch (_) {
      return false
    }
  }

  function writeLedger(refId, recipientEmail, subject) {
    try {
      var log = new Record(ledgerCol)
      log.set('alert_key', LEDGER_KEY)
      log.set('reference_id', refId)
      log.set('recipient', recipientEmail)
      log.set('sent_at', new Date().toISOString())
      log.set('subject', subject)
      $app.save(log)
    } catch (errLog) {
      $app
        .logger()
        .warn(
          'hours_exhaustion_preventive: falha ao gravar ledger ' + refId,
          'error',
          String(errLog),
        )
    }
  }

  var notifCount = 0
  var emailCount = 0

  for (var ci = 0; ci < contracts.length; ci++) {
    var contract = contracts[ci]
    var contractId = contract.id
    var contractNumber = contract.getString('number') || 'N/A'
    var companyId = contract.getString('company')

    var companyName = 'N/A'
    try {
      var company = $app.findRecordById('companies', companyId)
      companyName =
        company.getString('trade_name') ||
        company.getString('legal_name') ||
        company.getString('name') ||
        'N/A'
    } catch (_) {}

    // Consumo por nível: uma varredura nos chamados do contrato
    var consumedByLevel = {}
    for (var li = 0; li < LEVELS.length; li++) consumedByLevel[LEVELS[li].key] = 0

    try {
      var tickets = $app.findRecordsByFilter('tickets', 'contract = "' + contractId + '"', '', 0, 0)
      for (var ti = 0; ti < tickets.length; ti++) {
        var qLevel = queueLevel(tickets[ti].getString('queue'))
        if (qLevel === '') continue
        for (var lj = 0; lj < LEVELS.length; lj++) {
          if (LEVELS[lj].queueLabels.split('|').indexOf(qLevel) !== -1) {
            var interactions = []
            try {
              interactions = $app.findRecordsByFilter(
                'ticket_interactions',
                'ticket = "' + tickets[ti].id + '"',
                '',
                0,
                0,
              )
            } catch (_) {}
            for (var ii = 0; ii < interactions.length; ii++) {
              consumedByLevel[LEVELS[lj].key] += interactions[ii].getFloat('duration_minutes') || 0
            }
            break
          }
        }
      }
    } catch (errCalc) {
      $app
        .logger()
        .error(
          'hours_exhaustion_preventive: falha ao calcular consumo do contrato ' + contractNumber,
          'error',
          String(errCalc),
        )
      continue
    }

    for (var lk = 0; lk < LEVELS.length; lk++) {
      var level = LEVELS[lk]
      var contractedHours = contract.getFloat(level.field) || 0
      if (contractedHours <= 0) continue

      var consumedHours = (consumedByLevel[level.key] || 0) / 60
      var pct = (consumedHours / contractedHours) * 100
      var pctRounded = Math.round(pct)
      var saldo = contractedHours - consumedHours

      // Maior percentual cruzado ainda não notificado (do mais alto ao mais baixo)
      var targetThreshold = 0
      for (var tk = thresholds.length - 1; tk >= 0; tk--) {
        var t = thresholds[tk]
        if (pct >= t && !alreadySent(contractId + '_' + level.key + '_' + t)) {
          targetThreshold = t
          break
        }
      }
      if (targetThreshold === 0) continue

      // Template: maior percentual = crítico; demais = atenção
      var alertKey =
        targetThreshold === maxThreshold
          ? 'hours_exhaustion_critical'
          : 'hours_exhaustion_warning_80'
      var tpl = alertSettings[alertKey] || null
      var emailOn = !!(tpl && tpl.getBool('enabled'))

      var vars = {
        contrato: contractNumber,
        empresa: companyName,
        nivel: level.label + ' (Backoffice soma ao Nível 1)',
        percentual: pctRounded + '%',
        saldo: saldo.toFixed(2) + 'h',
        data: fmtDate(new Date()),
      }
      var subject = renderTpl(
        (tpl && tpl.getString('subject_template')) ||
          (tpl && tpl.getString('default_subject_template')) ||
          'Alerta preventivo de estouro de horas — Contrato {{contrato}} — {{nivel}}',
        vars,
      )
      var bodyHtml = renderTpl(
        (tpl && tpl.getString('body_template')) ||
          (tpl && tpl.getString('default_body_template')) ||
          '<p>Consumo de horas em {{percentual}} — Contrato {{contrato}} ({{empresa}}), nível {{nivel}}. Saldo: {{saldo}}.</p>',
        vars,
      )
      var bodyText =
        'Alerta preventivo de estouro de horas\n\n' +
        'Contrato: ' +
        contractNumber +
        '\n' +
        'Empresa: ' +
        companyName +
        '\n' +
        'Nível: ' +
        level.label +
        '\n' +
        'Consumo: ' +
        pctRounded +
        '%\n' +
        'Contratadas: ' +
        contractedHours.toFixed(2) +
        'h\n' +
        'Consumidas: ' +
        consumedHours.toFixed(2) +
        'h\n' +
        'Saldo restante: ' +
        saldo.toFixed(2) +
        'h\n' +
        'Data: ' +
        vars.data +
        '\n\n' +
        '-- Lógos AITSM'

      var notifTitle = '⚠️ Estouro de horas: consumo em ' + pctRounded + '% — ' + level.label
      var notifMessage =
        'Contrato ' +
        contractNumber +
        ' | ' +
        companyName +
        ' | ' +
        level.label +
        ' | Consumo: ' +
        pctRounded +
        '% | Saldo: ' +
        saldo.toFixed(2) +
        'h'

      // Um disparo por usuário, cada um com sua própria entrada no ledger
      for (var ri = 0; ri < recipients.length; ri++) {
        var user = recipients[ri]
        var userEmail = user.getString('email')
        var refId = contractId + '_' + level.key + '_' + targetThreshold + '_' + user.id
        if (alreadySent(refId)) continue

        // Notificação in-app (Alert Center)
        try {
          var notif = new Record(notifCol)
          notif.set('user', user.id)
          notif.set('title', notifTitle)
          notif.set('message', notifMessage)
          notif.set('type', 'Alerta')
          notif.set('read', false)
          $app.save(notif)
          notifCount++
        } catch (errNotif) {
          $app
            .logger()
            .warn(
              'hours_exhaustion_preventive: falha ao salvar notificação p/ ' + userEmail,
              'error',
              String(errNotif),
            )
        }

        // E-mail apenas se o alerta estiver ligado na Central de Alertas
        if (emailOn && userEmail) {
          try {
            var mailMsg = new MailerMessage()
            mailMsg.from = { address: 'noreply@logositsm.com.br', name: 'Lógos AITSM' }
            mailMsg.to = [{ address: userEmail }]
            mailMsg.subject = subject
            mailMsg.html = bodyHtml
            mailMsg.text = bodyText
            if (globalThis.sendSystemMailMessage) {
              globalThis.sendSystemMailMessage(mailMsg)
            } else {
              var mailClient = $app.newMailClient()
              mailClient.send(mailMsg)
            }
            emailCount++
          } catch (errMail) {
            $app
              .logger()
              .warn(
                'hours_exhaustion_preventive: falha ao enviar e-mail p/ ' + userEmail,
                'error',
                String(errMail),
              )
          }
        }

        writeLedger(refId, userEmail || 'sem-email', subject)
      }
    }
  }

  if (notifCount > 0 || emailCount > 0) {
    $app
      .logger()
      .info(
        'hours_exhaustion_preventive: ' +
          notifCount +
          ' notificação(ões) e ' +
          emailCount +
          ' e-mail(s) de estouro de horas disparados',
      )
  }
})
