// ============================================================================
// A0_sla_due_notify.js — Cron "SLA prestes a vencer" (solução + resposta)
// ----------------------------------------------------------------------------
// - Roda a cada 5 minutos.
// - Para cada chamado aberto cujo prazo de SOLUÇÃO (e, opcionalmente, de
//   RESPOSTA) está dentro da janela [now, now + minutes_before_expiry]:
//     * cria registro em `notifications` (type=SLA_DUE) → Alert Center / sino,
//     * envia e-mail inline para assigned_to + admin/gestor.
// - Idempotente por chamado+vencimento: usa a coleção auxiliar
//   `sla_due_notified` (ticket + sla_type + deadline_key únicos).
// - Pula chamados com SLA pausado (sla_paused=true) ou status encerrado.
// - Lê o limiar de `sla_alert_settings` (minutes_before_expiry, padrão 30),
//   respeitando `enabled` e `email_enabled`.
// - E-mail 100% inline (sem helpers globais; fallback _g para esc HTML).
// ============================================================================

cronAdd('sla_due_alerts', '*/5 * * * *', function () {
  var APP = $app

  function escapeHtml(s) {
    return String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
  }

  // Datetimes do PocketBase chegam "2026-12-04 16:18:00.719Z" (espaço em vez
  // de "T"); sem sufixo de timezone = UTC. Normalizar antes de new Date().
  function parsePbDate(s) {
    if (!s) return null
    var v = String(s).trim().replace(' ', 'T')
    if (!/[Zz]|[+-]\d{2}:?\d{2}$/.test(v)) v = v + 'Z'
    var d = new Date(v)
    return isNaN(d.getTime()) ? null : d
  }

  function fmtDateTime(d) {
    var pad = function (n) {
      return ('0' + n).slice(-2)
    }
    return (
      pad(d.getDate()) +
      '/' +
      pad(d.getMonth() + 1) +
      '/' +
      d.getFullYear() +
      ' às ' +
      pad(d.getHours()) +
      ':' +
      pad(d.getMinutes())
    )
  }

  // ---- Carrega configuração global (sla_alert_settings, scope=global) ----
  var settings = null
  try {
    settings = APP.findFirstRecordByFilter('sla_alert_settings', 'scope = "global"')
  } catch (_) {
    settings = null
  }

  var enabled = true
  var popupEnabled = true
  var emailEnabled = true
  var minutesBefore = 30
  if (settings) {
    enabled = settings.getBool('enabled')
    popupEnabled = settings.getBool('popup_enabled')
    emailEnabled = settings.getBool('email_enabled')
    minutesBefore = settings.getInt('minutes_before_expiry') || 30
  }
  if (minutesBefore < 1) minutesBefore = 30
  if (!enabled) return

  var now = new Date()
  var nowMs = now.getTime()
  var upperMs = nowMs + minutesBefore * 60000

  function inWindow(deadlineStr) {
    var d = parsePbDate(deadlineStr)
    if (!d) return false
    var ms = d.getTime()
    return ms > nowMs && ms <= upperMs
  }

  // Busca chamados abertos com prazo de SOLUÇÃO ou RESPOSTA na janela.
  // sla_paused=false evita notificar chamado com o relógio parado.
  var baseFilter =
    'sla_paused = false && ' +
    '(status != "Resolvido" && status != "Encerrado" && status != "Cancelado") && ' +
    '((sla_solution_deadline != "" && sla_solution_at = "") || (sla_response_deadline != "" && sla_response_at = ""))'
  var tickets = []
  try {
    tickets = APP.findRecordsByFilter('tickets', baseFilter, 'created', 0, 0)
  } catch (err) {
    APP.logger().error('sla_due_alerts: ticket query failed', 'error', String(err))
    return
  }
  if (tickets.length === 0) return

  var notifCol = null
  try {
    notifCol = APP.findCollectionByNameOrId('notifications')
  } catch (_) {
    notifCol = null
  }
  var dueCol = null
  try {
    dueCol = APP.findCollectionByNameOrId('sla_due_notified')
  } catch (_) {
    dueCol = null
  }
  if (!dueCol) {
    APP.logger().error('sla_due_alerts: coleção sla_due_notified inexistente — abortando')
    return
  }

  // ---- Destinatários: assigned_to + admin/gestor (dedup por e-mail) ----
  function collectRecipients(ticket) {
    var map = {}
    var out = []
    function push(id, name, email, isAssignee) {
      if (!email) return
      var key = String(email).toLowerCase()
      if (!key || map[key]) return
      map[key] = true
      out.push({ id: id, name: name, email: email, isAssignee: !!isAssignee })
    }

    var assigneeId = ticket.getString('assigned_to')
    if (assigneeId) {
      try {
        var u = APP.findRecordById('users', assigneeId)
        push(u.id, u.getString('name') || u.getString('email'), u.getString('email'), true)
      } catch (_) {}
    }
    try {
      var admins = APP.findRecordsByFilter(
        'users',
        '(role = "admin" || role = "gestor") && verified = true',
        'name',
        0,
        0,
      )
      for (var i = 0; i < admins.length; i++) {
        var a = admins[i]
        if (a.getBool('alerts_muted')) continue
        push(
          a.id,
          a.getString('name') || a.getString('email'),
          a.getString('email'),
          a.id === assigneeId,
        )
      }
    } catch (_) {}
    return out
  }

  // ---- Marca idempotência: já notificado para (ticket, tipo, prazo) ----
  function alreadyNotified(ticketId, slaType, deadlineKey) {
    try {
      APP.findFirstRecordByFilter(
        'sla_due_notified',
        'ticket = "' +
          ticketId +
          '" && sla_type = "' +
          slaType +
          '" && deadline_key = "' +
          deadlineKey +
          '"',
        '',
        0,
        0,
      )
      return true
    } catch (_) {
      return false
    }
  }

  function markNotified(ticketId, slaType, deadlineKey) {
    try {
      var rec = new Record(dueCol)
      rec.set('ticket', ticketId)
      rec.set('sla_type', slaType)
      rec.set('deadline_key', deadlineKey)
      APP.save(rec)
      return true
    } catch (err) {
      APP.logger().error('sla_due_alerts: falha ao marcar idempotência', 'error', String(err))
      return false
    }
  }

  function buildAndSend(ticket, slaType, deadlineStr, remainingMin) {
    var ticketId = ticket.id
    var ticketNumber = ticket.getString('number')
    var ticketTitle = ticket.getString('title')
    var deadlineDate = parsePbDate(deadlineStr)
    var deadlineKey = deadlineDate
      ? deadlineDate.toISOString().slice(0, 16)
      : String(deadlineStr || '').slice(0, 16)

    if (alreadyNotified(ticketId, slaType, deadlineKey)) return false
    var recipients = collectRecipients(ticket)
    if (recipients.length === 0) {
      APP.logger().warn(
        'sla_due_alerts: sem destinatários para #' + ticketNumber + ' (' + slaType + ')',
      )
      return false
    }

    // Empresa e solicitante
    var companyName = 'N/A'
    try {
      var comp = APP.findRecordById('companies', ticket.getString('company'))
      companyName = comp.getString('legal_name') || comp.getString('name') || 'N/A'
    } catch (_) {}
    var clientName = ticket.getString('requester_name') || 'N/A'
    var priority = ticket.getString('priority') || 'Média'
    var slaLabel = slaType === 'response' ? 'Resposta' : 'Solução'
    var prazoTxt = deadlineDate ? fmtDateTime(deadlineDate) : String(deadlineStr)

    // ---- (a) Notificação in-app (Alert Center / sino) ----
    if (popupEnabled) {
      for (var r = 0; r < recipients.length; r++) {
        try {
          var n = new Record(notifCol)
          n.set('user', recipients[r].id)
          n.set('ticket', ticketId)
          n.set(
            'title',
            '⏰ SLA de ' +
              slaLabel +
              ' prestes a vencer - Ticket #' +
              ticketNumber +
              ' (' +
              remainingMin +
              ' min)',
          )
          n.set(
            'message',
            'Ticket #' +
              ticketNumber +
              ' - ' +
              ticketTitle +
              ' | Empresa: ' +
              companyName +
              ' | Cliente: ' +
              clientName +
              ' | Tempo restante: ' +
              remainingMin +
              ' min',
          )
          n.set('type', 'SLA')
          n.set('read', false)
          APP.save(n)
        } catch (err) {
          APP.logger().error(
            'sla_due_alerts: falha ao salvar notificação para #' + ticketNumber,
            'error',
            String(err),
          )
        }
      }
    }

    // ---- (b) E-mail inline para os destinatários ----
    if (emailEnabled) {
      var subject = '⏰ SLA prestes a vencer: #' + ticketNumber + ' (' + remainingMin + ' min)'
      var esc = escapeHtml
      var contentHtml =
        '<!-- AVISO SLA -->\n' +
        '<div style="background-color: #fffbeb; border-left: 4px solid #D97706; padding: 14px 18px; border-radius: 0 8px 8px 0; margin-bottom: 20px;">\n' +
        '  <table border="0" cellpadding="0" cellspacing="0" width="100%"><tr>' +
        '    <td style="font-size: 20px; width: 30px; vertical-align: top;">⏰</td>' +
        '    <td style="vertical-align: top;">' +
        '      <div style="font-size: 14px; font-weight: 700; color: #92400e;">SLA de ' +
        esc(slaLabel) +
        ' prestes a vencer</div>' +
        '      <div style="font-size: 13px; color: #b45309; margin-top: 3px; line-height: 18px;">Restam aproximadamente <strong>' +
        esc(String(remainingMin)) +
        ' minutos</strong> para o vencimento deste prazo.</div>' +
        '    </td>' +
        '  </tr></table>\n' +
        '</div>\n' +
        '<!-- DETALHES DO CHAMADO -->\n' +
        '<table border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; margin-bottom: 20px;">' +
        '  <tr><td style="padding: 16px 20px;">' +
        '    <table border="0" cellpadding="0" cellspacing="0" width="100%">' +
        '      <tr>' +
        '        <td style="padding-bottom: 10px; width: 50%; vertical-align: top;">' +
        '          <div style="font-size: 11px; text-transform: uppercase; color: #64748b; font-weight: 600;">Número do Chamado</div>' +
        '          <div style="font-size: 16px; font-weight: 800; color: #0284c7; margin-top: 2px;">#' +
        esc(ticketNumber) +
        '</div>' +
        '        </td>' +
        '        <td style="padding-bottom: 10px; width: 50%; vertical-align: top;">' +
        '          <div style="font-size: 11px; text-transform: uppercase; color: #64748b; font-weight: 600;">Prazo Limite (SLA)</div>' +
        '          <div style="font-size: 14px; font-weight: 700; color: #dc2626; margin-top: 2px;">' +
        esc(prazoTxt) +
        '</div>' +
        '        </td>' +
        '      </tr>' +
        '      <tr>' +
        '        <td style="padding-bottom: 10px; vertical-align: top;">' +
        '          <div style="font-size: 11px; text-transform: uppercase; color: #64748b; font-weight: 600;">Empresa / Cliente</div>' +
        '          <div style="font-size: 13px; font-weight: 600; color: #334155; margin-top: 2px;">' +
        esc(companyName) +
        ' • ' +
        esc(clientName) +
        '</div>' +
        '        </td>' +
        '        <td style="padding-bottom: 10px; vertical-align: top;">' +
        '          <div style="font-size: 11px; text-transform: uppercase; color: #64748b; font-weight: 600;">Prioridade</div>' +
        '          <div style="font-size: 13px; font-weight: 700; color: #b45309; margin-top: 2px;">' +
        esc(priority) +
        '</div>' +
        '        </td>' +
        '      </tr>' +
        '      <tr>' +
        '        <td colspan="2" style="padding-top: 6px; border-top: 1px dashed #cbd5e1; vertical-align: top;">' +
        '          <div style="font-size: 11px; text-transform: uppercase; color: #64748b; font-weight: 600; margin-bottom: 4px;">Assunto do Chamado</div>' +
        '          <div style="font-size: 14px; font-weight: 700; color: #0f172a;">' +
        esc(ticketTitle) +
        '</div>' +
        '        </td>' +
        '      </tr>' +
        '    </table>' +
        '  </td></tr>\n' +
        '</table>'

      var htmlBody = contentHtml
      var bodyText =
        'ALERTA DE SLA PRESTES A VENCER\n\n' +
        'O SLA de ' +
        slaLabel +
        ' do chamado abaixo vence em ' +
        remainingMin +
        ' minutos:\n\n' +
        'Chamado: #' +
        ticketNumber +
        '\n' +
        'Título: ' +
        ticketTitle +
        '\n' +
        'Empresa: ' +
        companyName +
        '\n' +
        'Solicitante: ' +
        clientName +
        '\n' +
        'Prioridade: ' +
        priority +
        '\n' +
        'Prazo: ' +
        prazoTxt +
        '\n\n' +
        'Acesse o Lógos AITSM para atuar antes do estouro.\n\n' +
        '-- Lógos AITSM'

      for (var m = 0; m < recipients.length; m++) {
        if (!recipients[m].email) continue
        try {
          if (typeof globalThis.itsmSendWithAudit === 'function') {
            globalThis.itsmSendWithAudit({
              testType: 'alerta_sla',
              to: recipients[m].email,
              subject: subject,
              html: htmlBody,
              text: bodyText,
              meta: {
                ticket_id: ticketId,
                ticket_number: ticketNumber,
                operator_id: recipients[m].id,
                operator_name: recipients[m].name,
                remaining_min: remainingMin,
                sla_type: slaType,
                alert: 'sla_due',
              },
            })
          } else if (typeof globalThis.sendSystemEmail === 'function') {
            globalThis.sendSystemEmail({
              to: recipients[m].email,
              subject: subject,
              html: htmlBody,
              text: bodyText,
            })
          } else {
            APP.logger().warn(
              'sla_due_alerts: nenhum mecanismo de e-mail disponível (itsmSendWithAudit/sendSystemEmail)',
            )
          }
        } catch (err) {
          APP.logger().error(
            'sla_due_alerts: erro ao enviar e-mail para ' + recipients[m].email,
            'error',
            String(err),
          )
        }
      }
    }

    markNotified(ticketId, slaType, deadlineKey)

    APP.logger().info(
      'sla_due_alerts: alerta SLA ' +
        slaLabel +
        ' enviado para #' +
        ticketNumber +
        ' (' +
        remainingMin +
        ' min restantes, ' +
        recipients.length +
        ' destinatário(s))',
    )
    return true
  }

  var sent = 0
  for (var t = 0; t < tickets.length; t++) {
    var ticket = tickets[t]

    // SLA de SOLUÇÃO
    var solDeadline = ticket.getString('sla_solution_deadline')
    if (solDeadline && inWindow(solDeadline)) {
      var solRemaining = Math.max(
        1,
        Math.round((parsePbDate(solDeadline).getTime() - nowMs) / 60000),
      )
      try {
        if (buildAndSend(ticket, 'solution', solDeadline, solRemaining)) sent++
      } catch (err) {
        APP.logger().error(
          'sla_due_alerts: erro no alerta de solução do #' + ticket.getString('number'),
          'error',
          String(err),
        )
      }
    }

    // SLA de RESPOSTA (apenas se ainda não respondido)
    var respAnswered = ticket.getString('sla_response_at') || ''
    var respDeadline = ticket.getString('sla_response_deadline')
    if (respDeadline && !respAnswered && inWindow(respDeadline)) {
      var respRemaining = Math.max(
        1,
        Math.round((parsePbDate(respDeadline).getTime() - nowMs) / 60000),
      )
      try {
        if (buildAndSend(ticket, 'response', respDeadline, respRemaining)) sent++
      } catch (err) {
        APP.logger().error(
          'sla_due_alerts: erro no alerta de resposta do #' + ticket.getString('number'),
          'error',
          String(err),
        )
      }
    }
  }

  if (settings) {
    try {
      settings.set('last_alert_at', now.toISOString())
      APP.save(settings)
    } catch (_) {}
  }

  APP.logger().info('sla_due_alerts: dispatched ' + sent + ' alerta(s) de SLA a vencer')
})
