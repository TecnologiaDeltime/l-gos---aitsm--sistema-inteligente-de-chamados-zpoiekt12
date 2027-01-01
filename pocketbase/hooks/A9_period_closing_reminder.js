// ============================================================================
// A9_period_closing_reminder.js — Lembrete preventivo do Fechamento de Período
// (LÓGOS AITSM, v0.0.803)
//
// Desde a v0.0.803 o INÍCIO do fechamento é automático no primeiro dia do mês
// (cron period_closing_auto, hook A9_period_closing_auto.js), mas os ACEITES
// continuam manuais. Este cron segue valendo como REDDE DE SEGURANÇA: roda
// diariamente e, no PENÚLTIMO dia do mês (2 dias antes do fim — ex. 30/01,
// 28/02 em ano comum, 30/12), envia UM e-mail institucional lembrando os
// responsáveis de acompanhar o fechamento e dar os aceites, caso a automação
// não tenha conseguido rodar (ex. backend fora do ar nos dias 1 a 3).
//
// Destinatários (mesma mecânica do A9_period_closing.js, sem exclusão de
// autor — aviso coletivo): usuários ativos com role "admin" ou "gestor" OU
// com perfil (users.profile_id -> profiles.name) um de:
//   Qualidade, Gestor, Administrador, Supervisão Técnica.
//
// Supressão inteligente: se já existir um registro em period_closings com
// cutoff_date dentro do mês corrente (fechamento do mês já iniciado —
// manualmente ou pelo cron automático —, em qualquer status), o lembrete é
// omitido. Fechamentos ANTERIORES em aberto NÃO suprimem o lembrete — pelo
// contrário, são listados no e-mail como pendências (ex. novembro/2026
// aberto sem aceites).
//
// Anti-duplicidade: ledger em email_sent_logs (alert_key
// "period_closing_reminder", reference_id "reminder_AAAA-MM",
// recipient = e-mail) — o e-mail sai no máximo uma vez por mês, mesmo que o
// cron rode várias vezes no dia ou o backend reinicie. Como catch-up (caso o
// backend esteja fora do ar no penúltimo dia), o último dia do mês também é
// aceito para o envio único.
//
// IMPORTANTE (runtime Goja/PocketBase): o callback do cron roda em POOL DE VM
// PRÓPRIA — nada de helpers globais de outros hooks; TODA a lógica vive
// INLINE aqui. cronAdd exige ('nome', 'agenda', fn) — a forma
// (coleção).add(fn) derruba o deploy. Link do sistema FIXO
// (https://logos-itsm.deltime.com.br) — nunca derivar de Origin/Referer.
// ============================================================================

