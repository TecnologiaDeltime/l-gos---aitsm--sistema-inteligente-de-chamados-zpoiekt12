// Cron: ALERTA "BACKOFFICE EXCEDEU AS HORAS DO NÍVEL 1" (0.0.810).
//
// Complementar ao preventivo hours_exhaustive_preventive (80/95) e ao
// level_consumption_alerts (80/90/100 por nível): aqui o foco é a SUBÁREA
// Backoffice. Duas condições por contrato ativo com acordo de horas:
//   A) horas_backoffice > hours_level1 (alocação da subárea maior que a franquia)
//   B) consumo acumulado da fila Backoffice > franquia do Nível 1 — a subárea
//      drenando toda a franquia do nível (regra Backoffice→hours_level1 de
//      0.0.729/0.0.730/0.0.735)
//
// Roda a cada 10 minutos; quando ligado em system_settings
// (backoffice_exhaustion_alert_enabled = "true", padrão: LIGADO, migração 0811)
// envia, para cada contrato em estouro, e-mail (template backoffice_exhaustion_level1
// da Central de Alertas, migração 0810) aos mesmos destinatários do alerta
// preventivo de horas (perfis admin/gestor por role).
//
// Dedupe: ledger em email_sent_logs (alert_key "backoffice_exhaustion_level1",
// reference_id = contrato + consumido hh:mm:ss). Um e-mail por contrato por
// estouro; se normalizar e estourar de novo (novo valor de consumo), alerta de novo.
//
// Padrões JSVM: escopo próprio, tudo inline, cronAdd('nome','agenda',fn);
// consumo calculado como em level_consumption_alerts.js (0.0.730) e
// hours_exhaustion_preventive.js (0.0.735).
cronAdd('backoffice_exhaustion_alert', '*/10 * * * *', function () {
  var LEDGER_KEY = 'backoffice_exhaustion_level1'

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
  // Horas fracionadas -> hh:mm:ss (padrão de exibição de horas do sistema)
  function fmtHMS(hours) {
    var totalSec = Math.max(0, Math.round((Number(hours) || 0) * 3600))
    var h = Math.floor(totalSec / 3600)
    var m = Math.floor((totalSec % 3600) / 60)
    var s = totalSec % 60
    return p2(h) + ':' + p2(m) + ':' + p2(s)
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

  // ---- Ligar/desligar (system_settings, migração 0811; padrão LIGADO) ----
  var enabled = true
  try {
    var settings = $app.findFirstRecordByFilter('system_settings', 'key = "global"')
    if (settings) {
      var rawEnabled = String(settings.getString('backoffice_exhaustion_alert_enabled') || '')
        .trim()
        .toLowerCase()
      if (rawEnabled !== '') enabled = rawEnabled === 'true' || rawEnabled === '1'
    }
  } catch (errSettings) {
    $app
      .logger()
      .warn(
        'backoffice_exhaustion_alert: falha ao ler system_settings, seguindo com padrão LIGADO',
        'error',
        String(errSettings),
      )
  }
  if (!enabled) return

  // ---- Template da Central de Alertas (0810): liga/desliga o e-mail lá ----
  var tpl = null
  try {
    tpl = $app.findFirstRecordByFilter('email_alert_settings', 'alert_key = "' + LEDGER_KEY + '"')
  } catch (_) {
    tpl = null
  }
  var emailOn = !!(tpl && tpl.getBool('enabled'))
  if (!emailOn) return

  // ---- Destinatários: mesmos do preventivo (perfis admin/gestor por role) ----
  var recipients = []
  try {
    recipients = $app.findRecordsByFilter('users', 'role = "admin" || role = "gestor"', '', 0, 0)
  } catch (errUsers) {
    $app
      .logger()
      .error(
        'backoffice_exhaustion_alert: falha ao buscar destinatários',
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
        'backoffice_exhaustion_alert: falha ao buscar contratos',
        'error',
        String(errContracts),
      )
    return
  }
  if (contracts.length === 0) return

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
      var log = new Record($app.findCollectionByNameOrId('email_sent_logs'))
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
          'backoffice_exhaustion_alert: falha ao gravar ledger ' + refId,
          'error',
          String(errLog),
        )
    }
  }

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

    // Franquias do contrato (horas fracionadas)
    var level1Hours = contract.getFloat('hours_level1') || 0
    var backofficeHours = contract.getFloat('hours_backoffice') || 0

    // Consumo acumulado da fila Backoffice (mesma semântica do 0.0.730/0.0.735:
    // durações das interações dos chamados do contrato cuja fila é "Backoffice")
    var backofficeConsumedHours = 0
    try {
      var tickets = $app.findRecordsByFilter('tickets', 'contract = "' + contractId + '"', '', 0, 0)
      for (var ti = 0; ti < tickets.length; ti++) {
        if (queueLevel(tickets[ti].getString('queue')) !== 'Backoffice') continue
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
          backofficeConsumedHours += (interactions[ii].getFloat('duration_minutes') || 0) / 60
        }
      }
    } catch (errCalc) {
      $app
        .logger()
        .error(
          'backoffice_exhaustion_alert: falha ao calcular consumo Backoffice do contrato ' +
            contractNumber,
          'error',
          String(errCalc),
        )
      continue
    }

    // ---- Condições de estouro (A: alocação; B: consumo) ----
    var reason = ''
    if (level1Hours > 0 && backofficeHours > level1Hours) {
      reason =
        'A alocação de horas do Backoffice (' +
        fmtHMS(backofficeHours) +
        ') é maior que a franquia do Nível 1 (' +
        fmtHMS(level1Hours) +
        ').'
    }
    if (level1Hours > 0 && backofficeConsumedHours > level1Hours) {
      reason =
        'O consumo acumulado da fila Backoffice (' +
        fmtHMS(backofficeConsumedHours) +
        ') ultrapassou a franquia do Nível 1 (' +
        fmtHMS(level1Hours) +
        ').'
    }
    if (reason === '') continue

    var excesso = backofficeConsumedHours > level1Hours ? backofficeConsumedHours - level1Hours : 0

    var vars = {
      contrato: contractNumber,
      empresa: companyName,
      backoffice_consumido: fmtHMS(backofficeConsumedHours),
      nivel1_limite: fmtHMS(level1Hours),
      excesso: fmtHMS(excesso),
      data: fmtDate(new Date()),
    }
    var subject = renderTpl(
      (tpl && tpl.getString('subject_template')) ||
        (tpl && tpl.getString('default_subject_template')) ||
        'Lógos AITSM — Backoffice excedeu as horas do Nível 1 — {{empresa}} / Contrato {{contrato}}',
      vars,
    )
    var bodyHtml = renderTpl(
      (tpl && tpl.getString('body_template')) ||
        (tpl && tpl.getString('default_body_template')) ||
        '<p>O consumo de horas da fila Backoffice excedeu as horas do Nível 1 — Contrato {{contrato}} ({{empresa}}). Consumido pelo Backoffice: {{backoffice_consumido}} | Franquia do Nível 1: {{nivel1_limite}}.</p>',
      vars,
    )
    var bodyText =
      'ALERTA: Backoffice excedeu as horas do Nível 1\n\n' +
      'Contrato: ' +
      contractNumber +
      '\n' +
      'Empresa: ' +
      companyName +
      '\n' +
      'Consumido pela fila Backoffice: ' +
      fmtHMS(backofficeConsumedHours) +
      '\n' +
      'Franquia do Nível 1: ' +
      fmtHMS(level1Hours) +
      '\n' +
      'Excesso: ' +
      fmtHMS(excesso) +
      '\n' +
      'Motivo: ' +
      reason +
      '\n' +
      'Data: ' +
      vars.data +
      '\n\n' +
      'O Backoffice é subárea do Nível 1: o consumo da fila debita da franquia de horas do Nível 1.\n\n' +
      '-- Lógos AITSM'

    // Um disparo por usuário, cada um com sua própria entrada no ledger
    for (var ri = 0; ri < recipients.length; ri++) {
      var user = recipients[ri]
      var userEmail = user.getString('email')
      // Dedupe: contrato + consumido hh:mm:ss + usuário — normalizou e estourou
      // de novo (novo valor de consumo) => nova referência => alerta de novo
      var refId = contractId + '_' + fmtHMS(backofficeConsumedHours) + '_' + user.id
      if (alreadySent(refId)) continue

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
            'backoffice_exhaustion_alert: falha ao enviar e-mail p/ ' + userEmail,
            'error',
            String(errMail),
          )
      }

      writeLedger(refId, userEmail || 'sem-email', subject)
    }

    $app
      .logger()
      .info(
        'backoffice_exhaustion_alert: contrato ' +
          contractNumber +
          ' em estouro Backoffice x Nível 1 (' +
          fmtHMS(backofficeConsumedHours) +
          ' x ' +
          fmtHMS(level1Hours) +
          ')',
      )
  }

  if (emailCount > 0) {
    $app
      .logger()
      .info(
        'backoffice_exhaustion_alert: ' +
          emailCount +
          ' e-mail(s) de estouro Backoffice disparados',
      )
  }
})
