// ============================================================================
// A9_period_closing.js — Fechamento de Período (LÓGOS AITSM)
//
// Coleções (migration 0671):
//   period_closings  — um fechamento por data de corte (cutoff_date)
//   period_closing_approvals — aceite da qualidade por (closing, operator)
//
// IMPORTANTE (runtime Goja/PocketBase): cada callback (rota ou onRecord*)
// roda numa POOL DE VM SEPARADA — nada de funções top-level ou globalThis.
// TODA a lógica vive INLINE dentro de cada callback (padrão A2).
//
// Rotas:
//   GET  /backend/v1/period-closing/guard      → data de corte vigente (bloqueio)
//   POST /backend/v1/period-closing/start      → dispara fechamento (Admin/Qualidade)
//   GET  /backend/v1/period-closing/current    → fechamento + métricas + aceites
//   GET  /backend/v1/period-closing/list       → histórico de fechamentos
//   POST /backend/v1/period-closing/{id}/reopen          → só antes do aceite
//   POST /backend/v1/period-closing/{id}/approve-operator → aceite por operador
//   GET  /backend/v1/period-closing/my-report  → relatório individual (usuário PB)
//   GET  /backend/v1/period-closing/my-portal-report → relatório individual via
//       token de sessão do Portal Colaborador (padrão A2, sem $apis.requireAuth)
// ============================================================================

// ---------- Guard público (data mínima de lançamento) ----------
routerAdd('GET', '/backend/v1/period-closing/guard', (e) => {
  var blockedBefore = null
  var closingId = null
  var status = null
  try {
    var today = new Date().toLocaleString('en-US', { timeZone: 'America/Sao_Paulo' })
    var mp = today.match(/(\d+)\/(\d+)\/(\d+)/)
    var todayIso = ''
    if (mp) {
      var mm = mp[1]
      var dd = mp[2]
      var yy = mp[3]
      if (mm.length < 2) mm = '0' + mm
      if (dd.length < 2) dd = '0' + dd
      todayIso = yy + '-' + mm + '-' + dd
    } else {
      todayIso = new Date().toISOString().substring(0, 10)
    }
    var rows = $app.findRecordsByFilter(
      'period_closings',
      'cutoff_date <= "' + todayIso + '" && status != "Reaberto"',
      '-cutoff_date',
      1,
      0,
    )
    if (rows.length > 0) {
      blockedBefore = rows[0].getString('cutoff_date')
      closingId = rows[0].id
      status = rows[0].getString('status')
    }
  } catch (err) {
    $app.logger().error('period-closing/guard', 'error', String(err && err.message))
  }
  return e.json(200, { blocked_before: blockedBefore, closing_id: closingId, status: status })
})

// ---------- Disparo do fechamento (Admin + Qualidade: period_closing_manage)
// Desde a v0.0.803 o início também acontece AUTOMATICAMENTE na virada do mês
// (cron period_closing_auto, hook A9_period_closing_auto.js), criando o
// registro com started_by_name "Sistema — automático" e disparando os mesmos
// e-mails. Os aceites continuam manuais. ----------
routerAdd(
  'POST',
  '/backend/v1/period-closing/start',
  (e) => {
    var auth = e.auth
    if (!auth) return e.unauthorizedError('Autenticação obrigatória')

    var canManage = false
    if (auth.getString('role') === 'admin') {
      canManage = true
    } else {
      try {
        var profId = auth.getString('profile_id')
        if (profId) {
          var perms = $app.findRecordsByFilter(
            'profile_permissions',
            'profile = "' +
              profId +
              '" && granted = true && module_key = "reports" && item_key = "period_closing_manage"',
            '',
            1,
            0,
          )
          canManage = perms.length > 0
        }
      } catch (_) {
        canManage = false
      }
    }
    if (!canManage) {
      return e.forbiddenError('Sem permissão para disparar o fechamento de período')
    }

    var body = e.requestInfo().body || {}
    var cutoff = String(body.cutoff_date || '').trim()
    if (!/^\d{4}-\d{2}-\d{2}$/.test(cutoff)) {
      return e.badRequestError('Informe a data de corte no formato AAAA-MM-DD')
    }

    // hoje em America/Sao_Paulo
    var todayIso
    try {
      var s = new Date().toLocaleString('en-US', { timeZone: 'America/Sao_Paulo' })
      var pp = s.match(/(\d+)\/(\d+)\/(\d+)/)
      var m1 = pp[1]
      var d1 = pp[2]
      var y1 = pp[3]
      if (m1.length < 2) m1 = '0' + m1
      if (d1.length < 2) d1 = '0' + d1
      todayIso = y1 + '-' + m1 + '-' + d1
    } catch (_) {
      todayIso = new Date().toISOString().substring(0, 10)
    }
    if (cutoff >= todayIso) {
      return e.badRequestError('A data de corte deve ser anterior a hoje (' + todayIso + ').')
    }

    // Já existe fechamento com esta data de corte?
    var existing = null
    try {
      existing = $app.findFirstRecordByFilter('period_closings', 'cutoff_date = "' + cutoff + '"')
    } catch (_) {
      existing = null
    }
    if (existing) {
      return e.json(409, {
        error: 'Já existe um fechamento com a data de corte ' + cutoff + '.',
        closing_id: existing.id,
      })
    }

    // Não pode haver fechamento em aberto (não aceito) anterior — conclua/reabra antes.
    var openPrev = $app.findRecordsByFilter(
      'period_closings',
      'cutoff_date < "' + cutoff + '" && status = "Aberto"',
      '-cutoff_date',
      1,
      0,
    )
    if (openPrev.length > 0) {
      return e.json(409, {
        error:
          'Já existe um fechamento em aberto (corte ' +
          openPrev[0].getString('cutoff_date') +
          '). Conclua o aceite da qualidade ou reabra antes de disparar outro.',
      })
    }

    // Operadores ativos (required_operators = quem precisa dar aceite)
    var operatorIds = []
    try {
      var ops = $app.findRecordsByFilter(
        'users',
        'active = true && role != "cliente_gestor" && role != "cliente_solicitante" && role != "auditor"',
        '',
        0,
        0,
      )
      for (var oi = 0; oi < ops.length; oi++) {
        operatorIds.push(ops[oi].id)
      }
    } catch (err) {
      $app.logger().error('period-closing/start operators', 'error', String(err && err.message))
    }

    var col = $app.findCollectionByNameOrId('period_closings')
    var rec = new Record(col)
    rec.set('cutoff_date', cutoff)
    rec.set('status', 'Aberto')
    rec.set('required_operators', JSON.stringify(operatorIds))
    rec.set('period_ym', cutoff.substring(0, 7))
    rec.set('started_by', auth.id)
    rec.set('started_by_name', auth.getString('name'))
    rec.set('started_at', new Date().toISOString())
    try {
      $app.save(rec)
    } catch (err) {
      $app.logger().error('period-closing/start save', 'error', String(err && err.message))
      return e.json(500, { error: 'Erro ao criar o fechamento: ' + (err && err.message) })
    }

    // ---- E-mail: fechamento DISPARADO — responsáveis (Qualidade, Gestão &
    // Supervisão, Administrador), autor do disparo excluído ----------------
    try {
      var mailBaseUrl = 'https://logos-itsm.deltime.com.br'
      var mgmtUrl = mailBaseUrl + '/reports/fechamento-periodo'
      var alertKey = 'period_closing_started'
      var actorId = auth.id
      var actorEmail = String(auth.getString('email') || '')
        .trim()
        .toLowerCase()

      function pcEsc(v) {
        return String(v == null ? '' : v)
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;')
      }

      var recipients = []
      var seenEmails = {}
      function pcAddRecipient(recUser) {
        if (!recUser) return
        try {
          if (!recUser.getBool('active')) return
        } catch (_) {
          return
        }
        if (recUser.id === actorId) return
        var em = String(recUser.getString('email') || '')
          .trim()
          .toLowerCase()
        if (!em || em.indexOf('@') < 1 || em === actorEmail) return
        if (seenEmails[em]) return
        seenEmails[em] = true
        recipients.push({ email: em, name: String(recUser.getString('name') || 'Usuário') })
      }

      // (1) poder inerente: admin e gestor (mesmos destinatários dos alertas)
      try {
        var coreUsers = $app.findRecordsByFilter(
          'users',
          'active = true && (role = "admin" || role = "gestor")',
          '',
          0,
          0,
        )
        for (var cu = 0; cu < coreUsers.length; cu++) pcAddRecipient(coreUsers[cu])
      } catch (errCore) {
        console.error(
          '[PERIOD_CLOSING_MAIL] falha ao resolver admin/gestor: ' +
            String(errCore && errCore.message),
        )
      }

      // (2) perfis Qualidade e Gestão & Supervisão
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
          for (var pu = 0; pu < profUsers.length; pu++) pcAddRecipient(profUsers[pu])
        }
      } catch (errProf) {
        console.error(
          '[PERIOD_CLOSING_MAIL] falha ao resolver perfis: ' + String(errProf && errProf.message),
        )
      }

      console.log(
        '[PERIOD_CLOSING_MAIL] disparo corte=' +
          cutoff +
          ' | destinatários elegíveis=' +
          recipients.length,
      )

      function pcAlreadySent(refId, recipient) {
        try {
          var dup = $app.findFirstRecordByFilter(
            'email_sent_logs',
            'alert_key = "' +
              alertKey +
              '" && reference_id = "' +
              String(refId).replace(/"/g, '\\"') +
              '" && recipient = "' +
              String(recipient).replace(/"/g, '\\"') +
              '"',
          )
          return !!dup
        } catch (_) {
          return false
        }
      }

      function pcLogSent(refId, recipient, subject) {
        try {
          var logCol = $app.findCollectionByNameOrId('email_sent_logs')
          var log = new Record(logCol)
          log.set('alert_key', alertKey)
          log.set('reference_id', String(refId))
          log.set('recipient', String(recipient).trim().toLowerCase())
          log.set('sent_at', new Date().toISOString().replace('T', ' '))
          log.set('subject', subject || '')
          log.set('meta', JSON.stringify({ transport: 'skip_cloud' }))
          $app.save(log)
        } catch (errLog) {
          console.warn(
            '[PERIOD_CLOSING_MAIL] falha ao salvar email_sent_logs: ' +
              String(errLog && errLog.message),
          )
        }
      }

      var senderAddress = 'noreply@mail.goskip.dev'
      var senderName = 'Lógos AITSM'
      try {
        var stCfg = $app.settings
        if (typeof stCfg === 'function') stCfg = stCfg()
        if (stCfg && stCfg.meta && stCfg.meta.senderAddress)
          senderAddress = stCfg.meta.senderAddress
        if (stCfg && stCfg.meta && stCfg.meta.senderName) senderName = stCfg.meta.senderName
      } catch (_) {}

      var subject = 'Lógos AITSM — Fechamento de Período disparado (corte ' + cutoff + ')'
      var htmlContent =
        '<!DOCTYPE html><html><head><meta charset="UTF-8"></head>' +
        '<body style="margin:0;padding:24px;font-family:Arial,sans-serif;background-color:#f1f5f9;color:#0f172a;">' +
        '<table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" style="max-width:600px;margin:0 auto;background:#ffffff;border-radius:10px;overflow:hidden;">' +
        '<tr><td style="padding:28px 36px;background-color:#17181C;border-bottom:4px solid #D97706;"><span style="font-size:22px;font-weight:900;color:#FCD34D;letter-spacing:0.5px;text-transform:uppercase;">Lógos AITSM</span>' +
        '<p style="margin:6px 0 0 0;font-size:13px;color:#e2e8f0;">Fechamento de Período</p></td></tr>' +
        '<tr><td style="padding:36px;line-height:1.7;font-size:15px;color:#1e293b;">' +
        '<p style="margin:0 0 14px 0;">Olá,</p>' +
        '<p style="margin:0 0 14px 0;">O <strong>fechamento de período</strong> com data de corte <strong>' +
        pcEsc(cutoff) +
        '</strong> foi disparado por <strong>' +
        pcEsc(auth.getString('name') || 'um responsável') +
        '</strong>.</p>' +
        '<div style="margin:0 0 14px 0;padding:14px 18px;background-color:#fffbeb;border-left:3px solid #D97706;border-radius:6px;">' +
        '<p style="margin:0;font-size:14px;">A partir de agora, <strong>lançamentos em data anterior ao corte estão bloqueados</strong> (horas de chamado, horas trabalhadas e horas em projeto).</p></div>' +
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
        'Disparado por: ' +
        (auth.getString('name') || '') +
        '\n' +
        'Lançamentos em data anterior ao corte estão bloqueados.\n' +
        'Gestão do fechamento: ' +
        mgmtUrl +
        '\n\n' +
        '— Lógos AITSM (e-mail automático, não responda)'

      for (var mi = 0; mi < recipients.length; mi++) {
        var dest = recipients[mi]
        if (pcAlreadySent(rec.id, dest.email)) {
          console.log('[PERIOD_CLOSING_MAIL] já enviado antes — pulado: ' + dest.email)
          continue
        }
        try {
          var msg = new MailerMessage({
            from: { address: senderAddress, name: senderName },
            to: [{ address: dest.email }],
            subject: subject,
            html: htmlContent,
            text: textContent,
          })
          $app.newMailClient().send(msg)
          pcLogSent(rec.id, dest.email, subject)
          console.log(
            '[PERIOD_CLOSING_MAIL] e-mail de disparo enviado | destinatário=' + dest.email,
          )
        } catch (errSend) {
          console.error(
            '[PERIOD_CLOSING_MAIL] FALHA no envio | destinatário=' +
              dest.email +
              ' | motivo: ' +
              String(errSend && errSend.message),
          )
        }
      }
    } catch (errMail) {
      console.error(
        '[PERIOD_CLOSING_MAIL] falha inesperada no e-mail de disparo: ' +
          String(errMail && errMail.message),
      )
    }
    return e.json(200, {
      success: true,
      closing: {
        id: rec.id,
        cutoff_date: cutoff,
        status: rec.getString('status'),
        period_ym: rec.getString('period_ym'),
      },
    })
  },
  $apis.requireAuth(),
)