cronAdd('period_closing_reminder', '0 9 * * *', function () {
  var LEDGER_KEY = 'period_closing_reminder'
  var BASE_URL = 'https://logos-itsm.deltime.com.br' // FIXO — regra permanente do projeto
  var MONTH_NAMES = [
    'janeiro',
    'fevereiro',
    'março',
    'abril',
    'maio',
    'junho',
    'julho',
    'agosto',
    'setembro',
    'outubro',
    'novembro',
    'dezembro',
  ]

  function p2(n) {
    return (n < 10 ? '0' : '') + n
  }
  function esc(v) {
    return String(v == null ? '' : v)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
  }

  // ---- Hoje em America/Sao_Paulo (padrão do A9_period_closing) ----
  var nowParts
  try {
    var s = new Date().toLocaleString('en-US', { timeZone: 'America/Sao_Paulo' })
    var mp = s.match(/(\d+)\/(\d+)\/(\d+)/)
    if (!mp) throw new Error('formato inesperado')
    var mm = mp[1]
    var dd = mp[2]
    var yy = mp[3]
    if (mm.length < 2) mm = '0' + mm
    if (dd.length < 2) dd = '0' + dd
    nowParts = { y: parseInt(yy, 10), m: parseInt(mm, 10), d: parseInt(dd, 10) }
  } catch (errTz) {
    var iso = new Date().toISOString()
    nowParts = {
      y: parseInt(iso.substring(0, 4), 10),
      m: parseInt(iso.substring(5, 7), 10),
      d: parseInt(iso.substring(8, 10), 10),
    }
  }
  var year = nowParts.y
  var month = nowParts.m // 1-12
  var day = nowParts.d

  // ---- Penúltimo dia do mês (com catch-up no último dia) ----
  // Date.UTC(y, m, 0) com mês 1-based = último dia do mês m.
  var lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate()
  var penultimateDay = lastDay - 1
  if (day !== penultimateDay && day !== lastDay) return

  var monthLabel = MONTH_NAMES[month - 1] + ' de ' + year
  var periodYm = year + '-' + p2(month)

  console.log(
    '[PERIOD_CLOSING_REMINDER] execução ' +
      periodYm +
      '-' +
      p2(day) +
      ' (penúltimo dia: ' +
      p2(penultimateDay) +
      ')',
  )

  // ---- Supressão: fechamento do mês corrente já iniciado? ----
  var monthStart = periodYm + '-01'
  var nextMonthStart = month === 12 ? year + 1 + '-01-01' : year + '-' + p2(month + 1) + '-01'
  // Cobre as duas convenções de corte usadas na prática: cutoff_date dentro do
  // mês corrente (ex. 31/12) OU period_ym = mês corrente (ex. registro de
  // novembro com cutoff 2026-11-01 e period_ym 2026-11).
  try {
    var startedThisMonth = $app.findRecordsByFilter(
      'period_closings',
      'cutoff_date >= "' + monthStart + '" && cutoff_date < "' + nextMonthStart + '"',
      '',
      1,
      0,
    )
    if (startedThisMonth.length === 0) {
      startedThisMonth = $app.findRecordsByFilter(
        'period_closings',
        'period_ym = "' + periodYm + '"',
        '',
        1,
        0,
      )
    }
    if (startedThisMonth.length > 0) {
      console.log(
        '[PERIOD_CLOSING_REMINDER] fechamento do mês ' +
          periodYm +
          ' já iniciado (corte ' +
          startedThisMonth[0].getString('cutoff_date') +
          ', status ' +
          startedThisMonth[0].getString('status') +
          ') — lembrete omitido',
      )
      return
    }
  } catch (errSuppress) {
    // Em caso de falha na verificação, NÃO suprimir: o lembrete é preventivo
    // e o dedupe por e-mail continua valendo (nunca duplica).
    console.warn(
      '[PERIOD_CLOSING_REMINDER] falha ao verificar supressão — enviando mesmo assim: ' +
        String(errSuppress && errSuppress.message),
    )
  }

  // ---- Pendências anteriores em aberto (não suprimem; entram no e-mail) ----
  var openPrev = []
  try {
    openPrev = $app.findRecordsByFilter(
      'period_closings',
      'status = "Aberto" && cutoff_date < "' + monthStart + '"',
      'cutoff_date',
      0,
      0,
    )
  } catch (errOpen) {
    console.warn(
      '[PERIOD_CLOSING_REMINDER] falha ao listar fechamentos em aberto: ' +
        String(errOpen && errOpen.message),
    )
  }

  // ---- Destinatários: admin/gestor + perfis Qualidade, Gestor,
  // Administrador e Supervisão Técnica (mesma mecânica do A9) ----
  var recipients = []
  var seenEmails = {}
  function addRecipient(u) {
    if (!u) return
    try {
      if (!u.getBool('active')) return
    } catch (_) {
      return
    }
    var em = String(u.getString('email') || '')
      .trim()
      .toLowerCase()
    if (!em || em.indexOf('@') < 1) return
    if (seenEmails[em]) return
    seenEmails[em] = true
    recipients.push({ email: em, name: String(u.getString('name') || 'Usuário') })
  }

  try {
    var coreUsers = $app.findRecordsByFilter(
      'users',
      'active = true && (role = "admin" || role = "gestor")',
      '',
      0,
      0,
    )
    for (var cu = 0; cu < coreUsers.length; cu++) addRecipient(coreUsers[cu])
  } catch (errCore) {
    console.error(
      '[PERIOD_CLOSING_REMINDER] falha ao resolver admin/gestor: ' +
        String(errCore && errCore.message),
    )
  }

  try {
    var profRows = $app.findRecordsByFilter(
      'profiles',
      'name = "Qualidade" || name = "Gestor" || name = "Administrador" || name = "Supervisão Técnica"',
      '',
      0,
      0,
    )
    var profFilter = ''
    for (var pr = 0; pr < profRows.length; pr++) {
      var pid = String(profRows[pr].id).replace(/"/g, '\\"')
      profFilter = profFilter + (profFilter ? ' || ' : '') + 'profile_id = "' + pid + '"'
    }
    if (profFilter) {
      var profUsers = $app.findRecordsByFilter(
        'users',
        'active = true && (' + profFilter + ')',
        '',
        0,
        0,
      )
      for (var pu = 0; pu < profUsers.length; pu++) addRecipient(profUsers[pu])
    }
  } catch (errProf) {
    console.error(
      '[PERIOD_CLOSING_REMINDER] falha ao resolver perfis: ' + String(errProf && errProf.message),
    )
  }

  if (recipients.length === 0) {
    console.warn('[PERIOD_CLOSING_REMINDER] nenhum destinatário elegível — nada enviado')
    return
  }

  // ---- Bloco HTML das pendências anteriores ----
  var pendingHtml = ''
  var pendingText = ''
  if (openPrev.length > 0) {
    var itemsHtml = ''
    var itemsText = ''
    var max = openPrev.length > 5 ? 5 : openPrev.length
    for (var op = 0; op < max; op++) {
      var cut = String(openPrev[op].getString('cutoff_date') || '').substring(0, 10)
      itemsHtml =
        itemsHtml +
        '<li style="margin:0 0 4px 0;">Corte <strong>' +
        esc(cut) +
        '</strong> — aguardando aceite da qualidade</li>'
      itemsText = itemsText + '  - Corte ' + cut + ' — aguardando aceite da qualidade\n'
    }
    if (openPrev.length > max) {
      itemsHtml =
        itemsHtml + '<li style="margin:0 0 4px 0;">… e mais ' + (openPrev.length - max) + '</li>'
    }
    pendingHtml =
      '<div style="margin:0 0 14px 0;padding:14px 18px;background-color:#fef2f2;border-left:3px solid #dc2626;border-radius:6px;">' +
      '<p style="margin:0 0 6px 0;font-size:14px;"><strong>Atenção: há fechamentos anteriores em aberto</strong> (aguardando aceite), além do mês corrente:</p>' +
      '<ul style="margin:0;padding-left:20px;font-size:13px;color:#7f1d1d;">' +
      itemsHtml +
      '</ul></div>'
    pendingText =
      'ATENÇÃO: há fechamentos anteriores em aberto (aguardando aceite):\n' + itemsText + '\n'
  }

  // ---- Remetente (padrão do A9: settings.meta) ----
  var senderAddress = 'noreply@mail.goskip.dev'
  var senderName = 'Lógos AITSM'
  try {
    var stCfg = $app.settings
    if (typeof stCfg === 'function') stCfg = stCfg()
    if (stCfg && stCfg.meta && stCfg.meta.senderAddress) senderAddress = stCfg.meta.senderAddress
    if (stCfg && stCfg.meta && stCfg.meta.senderName) senderName = stCfg.meta.senderName
  } catch (_) {}

  var mgmtUrl = BASE_URL + '/reports/fechamento-periodo'
  var subject = 'Lógos AITSM — Lembrete: Fechamento de Período de ' + monthLabel + ' ainda pendente'
  var htmlContent =
    '<!DOCTYPE html><html><head><meta charset="UTF-8"></head>' +
    '<body style="margin:0;padding:24px;font-family:Arial,sans-serif;background-color:#f1f5f9;color:#0f172a;">' +
    '<table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" style="max-width:600px;margin:0 auto;background:#ffffff;border-radius:10px;overflow:hidden;">' +
    '<tr><td style="padding:28px 36px;background-color:#17181C;border-bottom:4px solid #D97706;"><span style="font-size:22px;font-weight:900;color:#FCD34D;letter-spacing:0.5px;text-transform:uppercase;">Lógos AITSM</span>' +
    '<p style="margin:6px 0 0 0;font-size:13px;color:#e2e8f0;">Fechamento de Período — lembrete preventivo</p></td></tr>' +
    '<tr><td style="padding:36px;line-height:1.7;font-size:15px;color:#1e293b;">' +
    '<p style="margin:0 0 14px 0;">Olá,</p>' +
    '<p style="margin:0 0 14px 0;">Este é um <strong>aviso preventivo</strong>: o mês de <strong>' +
    esc(monthLabel) +
    '</strong> está acabando e o <strong>Fechamento de Período</strong> correspondente <strong>ainda não foi iniciado</strong>.</p>' +
    pendingHtml +
    '<div style="margin:0 0 14px 0;padding:14px 18px;background-color:#fffbeb;border-left:3px solid #D97706;border-radius:6px;">' +
    '<p style="margin:0 0 6px 0;font-size:14px;"><strong>Inicie o fechamento até 2 dias antes do fim do mês</strong> (até o dia ' +
    esc(p2(penultimateDay)) +
    '/' +
    esc(p2(month)) +
    '), para não esquecerem de realizar o fechamento e para que os lançamentos e aceites não se acumulem no fim do período.</p>' +
    '<p style="margin:0;font-size:13px;color:#92400e;">Responsáveis pelo disparo: perfis Qualidade, Gestor, Administrador e Supervisão Técnica — em <strong>Relatórios &gt; Fechamento de Período</strong>.</p></div>' +
    '<p style="margin:0;">Ao disparar o fechamento, os responsáveis recebem a confirmação e os operadores são convocados a dar o aceite da qualidade.</p>' +
    '</td></tr>' +
    '<tr><td style="padding:0 36px 32px 36px;"><a href="' +
    mgmtUrl +
    '" target="_blank" style="font-size:15px;font-family:Arial,sans-serif;color:#ffffff;text-decoration:none;padding:12px 26px;border-radius:6px;display:inline-block;font-weight:600;background-color:#D97706;">Abrir Fechamento de Período</a></td></tr>' +
    '<tr><td style="padding:22px 36px;background-color:#f1f5f9;font-size:12px;color:#64748b;text-align:center;">Lógos AITSM • Central de Serviços Inteligente</td></tr>' +
    '</table></body></html>'
  var textContent =
    'Lembrete preventivo — Fechamento de Período\n\n' +
    'O mês de ' +
    monthLabel +
    ' está acabando e o Fechamento de Período ainda não foi iniciado.\n\n' +
    pendingText +
    'IMPORTANTE: inicie o fechamento até 2 dias antes do fim do mês (até o dia ' +
    p2(penultimateDay) +
    '/' +
    p2(month) +
    ') para não esquecerem de realizar o fechamento.\n' +
    'Responsáveis: perfis Qualidade, Gestor, Administrador e Supervisão Técnica.\n' +
    'Acesso: ' +
    mgmtUrl +
    '\n\n' +
    '— Lógos AITSM (e-mail automático, não responda)'

  // ---- Envio com dedupe por (mês, destinatário) em email_sent_logs ----
  var ledgerCol = $app.findCollectionByNameOrId('email_sent_logs')
  var refId = 'reminder_' + periodYm
  var sentCount = 0

  function alreadySent(recipient) {
    try {
      var dup = $app.findFirstRecordByFilter(
        'email_sent_logs',
        'alert_key = "' +
          LEDGER_KEY +
          '" && reference_id = "' +
          refId +
          '" && recipient = "' +
          String(recipient).replace(/"/g, '\\"') +
          '"',
      )
      return !!dup
    } catch (_) {
      return false
    }
  }

  function logSent(recipient) {
    try {
      var log = new Record(ledgerCol)
      log.set('alert_key', LEDGER_KEY)
      log.set('reference_id', refId)
      log.set('recipient', String(recipient).trim().toLowerCase())
      log.set('sent_at', new Date().toISOString().replace('T', ' '))
      log.set('subject', subject)
      log.set('meta', JSON.stringify({ transport: 'skip_cloud', period: periodYm }))
      $app.save(log)
    } catch (errLog) {
      console.warn(
        '[PERIOD_CLOSING_REMINDER] falha ao salvar email_sent_logs: ' +
          String(errLog && errLog.message),
      )
    }
  }

  for (var mi = 0; mi < recipients.length; mi++) {
    var dest = recipients[mi]
    if (alreadySent(dest.email)) {
      console.log('[PERIOD_CLOSING_REMINDER] já enviado antes — pulado: ' + dest.email)
      continue
    }
    // Grava o ledger ANTES do envio: se o envio falhar, o erro é logado e o
    // lembrete do mês não vira spam em reexecuções do cron.
    logSent(dest.email)
    try {
      var msg = new MailerMessage({
        from: { address: senderAddress, name: senderName },
        to: [{ address: dest.email }],
        subject: subject,
        html: htmlContent,
        text: textContent,
      })
      $app.newMailClient().send(msg)
      sentCount++
      console.log(
        '[PERIOD_CLOSING_REMINDER] lembrete enviado | período=' +
          periodYm +
          ' | destinatário=' +
          dest.email,
      )
    } catch (errSend) {
      console.error(
        '[PERIOD_CLOSING_REMINDER] FALHA no envio | destinatário=' +
          dest.email +
          ' | motivo: ' +
          String(errSend && errSend.message),
      )
    }
  }

  console.log(
    '[PERIOD_CLOSING_REMINDER] fim | período=' +
      periodYm +
      ' | elegíveis=' +
      recipients.length +
      ' | enviados=' +
      sentCount +
      ' | pendências anteriores em aberto=' +
      openPrev.length,
  )
})
