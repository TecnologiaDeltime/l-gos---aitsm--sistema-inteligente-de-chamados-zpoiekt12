// ============================================================================
// A9_period_closing_test — TESTE MANUAL do alerta "Fechamento de Período NÃO
// executado" (LÓGOS AITSM, v0.0.808)
// ----------------------------------------------------------------------------
// Rota:   POST /backend/v1/period-closing/alert-test
// Papel:  provoca o envio da versão de TESTE do alerta (e-mail + WhatsApp)
//         para os destinatários REAIS, sem esperar a condição real do cron
//         (A9_period_closing_auto) e SEM mexer no estado real:
//           • NÃO cria registro em period_closings;
//           • NÃO altera period_closing_auto_* em system_settings;
//           • NÃO grava dedupe com as alert_keys reais do mês
//             (period_closing_not_executed / _whatsapp) — usa chaves de TESTE
//             (…_test / …_test_whatsapp) com reference_id = dia corrente
//             "AAAA-MM-DD": no máximo 1 envio de teste por destinatário por
//             DIA (freia spam de cliques repetidos e não bloqueia o alerta
//             real, que usa outro reference_id/mês).
// Chamada pelo botão "Enviar teste do alerta" da aba Fechamento em
// /settings (src/components/settings/PeriodClosingAutoTimeTab.tsx, via
// src/services/period-closing-test.ts).
//
// Segurança: $apis.requireAuth() + permissão settings_period_closing_time
// (migração 1733000002) OU role admin — sem permissão → 403. A resposta só
// devolve contagens e destinatários (nome/e-mail/telefone + status); nunca
// segredos, tokens ou conteúdo de system_settings.
//
// Regras JSVM do projeto: lógica 100% inline no callback; handler PRIMEIRO e
// coleção depois nos registros; findFirstRecordByFilter com só 2 args;
// lookup com objeto simples visto[em]; slug sem dígitos após a letra inicial.
// ============================================================================