// ---------- Consulta do fechamento vigente + métricas + aceites ----------
routerAdd(
  'GET',
  '/backend/v1/period-closing/current',
  (e) => {
    var auth = e.auth
    if (!auth) return e.unauthorizedError('Autenticação obrigatória')

    // permissão: period_closing_manage || period_closing_report
    var canSee = false
    if (auth.getString('role') === 'admin') {
      canSee = true
    } else {
      try {
        var profId = auth.getString('profile_id')
        if (profId) {
          var perms = $app.findRecordsByFilter(
            'profile_permissions',
            'profile = "' +
              profId +
              '" && granted = true && module_key = "reports" && (item_key = "period_closing_manage" || item_key = "period_closing_report")',
            '',
            1,
            0,
          )
          canSee = perms.length > 0
        }
      } catch (_) {
        canSee = false
      }
    }
    if (!canSee) {
      return e.forbiddenError('Sem permissão para consultar o fechamento de período')
    }

    // fechamento vigente
    var todayIso
    try {
      var s0 = new Date().toLocaleString('en-US', { timeZone: 'America/Sao_Paulo' })
      var p0 = s0.match(/(\d+)\/(\d+)\/(\d+)/)
      var m0 = p0[1]
      var d0 = p0[2]
      var y0 = p0[3]
      if (m0.length < 2) m0 = '0' + m0
      if (d0.length < 2) d0 = '0' + d0
      todayIso = y0 + '-' + m0 + '-' + d0
    } catch (_) {
      todayIso = new Date().toISOString().substring(0, 10)
    }
    var actives = $app.findRecordsByFilter(
      'period_closings',
      'cutoff_date <= "' + todayIso + '" && status != "Reaberto"',
      '-cutoff_date',
      1,
      0,
    )
    if (actives.length === 0) {
      return e.json(200, { closing: null, operator_metrics: [], approvals: [] })
    }
    var rec = actives[0]
    var closingId = rec.id
    var cutoff = rec.getString('cutoff_date')
    var ym = cutoff.substring(0, 7)
    var periodStart = ym + '-01 00:00:00.000Z'
    var cutoffIso = cutoff + ' 00:00:00.000Z'
    // mês anterior
    var py = parseInt(ym.substring(0, 4), 10)
    var pm = parseInt(ym.substring(5, 7), 10) - 1
    if (pm < 1) {
      pm = 12
      py -= 1
    }
    var prevYm = py + '-' + (pm < 10 ? '0' + pm : pm)
    var prevStart = prevYm + '-01 00:00:00.000Z'
    var prevEnd = cutoffIso

    var operatorMetrics = []
    var operatorNames = {}
    var operatorEmails = {}
    try {
      var opsAll = $app.findRecordsByFilter('users', 'id != ""', '', 0, 0)
      for (var nI = 0; nI < opsAll.length; nI++) {
        operatorNames[opsAll[nI].id] = opsAll[nI].getString('name')
        operatorEmails[opsAll[nI].id] = opsAll[nI].getString('email')
      }
    } catch (_) {}

    var operators = {}
    function bucket(opId) {
      if (!operators[opId]) {
        operators[opId] = {
          operator: opId,
          operator_name: operatorNames[opId] || opId,
          operator_email: operatorEmails[opId] || '',
          current: {
            worked_hours: 0,
            log_hours: 0,
            project_hours: 0,
            project_count: 0,
            corrected_hours: 0,
            deleted_hours: 0,
            tickets_attended: 0,
          },
          previous: {
            worked_hours: 0,
            log_hours: 0,
            project_hours: 0,
            project_count: 0,
            corrected_hours: 0,
            deleted_hours: 0,
            tickets_attended: 0,
          },
        }
      }
      return operators[opId]
    }

    // 1. Horas trabalhadas (ciclos do operador: tickets.operator_worked_seconds, updated no período)
    try {
      var tkts = $app.findRecordsByFilter(
        'tickets',
        'operator_worked_seconds > 0 && updated >= "' +
          periodStart +
          '" && updated < "' +
          cutoffIso +
          '"',
        '',
        0,
        0,
      )
      for (var tI = 0; tI < tkts.length; tI++) {
        var t = tkts[tI]
        var opId = t.getString('operator_cycle_user') || t.getString('assigned_to')
        if (!opId) continue
        var sec = t.getInt('operator_worked_seconds') || 0
        if (sec <= 0) continue
        bucket(opId).current.worked_hours += sec / 3600
      }
    } catch (err) {
      $app.logger().error('period-closing/current tickets', 'error', String(err && err.message))
    }

    // 2. Horas de log (ticket_interactions.duration_minutes)
    try {
      var inters = $app.findRecordsByFilter(
        'ticket_interactions',
        'duration_minutes > 0 && created >= "' + periodStart + '" && created < "' + cutoffIso + '"',
        '',
        0,
        0,
      )
      for (var iI = 0; iI < inters.length; iI++) {
        var it = inters[iI]
        var author = it.getString('author')
        if (!author) continue
        var mins = it.getFloat('duration_minutes') || 0
        if (mins > 0) bucket(author).current.log_hours += mins / 60
      }
    } catch (err) {
      $app
        .logger()
        .error('period-closing/current interactions', 'error', String(err && err.message))
    }

    // 3. Horas em projetos + nº de projetos distintos
    var curProjectSet = {}
    try {
      var plogs = $app.findRecordsByFilter(
        'project_work_logs',
        'logged_at >= "' + periodStart + '" && logged_at < "' + cutoffIso + '"',
        '',
        0,
        0,
      )
      for (var pI = 0; pI < plogs.length; pI++) {
        var pl = plogs[pI]
        var u = pl.getString('user')
        if (!u) continue
        var b = bucket(u)
        b.current.project_hours += (pl.getFloat('duration_seconds') || 0) / 3600
        if (!curProjectSet[u]) curProjectSet[u] = {}
        curProjectSet[u][pl.getString('project')] = true
      }
    } catch (err) {
      $app
        .logger()
        .error('period-closing/current project logs', 'error', String(err && err.message))
    }
    for (var ck in curProjectSet) {
      if (curProjectSet.hasOwnProperty(ck)) {
        var cnt = 0
        for (var pid in curProjectSet[ck]) {
          if (curProjectSet[ck].hasOwnProperty(pid)) cnt++
        }
        bucket(ck).current.project_count = cnt
      }
    }

    // 3b. Chamados atendidos no período (resolution_date dentro do período)
    try {
      var attTkts = $app.findRecordsByFilter(
        'tickets',
        'resolution_date != "" && resolution_date >= "' +
          periodStart +
          '" && resolution_date < "' +
          cutoffIso +
          '"',
        '',
        0,
        0,
      )
      for (var atI = 0; atI < attTkts.length; atI++) {
        var atT = attTkts[atI]
        var atOp = atT.getString('operator_cycle_user') || atT.getString('assigned_to')
        if (!atOp) continue
        bucket(atOp).current.tickets_attended += 1
      }
    } catch (err) {
      $app.logger().error('period-closing/current attended', 'error', String(err && err.message))
    }

    // 4. Horas corrigidas/excluídas pela qualidade (audit_logs)
    try {
      var audits = $app.findRecordsByFilter(
        'audit_logs',
        'created >= "' + periodStart + '" && created < "' + cutoffIso + '"',
        '',
        0,
        0,
      )
      for (var aI = 0; aI < audits.length; aI++) {
        var au = audits[aI]
        var action = String(au.getString('action') || '')
        var isCorrection = false
        var isDeletion = false
        if (
          action.indexOf('horas trabalhadas') !== -1 ||
          action.indexOf('horas de acompanhamento') !== -1
        )
          isCorrection = true
        if (
          action.indexOf('Exclusão') !== -1 &&
          (action.indexOf('interação') !== -1 || action.indexOf('horas') !== -1)
        )
          isDeletion = true
        if (!isCorrection && !isDeletion) continue

        var meta = null
        try {
          var rawNew = au.get('new_values')
          if (rawNew !== undefined && rawNew !== null && rawNew !== '') {
            meta = typeof rawNew === 'object' ? rawNew : JSON.parse(String(rawNew))
          }
        } catch (_) {
          meta = null
        }
        var oldMeta = null
        try {
          var rawOld = au.get('old_values')
          if (rawOld !== undefined && rawOld !== null && rawOld !== '') {
            oldMeta = typeof rawOld === 'object' ? rawOld : JSON.parse(String(rawOld))
          }
        } catch (_) {
          oldMeta = null
        }

        // resolve o operador dono da hora
        var targetOp = ''
        var entityId = au.getString('entity_id')
        if (action.indexOf('horas trabalhadas') !== -1 && entityId) {
          try {
            var tk = $app.findRecordById('tickets', entityId)
            targetOp = tk.getString('operator_cycle_user') || tk.getString('assigned_to')
          } catch (_) {
            targetOp = ''
          }
        } else if (entityId) {
          try {
            var inter = $app.findRecordById('ticket_interactions', entityId)
            targetOp = inter.getString('author')
          } catch (_) {
            targetOp = ''
          }
        }
        if (!targetOp) targetOp = au.getString('user') || ''
        if (!targetOp) continue

        var deltaHours = 0
        var oldDur = Number((oldMeta && oldMeta.duration_minutes) || 0)
        var newDur = Number((meta && meta.duration_minutes) || 0)
        var oldSec = Number((oldMeta && oldMeta.operator_worked_seconds) || 0)
        var newSec = Number((meta && meta.operator_worked_seconds) || 0)
        if (oldDur || newDur) deltaHours = Math.abs(newDur - oldDur) / 60
        else if (oldSec || newSec) deltaHours = Math.abs(newSec - oldSec) / 3600

        var b2 = bucket(targetOp)
        if (isDeletion) b2.current.deleted_hours += deltaHours
        else b2.current.corrected_hours += deltaHours
      }
    } catch (err) {
      $app.logger().error('period-closing/current audit', 'error', String(err && err.message))
    }

    // 5. Período anterior (comparativo)
    try {
      var prevTkts = $app.findRecordsByFilter(
        'tickets',
        'operator_worked_seconds > 0 && updated >= "' +
          prevStart +
          '" && updated < "' +
          prevEnd +
          '"',
        '',
        0,
        0,
      )
      for (var ptI = 0; ptI < prevTkts.length; ptI++) {
        var ptk = prevTkts[ptI]
        var popId = ptk.getString('operator_cycle_user') || ptk.getString('assigned_to')
        if (!popId) continue
        var pSec = ptk.getInt('operator_worked_seconds') || 0
        if (pSec > 0) bucket(popId).previous.worked_hours += pSec / 3600
      }

      var prevInters = $app.findRecordsByFilter(
        'ticket_interactions',
        'duration_minutes > 0 && created >= "' + prevStart + '" && created < "' + prevEnd + '"',
        '',
        0,
        0,
      )
      for (var piI = 0; piI < prevInters.length; piI++) {
        var pit = prevInters[piI]
        var pAuthor = pit.getString('author')
        if (!pAuthor) continue
        var pMins = pit.getFloat('duration_minutes') || 0
        if (pMins > 0) bucket(pAuthor).previous.log_hours += pMins / 60
      }

      var prevProj = $app.findRecordsByFilter(
        'project_work_logs',
        'logged_at >= "' + prevStart + '" && logged_at < "' + prevEnd + '"',
        '',
        0,
        0,
      )
      var prevProjSet = {}
      for (var pjI = 0; pjI < prevProj.length; pjI++) {
        var ppl = prevProj[pjI]
        var pu = ppl.getString('user')
        if (!pu) continue
        bucket(pu).previous.project_hours += (ppl.getFloat('duration_seconds') || 0) / 3600
        if (!prevProjSet[pu]) prevProjSet[pu] = {}
        prevProjSet[pu][ppl.getString('project')] = true
      }
      for (var pk in prevProjSet) {
        if (prevProjSet.hasOwnProperty(pk)) {
          var c2 = 0
          for (var p2 in prevProjSet[pk]) {
            if (prevProjSet[pk].hasOwnProperty(p2)) c2++
          }
          bucket(pk).previous.project_count = c2
        }
      }
      // Chamados atendidos no período anterior
      try {
        var pAtt = $app.findRecordsByFilter(
          'tickets',
          'resolution_date != "" && resolution_date >= "' +
            prevStart +
            '" && resolution_date < "' +
            prevEnd +
            '"',
          '',
          0,
          0,
        )
        for (var paI = 0; paI < pAtt.length; paI++) {
          var paT = pAtt[paI]
          var paOp = paT.getString('operator_cycle_user') || paT.getString('assigned_to')
          if (!paOp) continue
          bucket(paOp).previous.tickets_attended += 1
        }
      } catch (attErr) {
        $app
          .logger()
          .error(
            'period-closing/current previous attended',
            'error',
            String(attErr && attErr.message),
          )
      }
    } catch (err) {
      $app.logger().error('period-closing/current previous', 'error', String(err && err.message))
    }

    for (var fin in operators) {
      if (operators.hasOwnProperty(fin)) {
        operatorMetrics.push(operators[fin])
      }
    }
    operatorMetrics.sort(function (x, y) {
      return y.current.worked_hours - x.current.worked_hours
    })

    // aceites existentes
    var approvals = []
    try {
      var apRows = $app.findRecordsByFilter(
        'period_closing_approvals',
        'closing = "' + closingId + '"',
        '-approved_at',
        0,
        0,
      )
      for (var apI = 0; apI < apRows.length; apI++) {
        var ar = apRows[apI]
        approvals.push({
          id: ar.id,
          operator: ar.getString('operator'),
          operator_name:
            ar.getString('operator_name') ||
            operatorNames[ar.getString('operator')] ||
            ar.getString('operator'),
          approved: ar.getBool('approved'),
          approved_by: ar.getString('approved_by'),
          approved_by_name: ar.getString('approved_by_name'),
          approved_at: ar.getString('approved_at'),
          notes: ar.getString('notes'),
        })
      }
    } catch (_) {}

    return e.json(200, {
      closing: {
        id: rec.id,
        cutoff_date: cutoff,
        status: rec.getString('status'),
        period_ym: rec.getString('period_ym'),
        started_by_name: rec.getString('started_by_name'),
        started_at: rec.getString('started_at'),
        accepted_by_name: rec.getString('accepted_by_name'),
        accepted_at: rec.getString('accepted_at'),
        reopened_by_name: rec.getString('reopened_by_name'),
        reopened_at: rec.getString('reopened_at'),
        required_operators: (() => {
          try {
            var raw = rec.get('required_operators')
            if (raw === undefined || raw === null || raw === '') return []
            if (typeof raw === 'object') return raw
            return JSON.parse(String(raw))
          } catch (_) {
            return []
          }
        })(),
      },
      operator_metrics: operatorMetrics,
      approvals: approvals,
    })
  },
  $apis.requireAuth(),
)

