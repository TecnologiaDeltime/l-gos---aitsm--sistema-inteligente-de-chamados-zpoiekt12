// ============================================================================
// A9_period_closing_auto.js — Fechamento de Período AUTOMÁTICO (LÓGOS AITSM)
// (v0.0.806; alerta não-executado também por WhatsApp a partir da v0.0.807)

// HORÁRIO E JANELA DE DIAS CONFIGURÁVEIS (v0.0.805): a agenda do cron é fixa
// no deploy, então o job roda A CADA 5 MINUTOS e, dentro do callback, compara
// a hora/minuto atuais em UTC com o campo period_closing_auto_time do
// registro global de system_settings (padrão "06:30", texto "HH:MM") e o dia
// do mês atual com a janela period_closing_auto_day_start/end (padrão 1–3,
// migrados como inteiros 1–28). O disparo acontece quando o relógio UTC BATE
// (ou passou dentro do mesmo ciclo do dia) o horário configurado, dentro da
// janela de dias configurada.
// Guard de dia: a variável local guarda o último dia executado — como o pool
// de VM do cron pode recriar o escopo, a idempotência REAL continua sendo a
// existência do fechamento por cutoff_date + dedupe em email_sent_logs.
//
// Detalhe da janela de tempo: o cron dispara a cada 5 minutos, o callback
// lê o horário configurado e compara com o relógio UTC. Para NÃO disparar
// duas vezes no mesmo dia (e não disparar fora de hora quando o horário
// configurado muda no meio do dia), a guard local lastFiredDay impede uma
// segunda execução no mesmo dia UTC. O relógio é UTC por opção do sistema
// (a UI de configuração avisa: horário em UTC, Brasil é UTC-3).
//
// O Fechamento de Período era manual: um responsável precisava dispará-lo em
// /reports/fechamento-periodo (caso concreto: corte 2026-12 nunca iniciado e
// os e-mails do lembrete não cobriram a omissão). Este cron torna o INÍCIO do
// fechamento automático:
//
//   • No PRIMEIRO dia de cada mês (com catch-up até o dia 3, caso o backend
//     esteja fora do ar na virada), inicia o fechamento do mês ANTERIOR
//     (cutoff = último dia do mês anterior), criando o registro em
//     period_closings como se fosse iniciado pelo próprio sistema
//     (started_by_name "Sistema — automático").
//   • Dispara os MESMOS e-mails do início manual (hook A9_period_closing.js):
//     aviso de fechamento disparado aos responsáveis, mesmos remetente
//     ($app.settings.meta), rodapé institucional e link FIXO
//     https://logos-itsm.deltime.com.br (nunca derivar de Origin/Referer).
//   • As APROVAÇÕES (aceites) dos operadores continuam 100% MANUAIS — a
//     automação é apenas do disparo do fechamento.
//
// Idempotência (critério 3 do pedido): se já existir registro em
// period_closings para a data de corte do mês anterior — iniciado manualmente
// ou por execução anterior do cron — o job NÃO cria duplicado, NÃO reenvia
// e-mails e sai silenciosamente com log de omissão. A dedupe por destinatário
// em email_sent_logs (alert_key "period_closing_started", reference_id =
// id do closing) é a segunda camada: nunca sai e-mail repetido.
//
// Convivência com o lembrete (A9_period_closing_reminder.js): o job do
// penúltimo dia continua valendo e já se auto-suprime quando o fechamento do
// mês corrente foi iniciado — como o fechamento do mês anterior costuma ser
// criado na virada, o lembrete passa a cobrir apenas o cenário de fallback
// (backend fora do ar nos 4 dias da janela da automação).
//
// ALERTA DE FECHAMENTO NÃO EXECUTADO (v0.0.806; WhatsApp a partir da
// v0.0.807): se a janela de dias
// configurada TERMINOU (dia atual > period_closing_auto_day_end) e NÃO existe
// registro em period_closings com cutoff_date = último dia do mês anterior,
// envia UM e-mail URGENTE por destinatário avisando que o fechamento do
// período não foi executado e que precisa ser disparado manualmente em
// /reports/fechamento-periodo. Destinatários: mesma mecânica do lembrete —
// admin/gestor por role + perfis Qualidade, Gestor, Administrador e
// Supervisão Técnica. Anti-duplicidade: ledger em email_sent_logs (alert_key
// "period_closing_not_executed", reference_id = cutoff_date "AAAA-MM-DD",
// recipient = e-mail) — no máximo um e-mail por mês por destinatário. Se o
// fechamento já existe (manual ou automático, qualquer status), NADA é
// enviado. Se a verificação de existência falha, o alerta é omitido (nunca
// alarme falso). Destinatários vazios (nenhum usuário com os perfis) não são
// erro: apenas log de omissão. Além do e-mail, o MESMO alerta é ENFILEIRADO
// por WhatsApp (coleção whatsapp_queue, status "pendente", mecânica do hook
// A0_whatsapp_notify) para os MESMOS destinatários que tiverem telefone
// cadastrado em users.phone: canal global habilitado + evento habilitado
// (event_key "period_closing_not_executed", seeded pela migração
// 1733000004) + template salvo (fallback para o padrão do catálogo) +
// dedupe PRÓPRIO em email_sent_logs (alert_key
// "period_closing_not_executed_whatsapp", reference_id = cutoff_date) — um
// WhatsApp por destinatário por mês, separado do dedupe do e-mail.
//
// IMPORTANTE (runtime Goja/PocketBase): o callback do cron roda em POOL DE VM
// PRÓPRIA — nada de helpers globais de outros hooks; TODA a lógica vive
// INLINE aqui. cronAdd exige ('nome', 'agenda', fn) — a forma
// (coleção).add(fn) derruba o deploy. JSON.parse(String(raw)) para campos
// JSON. app.findFirstRecordByFilter(coleção, filtro) com só 2 args (a
// assinatura com extras falha em silêncio).
// ============================================================================