routerAdd(
  'POST',
  '/backend/v1/period-closing/alert-test',
  function (e) {
    var auth = e.auth
    if (!auth) return e.json(401, { error: 'Autenticação obrigatória' })

    // ---------- 1. Permissão: role admin OU settings_period_closing_time ----------
    var allowed = false
    try {
      allowed = String(auth.getString('role') || '') === 'admin'
    } catch (_) {
      allowed = false
    }
    if (!allowed) {
      try {
        var profId = auth.getString('profile_id') || ''
        if (profId) {
          var permRows = $app.findRecordsByFilter(
            'profile_permissions',
            'profile = "' +
              String(profId).replace(/"/g, '\\"') +
              '" && module_key = "settings" && granted = true && (item_key = "settings_period_closing_time" || item_key = "settings_period_closing_auto")',
            '',
            1,
            0,
          )
          allowed = permRows.length > 0
        }
      } catch (_) {
        allowed = false
      }
    }
    if (!allowed) {
      return e.json(403, {
        error: 'Sem permissão para testar o alerta (settings_period_closing_time)',
      })
    }

    var BASE_URL = 'https://logos-itsm.deltime.com.br' // FIXO — regra permanente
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

    // ---- Hoje em America/Sao_Paulo (mesma mecânica do cron) ----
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
    var month = nowParts.m
    var day = nowParts.d
    var todayKey = year + '-' + p2(month) + '-' + p2(day)

    // ---- Período alvo: mês ANTERIOR (só para o TEXTO do alerta de teste) ----
    var prevY = year
    var prevM = month - 1
    if (prevM < 1) {
      prevM = 12
      prevY -= 1
    }
    var cutoff =
      prevY + '-' + p2(prevM) + '-' + p2(new Date(Date.UTC(prevY, prevM, 0)).getUTCDate())
    var periodLabel = MONTH_NAMES[prevM - 1] + ' de ' + prevY

    // ---- Destinatários: admin/gestor por role + perfis Qualidade, Gestor,
    // Administrador e Supervisão Técnica (mesma mecânica do alerta real) ----
    var recipients = []
    var seen = {}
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
      if (seen[em]) return
      seen[em] = true
      recipients.push({
        name: String(u.getString('name') || 'Usuário'),
        email: em,
        phone: String(u.getString('phone') || '').trim(),
        email_status: 'pending',
        whatsapp_status: 'pending',
      })
    }
    var resolveErr = ''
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
      resolveErr = 'falha ao resolver admin/gestor: ' + String(errCore && errCore.message)
      console.error('[PERIOD_CLOSING_TEST] ' + resolveErr)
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
      if (resolveErr) resolveErr += '; '
      resolveErr += 'falha ao resolver perfis: ' + String(errProf && errProf.message)
      console.error('[PERIOD_CLOSING_TEST] ' + resolveErr)
    }

    if (recipients.length === 0) {
      return e.json(422, {
        error:
          'Nenhum destinatário elegível encontrado (usuários ativos admin/gestor ou com perfis Qualidade, Gestor, Administrador e Supervisão Técnica).' +
          (resolveErr ? ' Detalhe: ' + resolveErr : ''),
      })
    }

    // ---- Remetente (padrão: $app.settings().meta) ----
    var senderAddress = SENDER_FALLBACK
    var senderName = 'Lógos AITSM'
    try {
      var stCfg = $app.settings
      if (typeof stCfg === 'function') stCfg = stCfg()
      if (stCfg && stCfg.meta && stCfg.meta.senderAddress) senderAddress = stCfg.meta.senderAddress
      if (stCfg && stCfg.meta && stCfg.meta.senderName) senderName = stCfg.meta.senderName
    } catch (_) {}

    // ---- E-mail de TESTE ----
    var mgmtUrl = BASE_URL + '/reports/fechamento-periodo'
    var subject =
      '[TESTE] Lógos AITSM — URGENTE: Fechamento de Período de ' +
      periodLabel +
      ' NÃO foi executado'
    var html =
      '<!DOCTYPE html><html><head><meta charset="UTF-8"></head>' +
      '<body style="margin:0;padding:24px;font-family:Arial,sans-serif;background-color:#f1f5f9;color:#0f172a;">' +
      '<table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" style="max-width:600px;margin:0 auto;background:#ffffff;border-radius:10px;overflow:hidden;">' +
      '<tr><td style="padding:28px 36px;background-color:#17181C;border-bottom:4px solid #dc2626;"><span style="font-size:22px;font-weight:900;color:#FCD34D;letter-spacing:0.5px;text-transform:uppercase;">Lógos AITSM</span>' +
      '<p style="margin:6px 0 0 0;font-size:13px;color:#e2e8f0;">Fechamento de Período — TESTE do alerta de não execução</p></td></tr>' +
      '<tr><td style="padding:20px 36px 0 36px;"><div style="padding:12px 18px;background-color:#fef9c3;border:1px dashed #d97706;border-radius:6px;font-size:13px;color:#854d0e;"><strong>[TESTE]</strong> — esta é uma mensagem de validação disparada manualmente em Configurações &gt; Fechamento. Nenhum fechamento foi criado e nada no sistema foi alterado.</div></td></tr>' +
      '<tr><td style="padding:24px 36px 36px 36px;line-height:1.7;font-size:15px;color:#1e293b;">' +
      '<p style="margin:0 0 14px 0;">Olá,</p>' +
      '<p style="margin:0 0 14px 0;"><strong style="color:#dc2626;">AÇÃO NECESSÁRIA (VERSÃO DE TESTE):</strong> o <strong>Fechamento de Período</strong> referente a <strong>' +
      esc(periodLabel) +
      '</strong> (corte ' +
      esc(cutoff) +
      ') <strong>não foi executado</strong>.</p>' +
      '<div style="margin:0 0 14px 0;padding:14px 18px;background-color:#fef2f2;border-left:3px solid #dc2626;border-radius:6px;">' +
      '<p style="margin:0;font-size:13px;color:#7f1d1d;">Este e-mail replica o alerta real que é enviado quando a janela automática de disparo termina sem que o fechamento do mês anterior seja iniciado.</p></div>' +
      '<p style="margin:0 0 14px 0;">Onde o alerta real leva: <strong>Relatórios &gt; Fechamento de Período</strong>:</p>' +
      '</td></tr>' +
      '<tr><td style="padding:0 36px 32px 36px;"><a href="' +
      mgmtUrl +
      '" target="_blank" style="font-size:15px;font-family:Arial,sans-serif;color:#ffffff;text-decoration:none;padding:12px 26px;border-radius:6px;display:inline-block;font-weight:600;background-color:#dc2626;">Abrir Fechamento de Período (teste)</a></td></tr>' +
      '<tr><td style="padding:22px 36px;background-color:#f1f5f9;font-size:12px;color:#64748b;text-align:center;">Lógos AITSM • Central de Serviços Inteligente</td></tr>' +
      '</table></body></html>'
    var text =
      '[TESTE] URGENTE — Fechamento de Período NÃO executado\n\n' +
      'Esta é uma mensagem de TESTE disparada manualmente — nenhum fechamento foi criado e nada foi alterado.\n\n' +
      'O Fechamento de Período referente a ' +
      periodLabel +
      ' (corte ' +
      cutoff +
      ') não foi executado.\n' +
      'No alerta real, dispare o fechamento manualmente em Relatórios > Fechamento de Período:\n' +
      mgmtUrl +
      '\n\n' +
      '— Lógos AITSM (mensagem de teste, não responda)'

    var ledgerCol = $app.findCollectionByNameOrId('email_sent_logs')

    // Dedupe de TESTE: 1 envio por destinatário por DIA (alert_key própria,
    // reference_id = hoje). NÃO usa a alert_key real do mês.
    function testAlreadySent(alertKey, refId, recipient) {
      try {
        var dup = $app.findFirstRecordByFilter(
          'email_sent_logs',
          'alert_key = "' +
            alertKey +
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
    function logTestSent(alertKey, refId, recipient, subj, transport) {
      try {
        var log = new Record(ledgerCol)
        log.set('alert_key', alertKey)
        log.set('reference_id', refId)
        log.set('recipient', String(recipient).trim().toLowerCase())
        log.set('sent_at', new Date().toISOString().replace('T', ' '))
        log.set('subject', subj)
        log.set('meta', JSON.stringify({ transport: transport, test: true }))
        $app.save(log)
      } catch (errLog) {
        console.warn(
          '[PERIOD_CLOSING_TEST] falha ao salvar email_sent_logs (teste): ' +
            String(errLog && errLog.message),
        )
      }
    }

    var emailSent = 0
    for (var i = 0; i < recipients.length; i++) {
      var dest = recipients[i]
      if (testAlreadySent('period_closing_not_executed_test', todayKey, dest.email)) {
        dest.email_status = 'deduped'
        continue
      }
      logTestSent('period_closing_not_executed_test', todayKey, dest.email, subject, 'skip_cloud')
      try {
        var msg = new MailerMessage({
          from: { address: senderAddress, name: senderName },
          to: [{ address: dest.email }],
          subject: subject,
          html: html,
          text: text,
        })
        $app.newMailClient().send(msg)
        dest.email_status = 'sent'
        emailSent++
        console.log('[PERIOD_CLOSING_TEST] e-mail de teste enviado | destinatário=' + dest.email)
      } catch (errSend) {
        dest.email_status = 'failed'
        console.error(
          '[PERIOD_CLOSING_TEST] FALHA no envio do e-mail de teste | destinatário=' +
            dest.email +
            ' | motivo: ' +
            String(errSend && errSend.message),
        )
      }
    }

    // ---- WhatsApp de TESTE (mesma mecânica da 0.0.807) ----
    var waQueued = 0
    var waChannelEnabled = false
    var waEventEnabled = false
    var waBlockReason = ''
    try {
      var waChan = $app.findRecordsByFilter(
        'whatsapp_channel_config',
        'scope = "global" && enabled = true',
        '',
        1,
        0,
      )
      waChannelEnabled = waChan.length > 0
      if (!waChannelEnabled) {
        waBlockReason = 'canal WhatsApp global desabilitado'
      } else {
        var waEv = $app.findRecordsByFilter(
          'whatsapp_event_configs',
          'event_key = "period_closing_not_executed" && enabled = true',
          '',
          1,
          0,
        )
        waEventEnabled = waEv.length > 0
        if (!waEventEnabled) {
          waBlockReason = 'evento WhatsApp period_closing_not_executed desabilitado'
        } else {
          var waTpl =
            String(waEv[0].getString('template') || '') ||
            '🚨 URGENTE: o Fechamento de Período de {{periodo}} (corte {{cutoff}}) NÃO foi executado.\nA janela automática ({{janela}}) já terminou.\nDispare manualmente em Relatórios > Fechamento de Período: {{link}}'
          var waMessage =
            '[TESTE] ' +
            waTpl
              .replace(/\{\{\s*periodo\s*\}\}/g, periodLabel)
              .replace(/\{\{\s*cutoff\s*\}\}/g, cutoff)
              .replace(/\{\{\s*janela\s*\}\}/g, 'dias do mês (teste manual)')
              .replace(/\{\{\s*link\s*\}\}/g, mgmtUrl)
          var waQueueCol = $app.findCollectionByNameOrId('whatsapp_queue')
          for (var wi = 0; wi < recipients.length; wi++) {
            var wDest = recipients[wi]
            var wPhone = String(wDest.phone || '').trim()
            if (!wPhone) {
              wDest.whatsapp_status = 'no_phone'
              continue
            }
            if (testAlreadySent('period_closing_not_executed_test_whatsapp', todayKey, wPhone)) {
              wDest.whatsapp_status = 'deduped'
              continue
            }
            logTestSent(
              'period_closing_not_executed_test_whatsapp',
              todayKey,
              wPhone,
              'WhatsApp — ' + subject,
              'whatsapp_queue',
            )
            try {
              var wRec = new Record(waQueueCol)
              wRec.set('event_key', 'period_closing_not_executed')
              wRec.set('ticket_id', '')
              wRec.set('ticket_number', 'corte ' + cutoff + ' (teste)')
              wRec.set('recipient', wPhone)
              wRec.set('recipient_name', wDest.name || 'Teste manual')
              wRec.set('message', waMessage)
              wRec.set('status', 'pendente')
              wRec.set(
                'status_detail',
                'TESTE manual do alerta de fechamento não executado (corte ' + cutoff + ')',
              )
              $app.save(wRec)
              wDest.whatsapp_status = 'queued'
              waQueued++
              console.log(
                '[PERIOD_CLOSING_TEST] WhatsApp de teste enfileirado | destinatário=' + wPhone,
              )
            } catch (errWa) {
              wDest.whatsapp_status = 'failed'
              console.error(
                '[PERIOD_CLOSING_TEST] FALHA ao enfileirar WhatsApp de teste | destinatário=' +
                  wPhone +
                  ' | motivo: ' +
                  String(errWa && errWa.message),
              )
            }
          }
        }
      }
    } catch (errWaBlock) {
      waBlockReason = 'erro inesperado: ' + String(errWaBlock && errWaBlock.message)
      console.error('[PERIOD_CLOSING_TEST] WhatsApp de teste: ' + waBlockReason)
    }

    console.log(
      '[PERIOD_CLOSING_TEST] fim | corte=' +
        cutoff +
        ' | destinatários=' +
        recipients.length +
        ' | e-mails=' +
        emailSent +
        ' | whatsapps=' +
        waQueued +
        (waBlockReason ? ' | obs: ' + waBlockReason : ''),
    )

    return e.json(200, {
      ok: true,
      email_sent: emailSent,
      whatsapp_queued: waQueued,
      cutoff: cutoff,
      period_label: periodLabel,
      whatsapp_channel_enabled: waChannelEnabled,
      whatsapp_event_enabled: waEventEnabled,
      whatsapp_block_reason: waBlockReason,
      recipients: recipients,
    })
  },
  $apis.requireAuth(),
)