// ---------- Histórico de fechamentos ----------
routerAdd(
  'GET',
  '/backend/v1/period-closing/list',
  (e) => {
    var auth = e.auth
    if (!auth) return e.unauthorizedError('Autenticação obrigatória')
    var canSee = false
    if (auth.getString('role') === 'admin') {
      canSee = true
    } else {
      try {
        var profId = auth.getString('profile_id')
        if (profId) {
          var perms = $app.findRecordsByFilter(
            'profile_permissions',
            'profile = "' +
              profId +
              '" && granted = true && module_key = "reports" && (item_key = "period_closing_manage" || item_key = "period_closing_report")',
            '',
            1,
            0,
          )
          canSee = perms.length > 0
        }
      } catch (_) {
        canSee = false
      }
    }
    if (!canSee) return e.forbiddenError('Sem permissão para consultar fechamentos')
    var rows = $app.findRecordsByFilter('period_closings', 'id != ""', '-cutoff_date', 100, 0)
    var out = []
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i]
      out.push({
        id: r.id,
        cutoff_date: r.getString('cutoff_date'),
        status: r.getString('status'),
        period_ym: r.getString('period_ym'),
        started_by_name: r.getString('started_by_name'),
        started_at: r.getString('started_at'),
        accepted_at: r.getString('accepted_at'),
      })
    }
    return e.json(200, { closings: out })
  },
  $apis.requireAuth(),
)