cronAdd('period_closing_auto', '*/5 * * * *', function () {
  var BASE_URL = 'https://logos-itsm.deltime.com.br' // FIXO — regra permanente do projeto
  var SENDER_FALLBACK = 'noreply@mail.goskip.dev'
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

  // ---- Horário do disparo configurável (UTC) ----
  // Lê period_closing_auto_time ("HH:MM") do registro global de
  // system_settings; inválido ou ausente → padrão "06:30".
  var nowUtc = new Date()
  var utcHour = nowUtc.getUTCHours()
  var utcMin = nowUtc.getUTCMinutes()
  var cfgHour = 6
  var cfgMin = 30
  var configuredTime = '06:30'
  var cfgDayStart = 1
  var cfgDayEnd = 3
  var configuredDays = '1 a 3'
  try {
    var settingsRec = $app.findFirstRecordByFilter('system_settings', 'key = "global"')
    if (settingsRec) {
      var rawTime = String(settingsRec.getString('period_closing_auto_time') || '').trim()
      var mTime = rawTime.match(/^(\d{1,2}):(\d{2})$/)
      if (mTime) {
        var ch = parseInt(mTime[1], 10)
        var cm = parseInt(mTime[2], 10)
        if (ch >= 0 && ch <= 23 && cm >= 0 && cm <= 59) {
          cfgHour = ch
          cfgMin = cm
          configuredTime = p2(ch) + ':' + p2(cm)
        }
      }
      // ---- Janela de dias do mês (v0.0.805) ----
      // Lê period_closing_auto_day_start/day_end; inválidos/ausentes →
      // cai no padrão 1–3 (comportamento original preservado).
      var rawStart = parseInt(String(settingsRec.getInt('period_closing_auto_day_start') || ''), 10)
      var rawEnd = parseInt(String(settingsRec.getInt('period_closing_auto_day_end') || ''), 10)
      if (rawStart >= 1 && rawStart <= 28 && rawEnd >= 1 && rawEnd <= 28 && rawStart <= rawEnd) {
        cfgDayStart = rawStart
        cfgDayEnd = rawEnd
        configuredDays =
          rawStart === rawEnd ? 'dia ' + rawStart : 'dias ' + rawStart + ' a ' + rawEnd
      }
    }
  } catch (errCfg) {
    console.error(
      '[PERIOD_CLOSING_AUTO] falha ao ler configuração do disparo automático: ' +
        String(errCfg && errCfg.message),
    )
  }

  var nowUtcMinutes = utcHour * 60 + utcMin
  var cfgUtcMinutes = cfgHour * 60 + cfgMin
  // Já passou (ou é exatamente) o horário configurado hoje?
  if (nowUtcMinutes < cfgUtcMinutes) return
  // Guard de dia: já executou hoje (UTC)? Evita rodar de novo a cada 5 min —
  // a idempotência forte (cutoff_date + email_sent_logs) continua atrás disto.
  var utcDayKey =
    nowUtc.getUTCFullYear() + '-' + p2(nowUtc.getUTCMonth() + 1) + '-' + p2(nowUtc.getUTCDate())
  if (
    typeof globalThis.__periodClosingAutoLastFiredDay !== 'undefined' &&
    globalThis.__periodClosingAutoLastFiredDay === utcDayKey
  ) {
    return
  }
  globalThis.__periodClosingAutoLastFiredDay = utcDayKey

  console.log(
    '[PERIOD_CLOSING_AUTO] horário configurado ' +
      configuredTime +
      ' UTC batido — executando (janela de dias: ' +
      configuredDays +
      ')',
  )

  // ==================================================================
  // ALERTA DE FECHAMENTO NÃO EXECUTADO (v0.0.806)
  // Se a janela de dias JÁ TERMINOU (dia > day_end) e o fechamento do
  // mês anterior não existe, este bloco envia o alerta urgente (uma vez
  // por mês por destinatário). Deve rodar ANTES do return da janela —
  // caso contrário seria inalcançável (dia > day_end nunca chega aqui).
  // ==================================================================
  if (day > cfgDayEnd) {
    try {
      var aPrevY = year
      var aPrevM = month - 1
      if (aPrevM < 1) {
        aPrevM = 12
        aPrevY -= 1
      }
      var aCutoff =
        aPrevY + '-' + p2(aPrevM) + '-' + p2(new Date(Date.UTC(aPrevY, aPrevM, 0)).getUTCDate())
      var aPeriodLabel = MONTH_NAMES[aPrevM - 1] + ' de ' + aPrevY

      // Fechamento do corte já existe (manual, automático ou reaberto)?
      var aExisting = null
      try {
        aExisting = $app.findFirstRecordByFilter(
          'period_closings',
          'cutoff_date = "' + aCutoff + '"',
        )
      } catch (errAExist) {
        // Falhou a verificação: NÃO enviar (evita alarme falso). A próxima
        // execução do cron tenta de novo.
        console.error(
          '[PERIOD_CLOSING_AUTO] alerta não-executado: falha ao verificar corte ' +
            aCutoff +
            ': ' +
            String(errAExist && errAExist.message),
        )
        return
      }
      if (aExisting) {
        console.log(
          '[PERIOD_CLOSING_AUTO] alerta não-executado: fechamento do corte ' +
            aCutoff +
            ' existe (status ' +
            aExisting.getString('status') +
            ') — alerta omitido',
        )
        return
      }

      // ---- Destinatários: admin/gestor por role + perfis Qualidade,
      // Gestor, Administrador e Supervisão Técnica (mesma mecânica do
      // lembrete A9_period_closing_reminder) ----
      var alertRecipients = []
      var alertSeen = {}
      function alertAddRecipient(u) {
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
        if (alertSeen[em]) return
        alertSeen[em] = true
        alertRecipients.push({
          email: em,
          name: String(u.getString('name') || 'Usuário'),
          phone: String(u.getString('phone') || '').trim(),
        })
      }
      try {
        var aCoreUsers = $app.findRecordsByFilter(
          'users',
          'active = true && (role = "admin" || role = "gestor")',
          '',
          0,
          0,
        )
        for (var acu = 0; acu < aCoreUsers.length; acu++) alertAddRecipient(aCoreUsers[acu])
      } catch (errACore) {
        console.error(
          '[PERIOD_CLOSING_AUTO] alerta não-executado: falha ao resolver admin/gestor: ' +
            String(errACore && errACore.message),
        )
      }
      try {
        var aProfRows = $app.findRecordsByFilter(
          'profiles',
          'name = "Qualidade" || name = "Gestor" || name = "Administrador" || name = "Supervisão Técnica"',
          '',
          0,
          0,
        )
        var aProfFilter = ''
        for (var apr = 0; apr < aProfRows.length; apr++) {
          var aPid = String(aProfRows[apr].id).replace(/"/g, '\\"')
          aProfFilter = aProfFilter + (aProfFilter ? ' || ' : '') + 'profile_id = "' + aPid + '"'
        }
        if (aProfFilter) {
          var aProfUsers = $app.findRecordsByFilter(
            'users',
            'active = true && (' + aProfFilter + ')',
            '',
            0,
            0,
          )
          for (var apu = 0; apu < aProfUsers.length; apu++) alertAddRecipient(aProfUsers[apu])
        }
      } catch (errAProf) {
        console.error(
          '[PERIOD_CLOSING_AUTO] alerta não-executado: falha ao resolver perfis: ' +
            String(errAProf && errAProf.message),
        )
      }

      if (alertRecipients.length === 0) {
        console.warn(
          '[PERIOD_CLOSING_AUTO] alerta não-executado: nenhum destinatário elegível — nada enviado',
        )
        return
      }

      console.warn(
        '[PERIOD_CLOSING_AUTO] ALERTA: fechamento do corte ' +
          aCutoff +
          ' (' +
          aPeriodLabel +
          ') NÃO existe e a janela (' +
          configuredDays +
          ') terminou — enviando alerta urgente',
      )

      // ---- Remetente (padrão: $app.settings().meta) ----
      var aSenderAddress = SENDER_FALLBACK
      var aSenderName = 'Lógos AITSM'
      try {
        var aStCfg = $app.settings
        if (typeof aStCfg === 'function') aStCfg = aStCfg()
        if (aStCfg && aStCfg.meta && aStCfg.meta.senderAddress)
          aSenderAddress = aStCfg.meta.senderAddress
        if (aStCfg && aStCfg.meta && aStCfg.meta.senderName) aSenderName = aStCfg.meta.senderName
      } catch (_) {}

      var aMgmtUrl = BASE_URL + '/reports/fechamento-periodo'
      var aSubject =
        'Lógos AITSM — URGENTE: Fechamento de Período de ' + aPeriodLabel + ' NÃO foi executado'
      var aHtml =
        '<!DOCTYPE html><html><head><meta charset="UTF-8"></head>' +
        '<body style="margin:0;padding:24px;font-family:Arial,sans-serif;background-color:#f1f5f9;color:#0f172a;">' +
        '<table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" style="max-width:600px;margin:0 auto;background:#ffffff;border-radius:10px;overflow:hidden;">' +
        '<tr><td style="padding:28px 36px;background-color:#17181C;border-bottom:4px solid #dc2626;"><span style="font-size:22px;font-weight:900;color:#FCD34D;letter-spacing:0.5px;text-transform:uppercase;">Lógos AITSM</span>' +
        '<p style="margin:6px 0 0 0;font-size:13px;color:#e2e8f0;">Fechamento de Período — alerta de não execução</p></td></tr>' +
        '<tr><td style="padding:36px;line-height:1.7;font-size:15px;color:#1e293b;">' +
        '<p style="margin:0 0 14px 0;">Olá,</p>' +
        '<p style="margin:0 0 14px 0;"><strong style="color:#dc2626;">AÇÃO NECESSÁRIA:</strong> o <strong>Fechamento de Período</strong> referente a <strong>' +
        esc(aPeriodLabel) +
        '</strong> (corte ' +
        esc(aCutoff) +
        ') <strong>não foi executado</strong>.</p>' +
        '<div style="margin:0 0 14px 0;padding:14px 18px;background-color:#fef2f2;border-left:3px solid #dc2626;border-radius:6px;">' +
        '<p style="margin:0 0 6px 0;font-size:14px;">A janela automática de disparo (' +
        esc(configuredDays) +
        ' do mês) já terminou e nenhum fechamento foi iniciado — nem automaticamente pelo sistema, nem manualmente pelos responsáveis.</p>' +
        '<p style="margin:0;font-size:13px;color:#7f1d1d;">Enquanto o fechamento não for iniciado, os lançamentos retroativos de horas continuam desbloqueados e o corte do período fica sem garantia de integridade.</p></div>' +
        '<p style="margin:0 0 14px 0;">Dispare o fechamento <strong>manualmente</strong> em <strong>Relatórios &gt; Fechamento de Período</strong>:</p>' +
        '</td></tr>' +
        '<tr><td style="padding:0 36px 32px 36px;"><a href="' +
        aMgmtUrl +
        '" target="_blank" style="font-size:15px;font-family:Arial,sans-serif;color:#ffffff;text-decoration:none;padding:12px 26px;border-radius:6px;display:inline-block;font-weight:600;background-color:#dc2626;">Disparar Fechamento de Período</a></td></tr>' +
        '<tr><td style="padding:22px 36px;background-color:#f1f5f9;font-size:12px;color:#64748b;text-align:center;">Lógos AITSM • Central de Serviços Inteligente</td></tr>' +
        '</table></body></html>'
      var aText =
        'URGENTE — Fechamento de Período NÃO executado\n\n' +
        'O Fechamento de Período referente a ' +
        aPeriodLabel +
        ' (corte ' +
        aCutoff +
        ') não foi executado.\n' +
        'A janela automática de disparo (' +
        configuredDays +
        ' do mês) já terminou sem que o fechamento fosse iniciado.\n' +
        'Dispare o fechamento manualmente em Relatórios > Fechamento de Período:\n' +
        aMgmtUrl +
        '\n\n' +
        '— Lógos AITSM (e-mail automático, não responda)'

      // ---- Dedupe por destinatário em email_sent_logs (1x por mês) ----
      var aLedgerCol = $app.findCollectionByNameOrId('email_sent_logs')
      var aRefId = aCutoff // "AAAA-MM-DD" do corte — uma chave por mês
      var aSentCount = 0
      function alertAlreadySent(recipient) {
        try {
          var aDup = $app.findFirstRecordByFilter(
            'email_sent_logs',
            'alert_key = "period_closing_not_executed" && reference_id = "' +
              aRefId +
              '" && recipient = "' +
              String(recipient).replace(/"/g, '\\"') +
              '"',
          )
          return !!aDup
        } catch (_) {
          return false
        }
      }
      function alertLogSent(recipient) {
        try {
          var aLog = new Record(aLedgerCol)
          aLog.set('alert_key', 'period_closing_not_executed')
          aLog.set('reference_id', aRefId)
          aLog.set('recipient', String(recipient).trim().toLowerCase())
          aLog.set('sent_at', new Date().toISOString().replace('T', ' '))
          aLog.set('subject', aSubject)
          aLog.set(
            'meta',
            JSON.stringify({ transport: 'skip_cloud', period: aCutoff.substring(0, 7) }),
          )
          $app.save(aLog)
        } catch (errALog) {
          console.warn(
            '[PERIOD_CLOSING_AUTO] alerta não-executado: falha ao salvar email_sent_logs: ' +
              String(errALog && errALog.message),
          )
        }
      }

      for (var ami = 0; ami < alertRecipients.length; ami++) {
        var aDest = alertRecipients[ami]
        if (alertAlreadySent(aDest.email)) {
          console.log(
            '[PERIOD_CLOSING_AUTO] alerta não-executado: já enviado antes — pulado: ' + aDest.email,
          )
          continue
        }
        // Ledger ANTES do envio (mesma mecânica do lembrete/disparo): se o
        // envio falhar, o erro é logado e o mês não vira spam em reexecuções.
        alertLogSent(aDest.email)
        try {
          var aMsg = new MailerMessage({
            from: { address: aSenderAddress, name: aSenderName },
            to: [{ address: aDest.email }],
            subject: aSubject,
            html: aHtml,
            text: aText,
          })
          $app.newMailClient().send(aMsg)
          aSentCount++
          console.log(
            '[PERIOD_CLOSING_AUTO] alerta de não execução enviado | corte=' +
              aCutoff +
              ' | destinatário=' +
              aDest.email,
          )
        } catch (errASend) {
          console.error(
            '[PERIOD_CLOSING_AUTO] alerta não-executado: FALHA no envio | destinatário=' +
              aDest.email +
              ' | motivo: ' +
              String(errASend && errASend.message),
          )
        }
      }

      console.log(
        '[PERIOD_CLOSING_AUTO] alerta não-executado: fim | corte=' +
          aCutoff +
          ' | elegíveis=' +
          alertRecipients.length +
          ' | enviados=' +
          aSentCount,
      )

      // ================================================================
      // WhatsApp — MESMO alerta, canal enfileirado (v0.0.807)
      // Mesma mecânica do A0_whatsapp_notify, 100% inline (escopo próprio
      // do hook): canal global habilitado + evento habilitado → template
      // → dedupe próprio (email_sent_logs, alert_key
      // "period_closing_not_executed_whatsapp") → enfileira em
      // whatsapp_queue com status "pendente". Só destinatários COM telefone.
      // ================================================================
      try {
        // 1) Canal global habilitado?
        var waChan = $app.findRecordsByFilter(
          'whatsapp_channel_config',
          'scope = "global" && enabled = true',
          '',
          1,
          0,
        )
        if (waChan.length === 0) {
          console.log(
            '[PERIOD_CLOSING_AUTO] WhatsApp não-executado: canal global desabilitado — nada enfileirado',
          )
        } else {
          // 2) Evento habilitado?
          var waEv = $app.findRecordsByFilter(
            'whatsapp_event_configs',
            'event_key = "period_closing_not_executed" && enabled = true',
            '',
            1,
            0,
          )
          if (waEv.length === 0) {
            console.log(
              '[PERIOD_CLOSING_AUTO] WhatsApp não-executado: evento period_closing_not_executed desabilitado — nada enfileirado',
            )
          } else {
            // 3) Template (salvo > padrão) com as variáveis do período
            var waTpl =
              String(waEv[0].getString('template') || '') ||
              '🚨 URGENTE: o Fechamento de Período de {{periodo}} (corte {{cutoff}}) NÃO foi executado.\nA janela automática ({{janela}}) já terminou.\nDispare manualmente em Relatórios > Fechamento de Período: {{link}}'
            var waMessage = waTpl
              .replace(/\{\{\s*periodo\s*\}\}/g, aPeriodLabel)
              .replace(/\{\{\s*cutoff\s*\}\}/g, aCutoff)
              .replace(/\{\{\s*janela\s*\}\}/g, configuredDays)
              .replace(/\{\{\s*link\s*\}\}/g, aMgmtUrl)

            // 4) Dedupe PRÓPRIO (1x por mês por destinatário) + envio
            var waQueueCol = $app.findCollectionByNameOrId('whatsapp_queue')
            var waSentCount = 0
            var waEligible = 0
            for (var wai = 0; wai < alertRecipients.length; wai++) {
              var waDest = alertRecipients[wai]
              var waPhone = String(waDest.phone || '').trim()
              if (!waPhone) continue // sem telefone cadastrado: pula
              waEligible++
              var waDup = null
              try {
                waDup = $app.findFirstRecordByFilter(
                  'email_sent_logs',
                  'alert_key = "period_closing_not_executed_whatsapp" && reference_id = "' +
                    aRefId +
                    '" && recipient = "' +
                    String(waPhone).replace(/"/g, '\\"') +
                    '"',
                )
              } catch (_) {
                waDup = null
              }
              if (waDup) {
                console.log(
                  '[PERIOD_CLOSING_AUTO] WhatsApp não-executado: já enviado antes — pulado: ' +
                    waPhone,
                )
                continue
              }
              // Ledger ANTES de enfileirar (mesma mecânica do e-mail): se
              // falhar, loga e segue — o mês não vira spam em reexecuções.
              try {
                var waLog = new Record(aLedgerCol)
                waLog.set('alert_key', 'period_closing_not_executed_whatsapp')
                waLog.set('reference_id', aRefId)
                waLog.set('recipient', waPhone)
                waLog.set('sent_at', new Date().toISOString().replace('T', ' '))
                waLog.set('subject', 'WhatsApp — ' + aSubject)
                waLog.set(
                  'meta',
                  JSON.stringify({ transport: 'whatsapp_queue', period: aCutoff.substring(0, 7) }),
                )
                $app.save(waLog)
              } catch (errWaLog) {
                console.warn(
                  '[PERIOD_CLOSING_AUTO] WhatsApp não-executado: falha ao salvar email_sent_logs: ' +
                    String(errWaLog && errWaLog.message),
                )
              }
              try {
                var waRec = new Record(waQueueCol)
                waRec.set('event_key', 'period_closing_not_executed')
                waRec.set('ticket_id', '')
                waRec.set('ticket_number', 'corte ' + aCutoff)
                waRec.set('recipient', waPhone)
                waRec.set('recipient_name', waDest.name || 'Fila automática')
                waRec.set('message', waMessage)
                waRec.set('status', 'pendente')
                waRec.set(
                  'status_detail',
                  'Alerta de fechamento não executado (corte ' + aCutoff + ')',
                )
                $app.save(waRec)
                waSentCount++
                console.log(
                  '[PERIOD_CLOSING_AUTO] WhatsApp não-executado enfileirado | corte=' +
                    aCutoff +
                    ' | destinatário=' +
                    waPhone,
                )
              } catch (errWaSend) {
                console.error(
                  '[PERIOD_CLOSING_AUTO] WhatsApp não-executado: FALHA ao enfileirar | destinatário=' +
                    waPhone +
                    ' | motivo: ' +
                    String(errWaSend && errWaSend.message),
                )
              }
            }
            if (waEligible === 0) {
              console.warn(
                '[PERIOD_CLOSING_AUTO] WhatsApp não-executado: nenhum destinatário com telefone cadastrado — nada enfileirado',
              )
            }
            console.log(
              '[PERIOD_CLOSING_AUTO] WhatsApp não-executado: fim | corte=' +
                aCutoff +
                ' | elegíveis=' +
                waEligible +
                ' | enfileirados=' +
                waSentCount,
            )
          }
        }
      } catch (errWa) {
        console.error(
          '[PERIOD_CLOSING_AUTO] WhatsApp não-executado: erro inesperado: ' +
            String(errWa && errWa.message),
        )
      }
    } catch (errAlert) {
      console.error(
        '[PERIOD_CLOSING_AUTO] alerta não-executado: erro inesperado: ' +
          String(errAlert && errAlert.message),
      )
    }
    // Fora da janela: nada mais a fazer no disparo automático.
    return
  }

  // ---- Dentro da janela (day entre day_start e day_end): disparo ----
  // O limite superior já foi tratado (e retornou) no bloco do alerta.
  if (day < cfgDayStart) return

  // ---- Período alvo: o mês ANTERIOR ----
  var prevY = year
  var prevM = month - 1
  if (prevM < 1) {
    prevM = 12
    prevY -= 1
  }
  var cutoff = prevY + '-' + p2(prevM) + '-' + p2(new Date(Date.UTC(prevY, prevM, 0)).getUTCDate())
  var periodYm = cutoff.substring(0, 7) // AAAA-MM do mês fechado
  var periodLabel = MONTH_NAMES[prevM - 1] + ' de ' + prevY

  console.log(
    '[PERIOD_CLOSING_AUTO] execução ' +
      year +
      '-' +
      p2(month) +
      '-' +
      p2(day) +
      ' | alvo: corte ' +
      cutoff,
  )

  // ---- Idempotência: já existe fechamento para este corte? ----
  try {
    var existing = $app.findFirstRecordByFilter('period_closings', 'cutoff_date = "' + cutoff + '"')
    if (existing) {
      console.log(
        '[PERIOD_CLOSING_AUTO] fechamento do corte ' +
          cutoff +
          ' já existe (status ' +
          existing.getString('status') +
          ', iniciado por ' +
          (existing.getString('started_by_name') || '—') +
          ') — nada a fazer',
      )
      return
    }
  } catch (errExist) {
    console.error(
      '[PERIOD_CLOSING_AUTO] falha ao verificar existência do corte ' +
        cutoff +
        ': ' +
        String(errExist && errExist.message),
    )
    // Falhou a verificação: NÃO criar registro às cegas (evita duplicar num
    // bug de leitura). Sai; a próxima execução da janela tenta de novo.
    return
  }

  // ---- Operadores ativos (required_operators = quem precisa dar aceite) ----
  // Mesmo filtro do disparo manual em A9_period_closing.js.
  var operatorIds = []
  try {
    var ops = $app.findRecordsByFilter(
      'users',
      'active = true && role != "cliente_gestor" && role != "cliente_solicitante" && role != "auditor"',
      '',
      0,
      0,
    )
    for (var oi = 0; oi < ops.length; oi++) operatorIds.push(ops[oi].id)
  } catch (errOps) {
    $app.logger().error('period-closing/auto operators', 'error', String(errOps && errOps.message))
  }

  // ---- Cria o registro do fechamento (mesma forma do disparo manual) ----
  var rec = null
  try {
    var col = $app.findCollectionByNameOrId('period_closings')
    rec = new Record(col)
    rec.set('cutoff_date', cutoff)
    rec.set('status', 'Aberto')
    rec.set('required_operators', JSON.stringify(operatorIds))
    rec.set('period_ym', periodYm)
    rec.set('started_by_name', 'Sistema — automático')
    rec.set('started_at', new Date().toISOString())
    $app.save(rec)
  } catch (errSave) {
    $app.logger().error('period-closing/auto save', 'error', String(errSave && errSave.message))
    return
  }

  console.log(
    '[PERIOD_CLOSING_AUTO] fechamento criado | corte=' +
      cutoff +
      ' | id=' +
      rec.id +
      ' | operadores obrigados=' +
      operatorIds.length,
  )

  // ---- E-mail: fechamento DISPARADO — mesmos destinatários do manual
  // (admin/gestor por role + perfis Qualidade e Gestão & Supervisão), sem
  // exclusão de autor (não há autor humano) ----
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
      '[PERIOD_CLOSING_AUTO] falha ao resolver admin/gestor: ' + String(errCore && errCore.message),
    )
  }

  try {
    var profRows = $app.findRecordsByFilter(
      'profiles',
      'name = "Qualidade" || name = "Gestão & Supervisão"',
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
      '[PERIOD_CLOSING_AUTO] falha ao resolver perfis: ' + String(errProf && errProf.message),
    )
  }

  var mgmtUrl = BASE_URL + '/reports/fechamento-periodo'
  var subject = 'Lógos AITSM — Fechamento de Período disparado (corte ' + cutoff + ')'

  var htmlContent =
    '<!DOCTYPE html><html><head><meta charset="UTF-8"></head>' +
    '<body style="margin:0;padding:24px;font-family:Arial,sans-serif;background-color:#f1f5f9;color:#0f172a;">' +
    '<table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" style="max-width:600px;margin:0 auto;background:#ffffff;border-radius:10px;overflow:hidden;">' +
    '<tr><td style="padding:28px 36px;background-color:#17181C;border-bottom:4px solid #D97706;"><span style="font-size:22px;font-weight:900;color:#FCD34D;letter-spacing:0.5px;text-transform:uppercase;">Lógos AITSM</span>' +
    '<p style="margin:6px 0 0 0;font-size:13px;color:#e2e8f0;">Fechamento de Período — disparo automático</p></td></tr>' +
    '<tr><td style="padding:36px;line-height:1.7;font-size:15px;color:#1e293b;">' +
    '<p style="margin:0 0 14px 0;">Olá,</p>' +
    '<p style="margin:0 0 14px 0;">O <strong>fechamento de período</strong> com data de corte <strong>' +
    esc(cutoff) +
    '</strong> (mês de ' +
    esc(periodLabel) +
    ') foi <strong>disparado automaticamente pelo sistema</strong> na virada do mês.</p>' +
    '<div style="margin:0 0 14px 0;padding:14px 18px;background-color:#fffbeb;border-left:3px solid #D97706;border-radius:6px;">' +
    '<p style="margin:0 0 6px 0;font-size:14px;">A partir de agora, <strong>lançamentos em data anterior ao corte estão bloqueados</strong> (horas de chamado, horas trabalhadas e horas em projeto).</p>' +
    '<p style="margin:0;font-size:13px;color:#92400e;">Os <strong>aceites dos operadores continuam manuais</strong> — cada responsável confirma na página de gestão do fechamento.</p></div>' +
    '<p style="margin:0;">Acesse a página de gestão para acompanhar os aceites por operador.</p>' +
    '</td></tr>' +
    '<tr><td style="padding:0 36px 32px 36px;"><a href="' +
    mgmtUrl +
    '" target="_blank" style="font-size:15px;font-family:Arial,sans-serif;color:#ffffff;text-decoration:none;padding:12px 26px;border-radius:6px;display:inline-block;font-weight:600;background-color:#D97706;">Abrir gestão do fechamento</a></td></tr>' +
    '<tr><td style="padding:22px 36px;background-color:#f1f5f9;font-size:12px;color:#64748b;text-align:center;">Lógos AITSM • Central de Serviços Inteligente</td></tr>' +
    '</table></body></html>'
  var textContent =
    'Fechamento de Período disparado (corte ' +
    cutoff +
    ')\n\n' +
    'Disparado automaticamente pelo sistema na virada do mês (' +
    periodLabel +
    ').\n' +
    'Lançamentos em data anterior ao corte estão bloqueados.\n' +
    'Aceites dos operadores continuam manuais.\n' +
    'Gestão do fechamento: ' +
    mgmtUrl +
    '\n\n' +
    '— Lógos AITSM (e-mail automático, não responda)'

  // ---- Dedupe por destinatário em email_sent_logs (mesma chave do manual) ----
  var ledgerCol = $app.findCollectionByNameOrId('email_sent_logs')
  var sentCount = 0

  function alreadySent(recipient) {
    try {
      var dup = $app.findFirstRecordByFilter(
        'email_sent_logs',
        'alert_key = "period_closing_started" && reference_id = "' +
          rec.id +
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
      log.set('alert_key', 'period_closing_started')
      log.set('reference_id', rec.id)
      log.set('recipient', String(recipient).trim().toLowerCase())
      log.set('sent_at', new Date().toISOString().replace('T', ' '))
      log.set('subject', subject)
      log.set('meta', JSON.stringify({ transport: 'skip_cloud', origin: 'auto_cron' }))
      $app.save(log)
    } catch (errLog) {
      console.warn(
        '[PERIOD_CLOSING_AUTO] falha ao salvar email_sent_logs: ' +
          String(errLog && errLog.message),
      )
    }
  }

  var senderAddress = SENDER_FALLBACK
  var senderName = 'Lógos AITSM'
  try {
    var stCfg = $app.settings
    if (typeof stCfg === 'function') stCfg = stCfg()
    if (stCfg && stCfg.meta && stCfg.meta.senderAddress) senderAddress = stCfg.meta.senderAddress
    if (stCfg && stCfg.meta && stCfg.meta.senderName) senderName = stCfg.meta.senderName
  } catch (_) {}

  for (var mi = 0; mi < recipients.length; mi++) {
    var dest = recipients[mi]
    if (alreadySent(dest.email)) {
      console.log('[PERIOD_CLOSING_AUTO] já enviado antes — pulado: ' + dest.email)
      continue
    }
    // Grava o ledger ANTES do envio (mesma mecânica do lembrete): se o envio
    // falhar, o erro é logado e o fechamento do mês não vira spam em
    // reexecuções do cron.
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
      console.log('[PERIOD_CLOSING_AUTO] e-mail de disparo enviado | destinatário=' + dest.email)
    } catch (errSend) {
      console.error(
        '[PERIOD_CLOSING_AUTO] FALHA no envio | destinatário=' +
          dest.email +
          ' | motivo: ' +
          String(errSend && errSend.message),
      )
    }
  }

  console.log(
    '[PERIOD_CLOSING_AUTO] fim | corte=' +
      cutoff +
      ' | elegíveis=' +
      recipients.length +
      ' | enviados=' +
      sentCount,
  )
})