// ---------- Reabertura: só quando NENHUM aceite da qualidade foi dado ----------
routerAdd(
  'POST',
  '/backend/v1/period-closing/{id}/reopen',
  (e) => {
    var auth = e.auth
    if (!auth) return e.unauthorizedError('Autenticação obrigatória')
    var canManage = false
    if (auth.getString('role') === 'admin') {
      canManage = true
    } else {
      try {
        var profId = auth.getString('profile_id')
        if (profId) {
          var perms = $app.findRecordsByFilter(
            'profile_permissions',
            'profile = "' +
              profId +
              '" && granted = true && module_key = "reports" && item_key = "period_closing_manage"',
            '',
            1,
            0,
          )
          canManage = perms.length > 0
        }
      } catch (_) {
        canManage = false
      }
    }
    if (!canManage) return e.forbiddenError('Sem permissão para reabrir o fechamento de período')

    var id = e.request.pathValue('id')
    var rec
    try {
      rec = $app.findRecordById('period_closings', id)
    } catch (_) {
      return e.notFoundError('Fechamento não encontrado')
    }
    if (rec.getString('status') === 'Aceito') {
      return e.json(409, {
        error:
          'O aceite da qualidade já foi dado — este período está fechado definitivamente e não pode ser reaberto.',
      })
    }
    var approvals = $app.findRecordsByFilter(
      'period_closing_approvals',
      'closing = "' + id + '" && approved = true',
      '',
      1,
      0,
    )
    if (approvals.length > 0) {
      return e.json(409, {
        error: 'Já há aceite da qualidade neste fechamento — a reabertura não é mais permitida.',
      })
    }
    rec.set('status', 'Reaberto')
    rec.set('reopened_by', auth.id)
    rec.set('reopened_by_name', auth.getString('name'))
    rec.set('reopened_at', new Date().toISOString())
    try {
      $app.save(rec)
    } catch (err) {
      return e.json(500, { error: 'Erro ao reabrir o fechamento: ' + (err && err.message) })
    }

    // ---- E-mail: fechamento REABERTO — mesmos responsáveis do disparo -----
    try {
      var mailBaseUrl2 = 'https://logos-itsm.deltime.com.br'
      var mgmtUrl2 = mailBaseUrl2 + '/reports/fechamento-periodo'
      var alertKey2 = 'period_closing_reopened'
      var actorId2 = auth.id
      var actorEmail2 = String(auth.getString('email') || '')
        .trim()
        .toLowerCase()
      var cutoff2 = rec.getString('cutoff_date')
      var reopenedAt = String(rec.getString('reopened_at') || new Date().toISOString())

      function pcEsc2(v) {
        return String(v == null ? '' : v)
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;')
      }

      var recipients2 = []
      var seenEmails2 = {}
      function pcAddRecipient2(recUser) {
        if (!recUser) return
        try {
          if (!recUser.getBool('active')) return
        } catch (_) {
          return
        }
        if (recUser.id === actorId2) return
        var em = String(recUser.getString('email') || '')
          .trim()
          .toLowerCase()
        if (!em || em.indexOf('@') < 1 || em === actorEmail2) return
        if (seenEmails2[em]) return
        seenEmails2[em] = true
        recipients2.push({ email: em, name: String(recUser.getString('name') || 'Usuário') })
      }

      try {
        var coreUsers2 = $app.findRecordsByFilter(
          'users',
          'active = true && (role = "admin" || role = "gestor")',
          '',
          0,
          0,
        )
        for (var cu2 = 0; cu2 < coreUsers2.length; cu2++) pcAddRecipient2(coreUsers2[cu2])
      } catch (errCore2) {
        console.error(
          '[PERIOD_CLOSING_MAIL] falha ao resolver admin/gestor (reabertura): ' +
            String(errCore2 && errCore2.message),
        )
      }

      try {
        var profRows2 = $app.findRecordsByFilter(
          'profiles',
          'name = "Qualidade" || name = "Gestão & Supervisão"',
          '',
          0,
          0,
        )
        var profFilter2 = ''
        for (var pr2 = 0; pr2 < profRows2.length; pr2++) {
          var pid2 = String(profRows2[pr2].id).replace(/"/g, '\\"')
          profFilter2 = profFilter2 + (profFilter2 ? ' || ' : '') + 'profile_id = "' + pid2 + '"'
        }
        if (profFilter2) {
          var profUsers2 = $app.findRecordsByFilter(
            'users',
            'active = true && (' + profFilter2 + ')',
            '',
            0,
            0,
          )
          for (var pu2 = 0; pu2 < profUsers2.length; pu2++) pcAddRecipient2(profUsers2[pu2])
        }
      } catch (errProf2) {
        console.error(
          '[PERIOD_CLOSING_MAIL] falha ao resolver perfis (reabertura): ' +
            String(errProf2 && errProf2.message),
        )
      }

      console.log(
        '[PERIOD_CLOSING_MAIL] reabertura corte=' +
          cutoff2 +
          ' | destinatários elegíveis=' +
          recipients2.length,
      )

      function pcAlreadySent2(refId, recipient) {
        try {
          var dup2 = $app.findFirstRecordByFilter(
            'email_sent_logs',
            'alert_key = "' +
              alertKey2 +
              '" && reference_id = "' +
              String(refId).replace(/"/g, '\\"') +
              '" && recipient = "' +
              String(recipient).replace(/"/g, '\\"') +
              '"',
          )
          return !!dup2
        } catch (_) {
          return false
        }
      }

      function pcLogSent2(refId, recipient, subject) {
        try {
          var logCol2 = $app.findCollectionByNameOrId('email_sent_logs')
          var log2 = new Record(logCol2)
          log2.set('alert_key', alertKey2)
          log2.set('reference_id', String(refId))
          log2.set('recipient', String(recipient).trim().toLowerCase())
          log2.set('sent_at', new Date().toISOString().replace('T', ' '))
          log2.set('subject', subject || '')
          log2.set('meta', JSON.stringify({ transport: 'skip_cloud' }))
          $app.save(log2)
        } catch (errLog2) {
          console.warn(
            '[PERIOD_CLOSING_MAIL] falha ao salvar email_sent_logs (reabertura): ' +
              String(errLog2 && errLog2.message),
          )
        }
      }

      var senderAddress2 = 'noreply@mail.goskip.dev'
      var senderName2 = 'Lógos AITSM'
      try {
        var stCfg2 = $app.settings
        if (typeof stCfg2 === 'function') stCfg2 = stCfg2()
        if (stCfg2 && stCfg2.meta && stCfg2.meta.senderAddress)
          senderAddress2 = stCfg2.meta.senderAddress
        if (stCfg2 && stCfg2.meta && stCfg2.meta.senderName) senderName2 = stCfg2.meta.senderName
      } catch (_) {}

      var subject2 = 'Lógos AITSM — Fechamento de Período REABERTO (corte ' + cutoff2 + ')'
      var htmlContent2 =
        '<!DOCTYPE html><html><head><meta charset="UTF-8"></head>' +
        '<body style="margin:0;padding:24px;font-family:Arial,sans-serif;background-color:#f1f5f9;color:#0f172a;">' +
        '<table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" style="max-width:600px;margin:0 auto;background:#ffffff;border-radius:10px;overflow:hidden;">' +
        '<tr><td style="padding:28px 36px;background-color:#17181C;border-bottom:4px solid #D97706;"><span style="font-size:22px;font-weight:900;color:#FCD34D;letter-spacing:0.5px;text-transform:uppercase;">Lógos AITSM</span>' +
        '<p style="margin:6px 0 0 0;font-size:13px;color:#e2e8f0;">Fechamento de Período</p></td></tr>' +
        '<tr><td style="padding:36px;line-height:1.7;font-size:15px;color:#1e293b;">' +
        '<p style="margin:0 0 14px 0;">Olá,</p>' +
        '<p style="margin:0 0 14px 0;">O <strong>fechamento de período</strong> com data de corte <strong>' +
        pcEsc2(cutoff2) +
        '</strong> foi <strong>REABERTO</strong> por <strong>' +
        pcEsc2(auth.getString('name') || 'um responsável') +
        '</strong>.</p>' +
        '<div style="margin:0 0 14px 0;padding:14px 18px;background-color:#fffbeb;border-left:3px solid #D97706;border-radius:6px;">' +
        '<p style="margin:0;font-size:14px;">Os lançamentos em datas do período voltam a ser permitidos. Novo disparo e novo aceite da qualidade serão necessários para concluir o fechamento.</p></div>' +
        '<p style="margin:0;">Acesse a página de gestão para acompanhar o fechamento.</p>' +
        '</td></tr>' +
        '<tr><td style="padding:0 36px 32px 36px;"><a href="' +
        mgmtUrl2 +
        '" target="_blank" style="font-size:15px;font-family:Arial,sans-serif;color:#ffffff;text-decoration:none;padding:12px 26px;border-radius:6px;display:inline-block;font-weight:600;background-color:#D97706;">Abrir gestão do fechamento</a></td></tr>' +
        '<tr><td style="padding:22px 36px;background-color:#f1f5f9;font-size:12px;color:#64748b;text-align:center;">Lógos AITSM • Central de Serviços Inteligente</td></tr>' +
        '</table></body></html>'
      var textContent2 =
        'Fechamento de Período REABERTO (corte ' +
        cutoff2 +
        ')\n\n' +
        'Reaberto por: ' +
        (auth.getString('name') || '') +
        '\n' +
        'Lançamentos do período voltam a ser permitidos.\n' +
        'Gestão do fechamento: ' +
        mgmtUrl2 +
        '\n\n' +
        '— Lógos AITSM (e-mail automático, não responda)'

      for (var mi2 = 0; mi2 < recipients2.length; mi2++) {
        var dest2 = recipients2[mi2]
        var refId2 = rec.id + ':' + reopenedAt
        if (pcAlreadySent2(refId2, dest2.email)) {
          console.log('[PERIOD_CLOSING_MAIL] reabertura já notificada — pulado: ' + dest2.email)
          continue
        }
        try {
          var msg2 = new MailerMessage({
            from: { address: senderAddress2, name: senderName2 },
            to: [{ address: dest2.email }],
            subject: subject2,
            html: htmlContent2,
            text: textContent2,
          })
          $app.newMailClient().send(msg2)
          pcLogSent2(refId2, dest2.email, subject2)
          console.log(
            '[PERIOD_CLOSING_MAIL] e-mail de reabertura enviado | destinatário=' + dest2.email,
          )
        } catch (errSend2) {
          console.error(
            '[PERIOD_CLOSING_MAIL] FALHA no envio (reabertura) | destinatário=' +
              dest2.email +
              ' | motivo: ' +
              String(errSend2 && errSend2.message),
          )
        }
      }
    } catch (errMail2) {
      console.error(
        '[PERIOD_CLOSING_MAIL] falha inesperada no e-mail de reabertura: ' +
          String(errMail2 && errMail2.message),
      )
    }
    return e.json(200, { success: true, closing: { id: rec.id, status: rec.getString('status') } })
  },
  $apis.requireAuth(),
)

// ---------- Aceite da qualidade por operador ----------
routerAdd(
  'POST',
  '/backend/v1/period-closing/{id}/approve-operator',
  (e) => {
    var auth = e.auth
    if (!auth) return e.unauthorizedError('Autenticação obrigatória')
    var canApprove = false
    if (auth.getString('role') === 'admin') {
      canApprove = true
    } else {
      try {
        var profId = auth.getString('profile_id')
        if (profId) {
          var perms = $app.findRecordsByFilter(
            'profile_permissions',
            'profile = "' +
              profId +
              '" && granted = true && module_key = "reports" && item_key = "period_closing_approve"',
            '',
            1,
            0,
          )
          canApprove = perms.length > 0
        }
      } catch (_) {
        canApprove = false
      }
    }
    if (!canApprove) return e.forbiddenError('Sem permissão para dar o aceite da qualidade')

    var id = e.request.pathValue('id')
    var rec
    try {
      rec = $app.findRecordById('period_closings', id)
    } catch (_) {
      return e.notFoundError('Fechamento não encontrado')
    }
    if (rec.getString('status') === 'Aceito') {
      return e.json(409, { error: 'O aceite do período já foi dado — não é possível alterá-lo.' })
    }
    var body = e.requestInfo().body || {}
    var operatorId = String(body.operator || '').trim()
    var approved = body.approved !== false
    if (!operatorId) return e.badRequestError('Informe o operador')

    // resolve nome/e-mail do operador
    var opName = ''
    var opEmail = ''
    try {
      var opRec = $app.findRecordById('users', operatorId)
      opName = opRec.getString('name')
      opEmail = opRec.getString('email')
    } catch (_) {}

    var existing = null
    try {
      existing = $app.findFirstRecordByFilter(
        'period_closing_approvals',
        'closing = "' + id + '" && operator = "' + operatorId + '"',
      )
    } catch (_) {
      existing = null
    }

    var approvalRec
    var col = $app.findCollectionByNameOrId('period_closing_approvals')
    if (existing) {
      approvalRec = existing
    } else {
      approvalRec = new Record(col)
      approvalRec.set('closing', id)
      approvalRec.set('operator', operatorId)
      approvalRec.set('operator_name', opName)
      approvalRec.set('operator_email', opEmail)
    }
    approvalRec.set('operator_name', opName)
    approvalRec.set('operator_email', opEmail)
    approvalRec.set('approved', !!approved)
    approvalRec.set('approved_by', auth.id)
    approvalRec.set('approved_by_name', auth.getString('name'))
    approvalRec.set('approved_at', new Date().toISOString())
    approvalRec.set('notes', String(body.notes || ''))
    try {
      $app.save(approvalRec)
    } catch (err) {
      return e.json(500, { error: 'Erro ao registrar o aceite: ' + (err && err.message) })
    }

    // ---- E-mail: ACEITE da qualidade — operador avisado que o relatório
    // individual dele está/será disponível no Portal Colaborador -----------
    if (approved && opEmail && String(opEmail).indexOf('@') > 0) {
      try {
        var mailBaseUrl3 = 'https://logos-itsm.deltime.com.br'
        var portalUrl3 = mailBaseUrl3 + '/portal/colaborador'
        var alertKey3 = 'period_closing_operator_approved'
        var cutoff3 = rec.getString('cutoff_date')
        var refId3 = id + ':' + operatorId
        var closingAccepted3 = rec.getString('status') === 'Aceito'

        function pcEsc3(v) {
          return String(v == null ? '' : v)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
        }

        function pcAlreadySent3(refId, recipient) {
          try {
            var dup3 = $app.findFirstRecordByFilter(
              'email_sent_logs',
              'alert_key = "' +
                alertKey3 +
                '" && reference_id = "' +
                String(refId).replace(/"/g, '\\"') +
                '" && recipient = "' +
                String(recipient).replace(/"/g, '\\"') +
                '"',
            )
            return !!dup3
          } catch (_) {
            return false
          }
        }

        function pcLogSent3(refId, recipient, subject) {
          try {
            var logCol3 = $app.findCollectionByNameOrId('email_sent_logs')
            var log3 = new Record(logCol3)
            log3.set('alert_key', alertKey3)
            log3.set('reference_id', String(refId))
            log3.set('recipient', String(recipient).trim().toLowerCase())
            log3.set('sent_at', new Date().toISOString().replace('T', ' '))
            log3.set('subject', subject || '')
            log3.set('meta', JSON.stringify({ transport: 'skip_cloud' }))
            $app.save(log3)
          } catch (errLog3) {
            console.warn(
              '[PERIOD_CLOSING_MAIL] falha ao salvar email_sent_logs (aceite): ' +
                String(errLog3 && errLog3.message),
            )
          }
        }

        var opEmailClean = String(opEmail).trim().toLowerCase()
        if (pcAlreadySent3(refId3, opEmailClean)) {
          console.log(
            '[PERIOD_CLOSING_MAIL] aceite já notificado — pulado: ' +
              opEmailClean +
              ' (corte ' +
              cutoff3 +
              ')',
          )
        } else {
          var senderAddress3 = 'noreply@mail.goskip.dev'
          var senderName3 = 'Lógos AITSM'
          try {
            var stCfg3 = $app.settings
            if (typeof stCfg3 === 'function') stCfg3 = stCfg3()
            if (stCfg3 && stCfg3.meta && stCfg3.meta.senderAddress)
              senderAddress3 = stCfg3.meta.senderAddress
            if (stCfg3 && stCfg3.meta && stCfg3.meta.senderName)
              senderName3 = stCfg3.meta.senderName
          } catch (_) {}

          var subject3 =
            'Lógos AITSM — Aceite da qualidade registrado: seu relatório do período (corte ' +
            cutoff3 +
            ')'
          var availabilityLine = closingAccepted3
            ? 'O seu relatório individual <strong>já está disponível</strong> no Portal do Colaborador para leitura e download.'
            : 'O seu relatório individual será disponibilizado no Portal do Colaborador assim que o aceite do período for concluído pela qualidade.'
          var htmlContent3 =
            '<!DOCTYPE html><html><head><meta charset="UTF-8"></head>' +
            '<body style="margin:0;padding:24px;font-family:Arial,sans-serif;background-color:#f1f5f9;color:#0f172a;">' +
            '<table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" style="max-width:600px;margin:0 auto;background:#ffffff;border-radius:10px;overflow:hidden;">' +
            '<tr><td style="padding:28px 36px;background-color:#17181C;border-bottom:4px solid #D97706;"><span style="font-size:22px;font-weight:900;color:#FCD34D;letter-spacing:0.5px;text-transform:uppercase;">Lógos AITSM</span>' +
            '<p style="margin:6px 0 0 0;font-size:13px;color:#e2e8f0;">Fechamento de Período</p></td></tr>' +
            '<tr><td style="padding:36px;line-height:1.7;font-size:15px;color:#1e293b;">' +
            '<p style="margin:0 0 14px 0;">Olá <strong>' +
            pcEsc3(opName || 'Colaborador') +
            '</strong>,</p>' +
            '<p style="margin:0 0 14px 0;">A qualidade registrou o <strong>aceite do seu relatório individual</strong> do período com data de corte <strong>' +
            pcEsc3(cutoff3) +
            '</strong>' +
            (auth.getString('name')
              ? ' (registrado por ' + pcEsc3(auth.getString('name')) + ')'
              : '') +
            '.</p>' +
            '<div style="margin:0 0 14px 0;padding:14px 18px;background-color:#fffbeb;border-left:3px solid #D97706;border-radius:6px;">' +
            '<p style="margin:0;font-size:14px;">' +
            availabilityLine +
            '</p></div>' +
            '</td></tr>' +
            '<tr><td style="padding:0 36px 32px 36px;"><a href="' +
            portalUrl3 +
            '" target="_blank" style="font-size:15px;font-family:Arial,sans-serif;color:#ffffff;text-decoration:none;padding:12px 26px;border-radius:6px;display:inline-block;font-weight:600;background-color:#D97706;">Abrir Portal do Colaborador</a></td></tr>' +
            '<tr><td style="padding:22px 36px;background-color:#f1f5f9;font-size:12px;color:#64748b;text-align:center;">Lógos AITSM • Central de Serviços Inteligente</td></tr>' +
            '</table></body></html>'
          var textContent3 =
            'Olá ' +
            (opName || 'Colaborador') +
            ',\n\n' +
            'A qualidade registrou o aceite do seu relatório individual do período (corte ' +
            cutoff3 +
            ').\n' +
            (closingAccepted3
              ? 'O relatório já está disponível no Portal do Colaborador para leitura e download.\n'
              : 'O relatório será disponibilizado no Portal do Colaborador assim que o aceite do período for concluído.\n') +
            'Portal: ' +
            portalUrl3 +
            '\n\n' +
            '— Lógos AITSM (e-mail automático, não responda)'

          try {
            var msg3 = new MailerMessage({
              from: { address: senderAddress3, name: senderName3 },
              to: [{ address: opEmailClean }],
              subject: subject3,
              html: htmlContent3,
              text: textContent3,
            })
            $app.newMailClient().send(msg3)
            pcLogSent3(refId3, opEmailClean, subject3)
            console.log(
              '[PERIOD_CLOSING_MAIL] e-mail de aceite enviado | destinatário=' +
                opEmailClean +
                ' | corte=' +
                cutoff3,
            )
          } catch (errSend3) {
            console.error(
              '[PERIOD_CLOSING_MAIL] FALHA no envio (aceite) | destinatário=' +
                opEmailClean +
                ' | motivo: ' +
                String(errSend3 && errSend3.message),
            )
          }
        }
      } catch (errMail3) {
        console.error(
          '[PERIOD_CLOSING_MAIL] falha inesperada no e-mail de aceite: ' +
            String(errMail3 && errMail3.message),
        )
      }
    }

    // Aceite do período: quando TODOS os operadores requeridos estiverem OK,
    // o período fecha de vez (reabertura deixa de ser permitida).
    var closingStatus = rec.getString('status')
    if (approved) {
      var allOk = true
      var required = []
      try {
        var rawReq = rec.get('required_operators')
        if (rawReq !== undefined && rawReq !== null && rawReq !== '') {
          required = typeof rawReq === 'object' ? rawReq : JSON.parse(String(rawReq))
        }
      } catch (_) {
        required = []
      }
      var approvedSet = {}
      var apRows = $app.findRecordsByFilter(
        'period_closing_approvals',
        'closing = "' + id + '" && approved = true',
        '',
        0,
        0,
      )
      for (var ai = 0; ai < apRows.length; ai++) {
        approvedSet[apRows[ai].getString('operator')] = true
      }
      var hasAny = false
      for (var ri = 0; ri < required.length; ri++) {
        var rid = String(required[ri] || '')
        if (!rid) continue
        hasAny = true
        if (!approvedSet[rid]) {
          allOk = false
          break
        }
      }
      if (hasAny && allOk) {
        rec.set('status', 'Aceito')
        rec.set('accepted_by', auth.id)
        rec.set('accepted_by_name', auth.getString('name'))
        rec.set('accepted_at', new Date().toISOString())
        try {
          $app.save(rec)
          closingStatus = 'Aceito'
        } catch (err) {
          return e.json(500, { error: 'Erro ao fechar o período: ' + (err && err.message) })
        }
      }
    }
    return e.json(200, {
      success: true,
      approval: {
        id: approvalRec.id,
        operator: operatorId,
        operator_name: opName,
        approved: !!approved,
        approved_by_name: auth.getString('name'),
        approved_at: approvalRec.getString('approved_at'),
        notes: approvalRec.getString('notes'),
      },
      closing_status: closingStatus,
    })
  },
  $apis.requireAuth(),
)

// ---------- Portal Colaborador: relatório individual pós-aceite ----------
routerAdd(
  'GET',
  '/backend/v1/period-closing/my-report',
  (e) => {
    var auth = e.auth
    if (!auth) return e.unauthorizedError('Autenticação obrigatória')
    var operatorId = auth.id
    var approvedRows = $app.findRecordsByFilter(
      'period_closing_approvals',
      'operator = "' + operatorId + '" && approved = true',
      '-approved_at',
      1,
      0,
    )
    if (approvedRows.length === 0) {
      return e.json(200, { report: null })
    }
    var rec
    try {
      rec = $app.findRecordById('period_closings', approvedRows[0].getString('closing'))
    } catch (_) {
      return e.json(200, { report: null })
    }
    if (rec.getString('status') !== 'Aceito') {
      return e.json(200, { report: null })
    }
    var cutoff = rec.getString('cutoff_date')
    var ym = cutoff.substring(0, 7)
    var periodStart = ym + '-01 00:00:00.000Z'
    var cutoffIso = cutoff + ' 00:00:00.000Z'
    var py = parseInt(ym.substring(0, 4), 10)
    var pm = parseInt(ym.substring(5, 7), 10) - 1
    if (pm < 1) {
      pm = 12
      py -= 1
    }
    var prevYm = py + '-' + (pm < 10 ? '0' + pm : pm)
    var prevStart = prevYm + '-01 00:00:00.000Z'

    var myMetrics = {
      operator: operatorId,
      operator_name: auth.getString('name'),
      operator_email: auth.getString('email'),
      current: {
        worked_hours: 0,
        log_hours: 0,
        project_hours: 0,
        project_count: 0,
        corrected_hours: 0,
        deleted_hours: 0,
        tickets_attended: 0,
      },
      previous: {
        worked_hours: 0,
        log_hours: 0,
        project_hours: 0,
        project_count: 0,
        corrected_hours: 0,
        deleted_hours: 0,
        tickets_attended: 0,
      },
    }

    // Horas trabalhadas (ciclos)
    try {
      var tkts = $app.findRecordsByFilter(
        'tickets',
        'operator_worked_seconds > 0 && updated >= "' +
          periodStart +
          '" && updated < "' +
          cutoffIso +
          '" && operator_cycle_user = "' +
          operatorId +
          '"',
        '',
        0,
        0,
      )
      var sumWorked = 0
      for (var tI = 0; tI < tkts.length; tI++) {
        sumWorked += tkts[tI].getInt('operator_worked_seconds') || 0
      }
      var tkts2 = $app.findRecordsByFilter(
        'tickets',
        'operator_worked_seconds > 0 && updated >= "' +
          periodStart +
          '" && updated < "' +
          cutoffIso +
          '" && assigned_to = "' +
          operatorId +
          '" && (operator_cycle_user = "" || operator_cycle_user = null)',
        '',
        0,
        0,
      )
      for (var tJ = 0; tJ < tkts2.length; tJ++) {
        sumWorked += tkts2[tJ].getInt('operator_worked_seconds') || 0
      }
      myMetrics.current.worked_hours = sumWorked / 3600
    } catch (err) {
      $app.logger().error('period-closing/my-report tickets', 'error', String(err && err.message))
    }

    // Horas de log
    try {
      var inters = $app.findRecordsByFilter(
        'ticket_interactions',
        'duration_minutes > 0 && created >= "' +
          periodStart +
          '" && created < "' +
          cutoffIso +
          '" && author = "' +
          operatorId +
          '"',
        '',
        0,
        0,
      )
      var sumLog = 0
      for (var iI = 0; iI < inters.length; iI++) {
        sumLog += inters[iI].getFloat('duration_minutes') || 0
      }
      myMetrics.current.log_hours = sumLog / 60
    } catch (err) {
      $app
        .logger()
        .error('period-closing/my-report interactions', 'error', String(err && err.message))
    }

    // Projetos: horas + contagem distinta
    try {
      var plogs = $app.findRecordsByFilter(
        'project_work_logs',
        'logged_at >= "' +
          periodStart +
          '" && logged_at < "' +
          cutoffIso +
          '" && user = "' +
          operatorId +
          '"',
        '',
        0,
        0,
      )
      var projSet = {}
      var sumProj = 0
      for (var pI = 0; pI < plogs.length; pI++) {
        var pl = plogs[pI]
        sumProj += pl.getFloat('duration_seconds') || 0
        projSet[pl.getString('project')] = true
      }
      var cnt = 0
      for (var pk in projSet) {
        if (projSet.hasOwnProperty(pk)) cnt++
      }
      myMetrics.current.project_hours = sumProj / 3600
      myMetrics.current.project_count = cnt
    } catch (err) {
      $app
        .logger()
        .error('period-closing/my-report project logs', 'error', String(err && err.message))
    }

    // Correções/exclusões da qualidade que tocaram horas deste operador
    try {
      var audits = $app.findRecordsByFilter(
        'audit_logs',
        'created >= "' + periodStart + '" && created < "' + cutoffIso + '"',
        '',
        0,
        0,
      )
      for (var aI = 0; aI < audits.length; aI++) {
        var au = audits[aI]
        var action = String(au.getString('action') || '')
        var isCorrection = false
        var isDeletion = false
        if (
          action.indexOf('horas trabalhadas') !== -1 ||
          action.indexOf('horas de acompanhamento') !== -1
        )
          isCorrection = true
        if (
          action.indexOf('Exclusão') !== -1 &&
          (action.indexOf('interação') !== -1 || action.indexOf('horas') !== -1)
        )
          isDeletion = true
        if (!isCorrection && !isDeletion) continue

        var targetOp = ''
        var entityId = au.getString('entity_id')
        if (action.indexOf('horas trabalhadas') !== -1 && entityId) {
          try {
            var tk = $app.findRecordById('tickets', entityId)
            targetOp = tk.getString('operator_cycle_user') || tk.getString('assigned_to')
          } catch (_) {
            targetOp = ''
          }
        } else if (entityId) {
          try {
            var inter = $app.findRecordById('ticket_interactions', entityId)
            targetOp = inter.getString('author')
          } catch (_) {
            targetOp = ''
          }
        }
        if (!targetOp || targetOp !== operatorId) continue

        var meta = null
        var oldMeta = null
        try {
          var rawNew = au.get('new_values')
          if (rawNew !== undefined && rawNew !== null && rawNew !== '') {
            meta = typeof rawNew === 'object' ? rawNew : JSON.parse(String(rawNew))
          }
          var rawOld = au.get('old_values')
          if (rawOld !== undefined && rawOld !== null && rawOld !== '') {
            oldMeta = typeof rawOld === 'object' ? rawOld : JSON.parse(String(rawOld))
          }
        } catch (_) {
          meta = null
          oldMeta = null
        }
        var deltaHours = 0
        var oldDur = Number((oldMeta && oldMeta.duration_minutes) || 0)
        var newDur = Number((meta && meta.duration_minutes) || 0)
        var oldSec = Number((oldMeta && oldMeta.operator_worked_seconds) || 0)
        var newSec = Number((meta && meta.operator_worked_seconds) || 0)
        if (oldDur || newDur) deltaHours = Math.abs(newDur - oldDur) / 60
        else if (oldSec || newSec) deltaHours = Math.abs(newSec - oldSec) / 3600

        if (isDeletion) myMetrics.current.deleted_hours += deltaHours
        else myMetrics.current.corrected_hours += deltaHours
      }
    } catch (err) {
      $app.logger().error('period-closing/my-report audit', 'error', String(err && err.message))
    }

    // Chamados atendidos no período (independente do bloco de horas)
    try {
      var attTkts = $app.findRecordsByFilter(
        'tickets',
        'resolution_date != "" && resolution_date >= "' +
          periodStart +
          '" && resolution_date < "' +
          cutoffIso +
          '" && (operator_cycle_user = "' +
          operatorId +
          '" || assigned_to = "' +
          operatorId +
          '")',
        '',
        0,
        0,
      )
      myMetrics.current.tickets_attended = attTkts.length
    } catch (attErr) {
      $app
        .logger()
        .error('period-closing/my-report attended', 'error', String(attErr && attErr.message))
    }

    // Período anterior (comparativo)
    try {
      var pTkts = $app.findRecordsByFilter(
        'tickets',
        'operator_worked_seconds > 0 && updated >= "' +
          prevStart +
          '" && updated < "' +
          cutoffIso +
          '" && operator_cycle_user = "' +
          operatorId +
          '"',
        '',
        0,
        0,
      )
      var pSum = 0
      for (var qI = 0; qI < pTkts.length; qI++) {
        pSum += pTkts[qI].getInt('operator_worked_seconds') || 0
      }
      var pTkts2 = $app.findRecordsByFilter(
        'tickets',
        'operator_worked_seconds > 0 && updated >= "' +
          prevStart +
          '" && updated < "' +
          cutoffIso +
          '" && assigned_to = "' +
          operatorId +
          '" && (operator_cycle_user = "" || operator_cycle_user = null)',
        '',
        0,
        0,
      )
      for (var qJ = 0; qJ < pTkts2.length; qJ++) {
        pSum += pTkts2[qJ].getInt('operator_worked_seconds') || 0
      }
      myMetrics.previous.worked_hours = pSum / 3600

      var pInters = $app.findRecordsByFilter(
        'ticket_interactions',
        'duration_minutes > 0 && created >= "' +
          prevStart +
          '" && created < "' +
          cutoffIso +
          '" && author = "' +
          operatorId +
          '"',
        '',
        0,
        0,
      )
      var pLog = 0
      for (var rI = 0; rI < pInters.length; rI++) {
        pLog += pInters[rI].getFloat('duration_minutes') || 0
      }
      myMetrics.previous.log_hours = pLog / 60

      var pLogs = $app.findRecordsByFilter(
        'project_work_logs',
        'logged_at >= "' +
          prevStart +
          '" && logged_at < "' +
          cutoffIso +
          '" && user = "' +
          operatorId +
          '"',
        '',
        0,
        0,
      )
      var pProjSet = {}
      var pProjSum = 0
      for (var sI = 0; sI < pLogs.length; sI++) {
        pProjSum += pLogs[sI].getFloat('duration_seconds') || 0
        pProjSet[pLogs[sI].getString('project')] = true
      }
      var pCnt = 0
      for (var sK in pProjSet) {
        if (pProjSet.hasOwnProperty(sK)) pCnt++
      }
      myMetrics.previous.project_hours = pProjSum / 3600
      myMetrics.previous.project_count = pCnt
      try {
        var pAtt = $app.findRecordsByFilter(
          'tickets',
          'resolution_date != "" && resolution_date >= "' +
            prevStart +
            '" && resolution_date < "' +
            cutoffIso +
            '" && (operator_cycle_user = "' +
            operatorId +
            '" || assigned_to = "' +
            operatorId +
            '")',
          '',
          0,
          0,
        )
        myMetrics.previous.tickets_attended = pAtt.length
      } catch (attErr2) {
        $app
          .logger()
          .error(
            'period-closing/my-report attended prev',
            'error',
            String(attErr2 && attErr2.message),
          )
      }
    } catch (err) {
      $app.logger().error('period-closing/my-report previous', 'error', String(err && err.message))
    }

    return e.json(200, {
      report: {
        operator: operatorId,
        operator_name: auth.getString('name'),
        cutoff_date: cutoff,
        accepted_at: rec.getString('accepted_at'),
        period_ym: rec.getString('period_ym'),
        metrics: myMetrics.current,
        previous: myMetrics.previous,
      },
    })
  },
  $apis.requireAuth(),
)

// ---------- Portal Colaborador: relatório individual pós-aceite (token do portal) ----------
// A rota my-report usa $apis.requireAuth (usuário PocketBase), mas o Portal
// Colaborador autentica por token de portal_collaborators (padrão A2). Esta
// rota dedicada valida o token da sessão do portal e devolve SÓ o relatório
// do operador correspondente ao e-mail do colaborador — e somente depois do
// aceite da qualidade (status 'Aceito' no fechamento).
routerAdd('GET', '/backend/v1/period-closing/my-portal-report', (e) => {
  var token = e.request.url ? String(e.request.url.query().get('token') || '') : ''
  if (!token) return e.json(401, { error: 'Sessão inválida.' })
  var collab = null
  try {
    collab = $app.findFirstRecordByFilter(
      'portal_collaborators',
      '(session_token = "' + token + '" || support_token = "' + token + '") && active = true',
    )
  } catch (_) {
    collab = null
  }
  if (!collab) return e.json(401, { error: 'Sessão expirada. Entre novamente.' })

  // Operador correspondente: usuário ativo com o MESMO e-mail do colaborador.
  var operatorId = ''
  var operatorName = collab.getString('name')
  var operatorEmail = collab.getString('email')
  try {
    var opRec = $app.findFirstRecordByFilter('users', 'email = "' + operatorEmail + '"')
    operatorId = opRec.id
    operatorName = opRec.getString('name') || operatorName
  } catch (_) {
    operatorId = ''
  }
  if (!operatorId) return e.json(200, { report: null })

  // Último aceite deste operador — e o fechamento precisa estar 'Aceito'.
  var approvedRows = $app.findRecordsByFilter(
    'period_closing_approvals',
    'operator = "' + operatorId + '" && approved = true',
    '-approved_at',
    1,
    0,
  )
  if (approvedRows.length === 0) {
    return e.json(200, { report: null })
  }
  var rec
  try {
    rec = $app.findRecordById('period_closings', approvedRows[0].getString('closing'))
  } catch (_) {
    return e.json(200, { report: null })
  }
  if (rec.getString('status') !== 'Aceito') {
    return e.json(200, { report: null })
  }
  var cutoff = rec.getString('cutoff_date')
  var ym = cutoff.substring(0, 7)
  var periodStart = ym + '-01 00:00:00.000Z'
  var cutoffIso = cutoff + ' 00:00:00.000Z'
  var py = parseInt(ym.substring(0, 4), 10)
  var pm = parseInt(ym.substring(5, 7), 10) - 1
  if (pm < 1) {
    pm = 12
    py -= 1
  }
  var prevYm = py + '-' + (pm < 10 ? '0' + pm : pm)
  var prevStart = prevYm + '-01 00:00:00.000Z'

  var myMetrics = {
    operator: operatorId,
    operator_name: operatorName,
    operator_email: operatorEmail,
    current: {
      worked_hours: 0,
      log_hours: 0,
      project_hours: 0,
      project_count: 0,
      corrected_hours: 0,
      deleted_hours: 0,
    },
    previous: {
      worked_hours: 0,
      log_hours: 0,
      project_hours: 0,
      project_count: 0,
      corrected_hours: 0,
      deleted_hours: 0,
    },
  }

  // Horas trabalhadas (ciclos do operador)
  try {
    var tkts = $app.findRecordsByFilter(
      'tickets',
      'operator_worked_seconds > 0 && updated >= "' +
        periodStart +
        '" && updated < "' +
        cutoffIso +
        '" && operator_cycle_user = "' +
        operatorId +
        '"',
      '',
      0,
      0,
    )
    var sumWorked = 0
    for (var tI = 0; tI < tkts.length; tI++) {
      sumWorked += tkts[tI].getInt('operator_worked_seconds') || 0
    }
    var tkts2 = $app.findRecordsByFilter(
      'tickets',
      'operator_worked_seconds > 0 && updated >= "' +
        periodStart +
        '" && updated < "' +
        cutoffIso +
        '" && assigned_to = "' +
        operatorId +
        '" && (operator_cycle_user = "" || operator_cycle_user = null)',
      '',
      0,
      0,
    )
    for (var tJ = 0; tJ < tkts2.length; tJ++) {
      sumWorked += tkts2[tJ].getInt('operator_worked_seconds') || 0
    }
    myMetrics.current.worked_hours = sumWorked / 3600
  } catch (err) {
    $app
      .logger()
      .error('period-closing/my-portal-report tickets', 'error', String(err && err.message))
  }

  // Horas de log de chamado
  try {
    var inters = $app.findRecordsByFilter(
      'ticket_interactions',
      'duration_minutes > 0 && created >= "' +
        periodStart +
        '" && created < "' +
        cutoffIso +
        '" && author = "' +
        operatorId +
        '"',
      '',
      0,
      0,
    )
    var sumLog = 0
    for (var iI = 0; iI < inters.length; iI++) {
      sumLog += inters[iI].getFloat('duration_minutes') || 0
    }
    myMetrics.current.log_hours = sumLog / 60
  } catch (err) {
    $app
      .logger()
      .error('period-closing/my-portal-report interactions', 'error', String(err && err.message))
  }

  // Projetos: horas + contagem distinta
  try {
    var plogs = $app.findRecordsByFilter(
      'project_work_logs',
      'logged_at >= "' +
        periodStart +
        '" && logged_at < "' +
        cutoffIso +
        '" && user = "' +
        operatorId +
        '"',
      '',
      0,
      0,
    )
    var projSet = {}
    var sumProj = 0
    for (var pI = 0; pI < plogs.length; pI++) {
      var pl = plogs[pI]
      sumProj += pl.getFloat('duration_seconds') || 0
      projSet[pl.getString('project')] = true
    }
    var cnt = 0
    for (var pk in projSet) {
      if (projSet.hasOwnProperty(pk)) cnt++
    }
    myMetrics.current.project_hours = sumProj / 3600
    myMetrics.current.project_count = cnt
  } catch (err) {
    $app
      .logger()
      .error('period-closing/my-portal-report project logs', 'error', String(err && err.message))
  }

  // Correções/exclusões da qualidade que tocaram horas deste operador
  try {
    var audits = $app.findRecordsByFilter(
      'audit_logs',
      'created >= "' + periodStart + '" && created < "' + cutoffIso + '"',
      '',
      0,
      0,
    )
    for (var aI = 0; aI < audits.length; aI++) {
      var au = audits[aI]
      var action = String(au.getString('action') || '')
      var isCorrection = false
      var isDeletion = false
      if (
        action.indexOf('horas trabalhadas') !== -1 ||
        action.indexOf('horas de acompanhamento') !== -1
      )
        isCorrection = true
      if (
        action.indexOf('Exclusão') !== -1 &&
        (action.indexOf('interação') !== -1 || action.indexOf('horas') !== -1)
      )
        isDeletion = true
      if (!isCorrection && !isDeletion) continue

      var targetOp = ''
      var entityId = au.getString('entity_id')
      if (action.indexOf('horas trabalhadas') !== -1 && entityId) {
        try {
          var tk = $app.findRecordById('tickets', entityId)
          targetOp = tk.getString('operator_cycle_user') || tk.getString('assigned_to')
        } catch (_) {
          targetOp = ''
        }
      } else if (entityId) {
        try {
          var inter = $app.findRecordById('ticket_interactions', entityId)
          targetOp = inter.getString('author')
        } catch (_) {
          targetOp = ''
        }
      }
      if (!targetOp || targetOp !== operatorId) continue

      var meta = null
      var oldMeta = null
      try {
        var rawNew = au.get('new_values')
        if (rawNew !== undefined && rawNew !== null && rawNew !== '') {
          meta = typeof rawNew === 'object' ? rawNew : JSON.parse(String(rawNew))
        }
        var rawOld = au.get('old_values')
        if (rawOld !== undefined && rawOld !== null && rawOld !== '') {
          oldMeta = typeof rawOld === 'object' ? rawOld : JSON.parse(String(rawOld))
        }
      } catch (_) {
        meta = null
        oldMeta = null
      }
      var deltaHours = 0
      var oldDur = Number((oldMeta && oldMeta.duration_minutes) || 0)
      var newDur = Number((meta && meta.duration_minutes) || 0)
      var oldSec = Number((oldMeta && oldMeta.operator_worked_seconds) || 0)
      var newSec = Number((meta && meta.operator_worked_seconds) || 0)
      if (oldDur || newDur) deltaHours = Math.abs(newDur - oldDur) / 60
      else if (oldSec || newSec) deltaHours = Math.abs(newSec - oldSec) / 3600

      if (isDeletion) myMetrics.current.deleted_hours += deltaHours
      else myMetrics.current.corrected_hours += deltaHours
    }
  } catch (err) {
    $app
      .logger()
      .error('period-closing/my-portal-report audit', 'error', String(err && err.message))
  }

  // Chamados atendidos no período (independente do bloco de horas)
  try {
    var attTkts = $app.findRecordsByFilter(
      'tickets',
      'resolution_date != "" && resolution_date >= "' +
        periodStart +
        '" && resolution_date < "' +
        cutoffIso +
        '" && (operator_cycle_user = "' +
        operatorId +
        '" || assigned_to = "' +
        operatorId +
        '")',
      '',
      0,
      0,
    )
    myMetrics.current.tickets_attended = attTkts.length
  } catch (attErr) {
    $app
      .logger()
      .error('period-closing/my-portal-report attended', 'error', String(attErr && attErr.message))
  }

  // Período anterior (comparativo)
  try {
    var pTkts = $app.findRecordsByFilter(
      'tickets',
      'operator_worked_seconds > 0 && updated >= "' +
        prevStart +
        '" && updated < "' +
        cutoffIso +
        '" && operator_cycle_user = "' +
        operatorId +
        '"',
      '',
      0,
      0,
    )
    var pSum = 0
    for (var qI = 0; qI < pTkts.length; qI++) {
      pSum += pTkts[qI].getInt('operator_worked_seconds') || 0
    }
    var pTkts2 = $app.findRecordsByFilter(
      'tickets',
      'operator_worked_seconds > 0 && updated >= "' +
        prevStart +
        '" && updated < "' +
        cutoffIso +
        '" && assigned_to = "' +
        operatorId +
        '" && (operator_cycle_user = "" || operator_cycle_user = null)',
      '',
      0,
      0,
    )
    for (var qJ = 0; qJ < pTkts2.length; qJ++) {
      pSum += pTkts2[qJ].getInt('operator_worked_seconds') || 0
    }
    myMetrics.previous.worked_hours = pSum / 3600

    var pInters = $app.findRecordsByFilter(
      'ticket_interactions',
      'duration_minutes > 0 && created >= "' +
        prevStart +
        '" && created < "' +
        cutoffIso +
        '" && author = "' +
        operatorId +
        '"',
      '',
      0,
      0,
    )
    var pLog = 0
    for (var rI = 0; rI < pInters.length; rI++) {
      pLog += pInters[rI].getFloat('duration_minutes') || 0
    }
    myMetrics.previous.log_hours = pLog / 60

    var pLogs = $app.findRecordsByFilter(
      'project_work_logs',
      'logged_at >= "' +
        prevStart +
        '" && logged_at < "' +
        cutoffIso +
        '" && user = "' +
        operatorId +
        '"',
      '',
      0,
      0,
    )
    var pProjSet = {}
    var pProjSum = 0
    for (var sI = 0; sI < pLogs.length; sI++) {
      pProjSum += pLogs[sI].getFloat('duration_seconds') || 0
      pProjSet[pLogs[sI].getString('project')] = true
    }
    var pCnt = 0
    for (var sK in pProjSet) {
      if (pProjSet.hasOwnProperty(sK)) pCnt++
    }
    myMetrics.previous.project_hours = pProjSum / 3600
    myMetrics.previous.project_count = pCnt

    // Chamados atendidos no período anterior (resolution_date)
    try {
      var pAtt = $app.findRecordsByFilter(
        'tickets',
        'resolution_date != "" && resolution_date >= "' +
          prevStart +
          '" && resolution_date < "' +
          cutoffIso +
          '" && (operator_cycle_user = "' +
          operatorId +
          '" || assigned_to = "' +
          operatorId +
          '")',
        '',
        0,
        0,
      )
      myMetrics.previous.tickets_attended = pAtt.length
    } catch (attErr2) {
      $app
        .logger()
        .error(
          'period-closing/my-portal-report attended prev',
          'error',
          String(attErr2 && attErr2.message),
        )
    }
  } catch (err) {
    $app
      .logger()
      .error('period-closing/my-portal-report previous', 'error', String(err && err.message))
  }

  return e.json(200, {
    report: {
      operator: operatorId,
      operator_name: operatorName,
      cutoff_date: cutoff,
      accepted_at: rec.getString('accepted_at'),
      period_ym: rec.getString('period_ym'),
      metrics: myMetrics.current,
      previous: myMetrics.previous,
    },
  })
})

// ---------- Bloqueio REAL: onRecordCreate em ticket_interactions ----------
onRecordCreate((e) => {
  var rec = e.record
  if (!rec) {
    e.next()
    return
  }
  // data de hoje em America/Sao_Paulo
  var todayIso
  try {
    var s0 = new Date().toLocaleString('en-US', { timeZone: 'America/Sao_Paulo' })
    var p0 = s0.match(/(\d+)\/(\d+)\/(\d+)/)
    var m0 = p0[1]
    var d0 = p0[2]
    var y0 = p0[3]
    if (m0.length < 2) m0 = '0' + m0
    if (d0.length < 2) d0 = '0' + d0
    todayIso = y0 + '-' + m0 + '-' + d0
  } catch (_) {
    todayIso = new Date().toISOString().substring(0, 10)
  }
  var actives = $app.findRecordsByFilter(
    'period_closings',
    'cutoff_date <= "' + todayIso + '" && status != "Reaberto"',
    '-cutoff_date',
    1,
    0,
  )
  if (actives.length === 0) {
    e.next()
    return
  }
  var cutoff = actives[0].getString('cutoff_date')

  // data do lançamento (start_time 'YYYY-MM-DD HH:MM:SS' ou created)
  var day = ''
  try {
    var st = String(rec.getString('start_time') || '')
    if (st.length >= 10) {
      day = st.substring(0, 10)
    }
  } catch (_) {}
  if (!day) {
    try {
      var dt = rec.getDateTime('created')
      day = String(dt || '').substring(0, 10)
    } catch (_) {}
  }
  if (!day) {
    e.next()
    return
  }
  if (day < cutoff) {
    throw new BadRequestError(
      'Este lançamento está em data anterior ao fechamento de período vigente (corte ' +
        cutoff +
        '). Peça à qualidade a reabertura do período ou registre com a data de hoje.',
    )
  }
  // e.next() garante a gravação (sem isso o PocketBase pula o INSERT)
  e.next()
}, 'ticket_interactions')

// ---------- Bloqueio REAL: onRecordCreate em time_entries (horas trabalhadas) ----------
onRecordCreate((e) => {
  var rec = e.record
  if (!rec) {
    e.next()
    return
  }
  var todayIso
  try {
    var s0 = new Date().toLocaleString('en-US', { timeZone: 'America/Sao_Paulo' })
    var p0 = s0.match(/(\d+)\/(\d+)\/(\d+)/)
    var m0 = p0[1]
    var d0 = p0[2]
    var y0 = p0[3]
    if (m0.length < 2) m0 = '0' + m0
    if (d0.length < 2) d0 = '0' + d0
    todayIso = y0 + '-' + m0 + '-' + d0
  } catch (_) {
    todayIso = new Date().toISOString().substring(0, 10)
  }
  var actives = $app.findRecordsByFilter(
    'period_closings',
    'cutoff_date <= "' + todayIso + '" && status != "Reaberto"',
    '-cutoff_date',
    1,
    0,
  )
  if (actives.length === 0) {
    e.next()
    return
  }
  var cutoff = actives[0].getString('cutoff_date')

  var day = ''
  try {
    var ed = String(rec.getString('entry_date') || '')
    if (ed.length >= 10) day = ed.substring(0, 10)
  } catch (_) {}
  if (!day) {
    try {
      var dt = rec.getDateTime('created')
      day = String(dt || '').substring(0, 10)
    } catch (_) {}
  }
  if (!day) {
    e.next()
    return
  }
  if (day < cutoff) {
    throw new BadRequestError(
      'Este lançamento de horas trabalhadas está em data anterior ao fechamento de período vigente (corte ' +
        cutoff +
        '). Peça à qualidade a reabertura do período ou registre com a data de hoje.',
    )
  }
  // e.next() garante a gravação (sem isso o PocketBase pula o INSERT)
  e.next()
}, 'time_entries')

// ---------- Bloqueio REAL: onRecordCreate em project_work_logs (horas em projetos) ----------
onRecordCreate((e) => {
  var rec = e.record
  if (!rec) {
    e.next()
    return
  }
  var todayIso
  try {
    var s0 = new Date().toLocaleString('en-US', { timeZone: 'America/Sao_Paulo' })
    var p0 = s0.match(/(\d+)\/(\d+)\/(\d+)/)
    var m0 = p0[1]
    var d0 = p0[2]
    var y0 = p0[3]
    if (m0.length < 2) m0 = '0' + m0
    if (d0.length < 2) d0 = '0' + d0
    todayIso = y0 + '-' + m0 + '-' + d0
  } catch (_) {
    todayIso = new Date().toISOString().substring(0, 10)
  }
  var actives = $app.findRecordsByFilter(
    'period_closings',
    'cutoff_date <= "' + todayIso + '" && status != "Reaberto"',
    '-cutoff_date',
    1,
    0,
  )
  if (actives.length === 0) {
    e.next()
    return
  }
  var cutoff = actives[0].getString('cutoff_date')

  var day = ''
  try {
    var la = String(rec.getString('logged_at') || '')
    if (la.length >= 10) day = la.substring(0, 10)
  } catch (_) {}
  if (!day) {
    try {
      var dt = rec.getDateTime('created')
      day = String(dt || '').substring(0, 10)
    } catch (_) {}
  }
  if (!day) {
    e.next()
    return
  }
  if (day < cutoff) {
    throw new BadRequestError(
      'Este lançamento de horas em projeto está em data anterior ao fechamento de período vigente (corte ' +
        cutoff +
        '). Peça à qualidade a reabertura do período ou registre com a data de hoje.',
    )
  }
  // e.next() garante a gravação (sem isso o PocketBase pula o INSERT)
  e.next()
}, 'project_work_logs')
