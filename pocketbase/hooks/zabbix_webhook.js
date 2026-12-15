/**
 * Webhook de Integração com o Zabbix.
 *
 * Rota pública autenticada por token (query ?token=... ou header X-Zabbix-Token):
 *   POST /backend/v1/zabbix/webhook
 *
 * Fluxo (modelo: prtg_webhook.js):
 *   - Evento PROBLEM sem chamado aberto → cria chamado fonte 'Zabbix',
 *     prioridade mapeada da severidade, empresa resolvida, vínculo CMDB.
 *   - Alerta repetido do mesmo host+trigger → interação no chamado aberto
 *     (deduplicação), em vez de novo chamado.
 *   - Evento RESOLVED → registra acompanhamento no chamado vinculado
 *     SEM fechá-lo (decisão do usuário).
 *   - Toda ingestão é registrada na coleção zabbix_ingest_log.
 */
routerAdd('POST', '/backend/v1/zabbix/webhook', (e) => {
  // Helpers internos declarados estritamente dentro da callback (escopo JSVM)
  const isResolvedEvent = function (eventValueRaw, severityTag, message) {
    const v = String(eventValueRaw || '')
      .trim()
      .toUpperCase()
    const s = String(severityTag || '')
      .trim()
      .toUpperCase()
    const m = String(message || '').toLowerCase()
    if (v === '0' || v === 'RESOLVED' || v === 'OK' || v === 'RESOLVE') return true
    if (s === 'RESOLVED' || s === 'OK' || s === 'UP') return true
    if (m.includes('resolved') || m.includes('resolvido') || m.includes('normalizado')) return true
    return false
  }

  // Severidade Zabbix (0-5 ou texto) → prioridade do LÓGOS (select live:
  // Crítica | Alta | Média | Baixa). High/Critical→Crítica, Average→Alta,
  // Warning→Média, Information/Not classified→Baixa.
  const mapSeverityToPriority = function (severityRaw) {
    const s = String(severityRaw === null || severityRaw === undefined ? '' : severityRaw)
      .trim()
      .toLowerCase()
    const n = parseInt(s, 10)
    if (!isNaN(n)) {
      // 0 Not classified, 1 Information, 2 Warning, 3 Average, 4 High, 5 Disaster/Critical
      if (n >= 4) return 'Crítica'
      if (n === 3) return 'Alta'
      if (n === 2) return 'Média'
      return 'Baixa'
    }
    if (s.indexOf('crit') !== -1 || s.indexOf('high') !== -1 || s.indexOf('disaster') !== -1) {
      return 'Crítica'
    }
    if (s.indexOf('average') !== -1) return 'Alta'
    if (s.indexOf('warn') !== -1) return 'Média'
    return 'Baixa'
  }

  const findOpenTicketForHostTrigger = function (dedupeKey, dedupHours) {
    if (!dedupeKey) return null
    try {
      const closedFilter = "status != 'Encerrado' && status != 'Cancelado' && status != 'Resolvido'"
      const cutoff = new Date(Date.now() - dedupHours * 3600 * 1000).toISOString()
      const safeKey = dedupeKey.replace(/'/g, "\\'")
      const filter =
        "monitoring_sensor_id = '" +
        safeKey +
        "' && " +
        closedFilter +
        " && created >= '" +
        cutoff +
        "'"
      const list = $app.findRecordsByFilter('tickets', filter, '-created', 1, 0)
      if (list && list.length > 0) {
        return list[0]
      }
    } catch (err) {
      $app
        .logger()
        .warn('Zabbix: erro ao consultar chamado aberto do host+trigger', 'error', err.message)
    }
    return null
  }

  // Resolve um usuário de sistema para autoria das interações
  // (ticket_interactions.author é relation required). Sem usuário, a
  // interação NÃO é criada — o fato fica registrado no log de ingest.
  const resolveSystemUserId = function () {
    try {
      const admin = $app.findFirstRecordByFilter('users', 'role = "admin"', '+created', 0, 0)
      if (admin) return admin.id
    } catch (_) {}
    try {
      const anyUser = $app.findFirstRecordByFilter('users', 'id != ""', '+created', 0, 0)
      if (anyUser) return anyUser.id
    } catch (_) {}
    return ''
  }

  const createTicketInteraction = function (ticketId, content, type) {
    const authorId = resolveSystemUserId()
    if (!authorId) {
      $app
        .logger()
        .warn('Zabbix: interação não criada — nenhum usuário de sistema disponível para author')
      return false
    }
    try {
      const interCol = $app.findCollectionByNameOrId('ticket_interactions')
      const inter = new Record(interCol)
      inter.set('ticket', ticketId)
      inter.set('content', content)
      inter.set('type', type || 'Público')
      inter.set('origin', 'Automático')
      inter.set('author', authorId)
      $app.save(inter)
      return true
    } catch (e2) {
      $app.logger().warn('Zabbix: erro ao criar ticket_interaction', 'error', e2.message)
      return false
    }
  }

  const recordTicketHistory = function (ticketId, action, field, oldVal, newVal) {
    try {
      const histCol = $app.findCollectionByNameOrId('ticket_history')
      const hist = new Record(histCol)
      hist.set('ticket', ticketId)
      hist.set('action', action)
      if (field) hist.set('field', field)
      if (oldVal) hist.set('old_value', String(oldVal))
      if (newVal) hist.set('new_value', String(newVal))

      const authorId = resolveSystemUserId()
      if (authorId) hist.set('user', authorId)
      $app.save(hist)
    } catch (_) {}
  }

  const notifyQueueOperators = function (queueId, ticketRecord) {
    if (!queueId) return
    try {
      const queue = $app.findRecordById('queues', queueId)
      const members = queue.get('members') || []
      const recipients = []

      if (members && Array.isArray(members)) {
        for (let i = 0; i < members.length; i++) {
          if (recipients.indexOf(members[i]) === -1) recipients.push(members[i])
        }
      }

      const notifCol = $app.findCollectionByNameOrId('notifications')
      const tNumber = ticketRecord.getString('number')
      const tTitle = ticketRecord.getString('title')

      for (let j = 0; j < recipients.length; j++) {
        try {
          const n = new Record(notifCol)
          n.set('user', recipients[j])
          n.set('ticket', ticketRecord.id)
          n.set('title', 'Alerta Zabbix - Novo Chamado: #' + tNumber)
          n.set('message', tTitle)
          n.set('type', 'Atribuição')
          n.set('read', false)
          $app.save(n)
        } catch (_) {}
      }
    } catch (err) {
      $app.logger().warn('Zabbix: falha ao notificar operadores da fila', 'error', err.message)
    }
  }

  // Vínculo CMDB: equipments por hostname/ip_address primeiro, fallback
  // configuration_items por name.
  const findAssetIds = function (host, hostIp) {
    const result = { equipmentId: '', configurationItemId: '' }
    const h = (host || '').trim()
    const ip = (hostIp || '').trim()
    try {
      if (h) {
        const eq = $app.findRecordsByFilter(
          'equipments',
          "hostname = '" + h.replace(/'/g, "\\'") + "'",
          '-updated',
          1,
          0,
        )
        if (eq && eq.length > 0) {
          result.equipmentId = eq[0].id
        } else {
          const eqName = $app.findRecordsByFilter(
            'equipments',
            "name = '" + h.replace(/'/g, "\\'") + "'",
            '-updated',
            1,
            0,
          )
          if (eqName && eqName.length > 0) result.equipmentId = eqName[0].id
        }
      }
      if (!result.equipmentId && ip) {
        const eqIp = $app.findRecordsByFilter(
          'equipments',
          "ip_address = '" + ip.replace(/'/g, "\\'") + "'",
          '-updated',
          1,
          0,
        )
        if (eqIp && eqIp.length > 0) result.equipmentId = eqIp[0].id
      }
    } catch (err) {
      $app.logger().warn('Zabbix: falha na busca de ativo em equipments', 'error', err.message)
    }
    try {
      if (!result.equipmentId && h) {
        const ci = $app.findRecordsByFilter(
          'configuration_items',
          "name = '" + h.replace(/'/g, "\\'") + "'",
          '-updated',
          1,
          0,
        )
        if (ci && ci.length > 0) result.configurationItemId = ci[0].id
      }
    } catch (err) {
      $app
        .logger()
        .warn('Zabbix: falha na busca de ativo em configuration_items', 'error', err.message)
    }
    return result
  }

  const logIngest = function (col, data) {
    try {
      const rec = new Record(col)
      rec.set('event_id', data.eventId || '')
      rec.set('host', data.host || '')
      rec.set('host_ip', data.hostIp || '')
      rec.set('trigger_name', data.triggerName || '')
      rec.set('severity', data.severity || 0)
      rec.set('event_value', data.eventValue || '')
      rec.set('result', data.result || '')
      rec.set('detail', (data.detail || '').substring(0, 500))
      rec.set('ticket_id', data.ticketId || '')
      rec.set('ticket_number', data.ticketNumber || '')
      rec.set('source_ip', data.sourceIp || '')
      $app.save(rec)
    } catch (err) {
      $app.logger().warn('Zabbix: falha ao registrar log de ingestão', 'error', err.message)
    }
  }

  try {
    // 1. Carregar configurações do sistema
    let sysSettings = null
    try {
      sysSettings = $app.findFirstRecordByFilter('system_settings', 'key = "global"', '', 0, 0)
    } catch (_) {}

    if (!sysSettings) {
      return e.json(503, {
        ok: false,
        error: 'system_settings não inicializado',
      })
    }

    const zabbixEnabled = sysSettings.get('zabbix_enabled')
    if (zabbixEnabled === false) {
      return e.json(200, {
        ok: false,
        message: 'Integração Zabbix desativada nas configurações.',
      })
    }

    // 2. Validar token (401 sem gravar nada)
    const expectedToken = (sysSettings.getString('zabbix_webhook_token') || '').trim()
    const queryToken = (e.request.url.query().get('token') || '').trim()
    const headerToken = (e.request.header.get('X-Zabbix-Token') || '').trim()
    const providedToken = queryToken || headerToken

    if (!expectedToken || !providedToken || expectedToken !== providedToken) {
      $app.logger().warn('Zabbix Webhook: token inválido ou ausente')
      return e.json(401, {
        ok: false,
        error: 'Token de autenticação Zabbix inválido ou ausente.',
      })
    }

    // 3. Parse tolerante do payload Zabbix (JSON body; aceita aliases)
    const payload = {}
    if (e.request.method === 'POST') {
      try {
        const rawBody = e.requestInfo().body
        if (rawBody && typeof rawBody === 'object') {
          for (let k in rawBody) {
            payload[String(k).toLowerCase()] = rawBody[k]
          }
        }
      } catch (_) {}
    }
    // Complemento com query params (menor precedência, só preenche vazio)
    const query = e.request.url.query()
    for (let k of query.keys()) {
      const key = k.toLowerCase()
      if (payload[key] === undefined || payload[key] === '') payload[key] = query.get(k)
    }

    const str = function (v) {
      if (v === null || v === undefined) return ''
      if (typeof v === 'object') {
        try {
          return String(v.name || v.host || v.value || JSON.stringify(v))
        } catch (_) {
          return ''
        }
      }
      return String(v).trim()
    }

    const eventId = str(payload.event_id || payload.eventid || payload.id)
    // Host: payload.host pode ser objeto {name, ip} ou string; aceita aliases
    let host = ''
    let hostIp = ''
    const hostField = payload.host
    if (hostField && typeof hostField === 'object') {
      host = str(hostField.name || hostField.host || hostField.hostname)
      hostIp = str(hostField.ip || hostField.ipaddress)
    } else {
      host = str(hostField)
    }
    if (!host) host = str(payload.hostname || payload['host.name'] || payload.hostid)
    if (!hostIp) {
      hostIp = str(payload['host.ip'] || payload.hostip || payload.ip || payload.ipaddress)
    }

    const triggerName = str(
      payload.trigger_name ||
        payload.triggername ||
        payload.trigger ||
        payload['trigger.name'] ||
        payload.event_name ||
        payload.eventname,
    )
    const severityRaw = payload.severity !== undefined ? payload.severity : payload.nseverities
    const severityNum = parseInt(String(severityRaw === undefined ? '' : severityRaw), 10)
    const eventValue = str(
      payload.event_value || payload.eventvalue || payload.value || payload.status,
    )
    const message = str(
      payload.message ||
        payload.msg ||
        payload.lastmessage ||
        payload.event_opdata ||
        payload.opdata,
    )
    const datetime = str(
      payload.datetime || payload.date || payload.time || payload.clock || new Date().toISOString(),
    )

    if (!host && !triggerName && !eventId) {
      return e.json(400, {
        ok: false,
        error: 'Payload Zabbix sem host, trigger ou event_id identificáveis.',
      })
    }

    const dedupeKey =
      'zabbix::' + (host || 'unknown-host') + '::' + (triggerName || 'unknown-trigger')
    const resolved = isResolvedEvent(
      eventValue,
      str(payload.severity_name || payload.severityname),
      message,
    )

    $app
      .logger()
      .info(
        'Zabbix Webhook recebido',
        'dedupeKey',
        dedupeKey,
        'eventId',
        eventId,
        'resolved',
        resolved,
      )

    const defaultPriority = sysSettings.getString('zabbix_default_priority') || ''
    const defaultQueueId = sysSettings.getString('zabbix_default_queue')
    const defaultCategoryId = sysSettings.getString('zabbix_default_category')
    // Empresa padrão: zabbix_default_company → prtg_default_company (padrão PRTG existente)
    let targetCompanyId = sysSettings.getString('zabbix_default_company')
    if (!targetCompanyId) targetCompanyId = sysSettings.getString('prtg_default_company')
    const dedupHours = sysSettings.getInt('zabbix_dedup_hours') || 24

    if (!targetCompanyId) {
      try {
        const firstComp = $app.findFirstRecordByFilter('companies', 'id != ""', '+name', 0, 0)
        if (firstComp) targetCompanyId = firstComp.id
      } catch (_) {}
    }

    const logCol = $app.findCollectionByNameOrId('zabbix_ingest_log')
    const sourceIp = (e.requestInfo().context || {}).remoteIp || ''

    const openTicket = findOpenTicketForHostTrigger(dedupeKey, dedupHours)

    // 4. Cenário RESOLVED: acompanhamento sem fechar o chamado
    if (resolved) {
      if (openTicket) {
        const content =
          'Evento RESOLVED do Zabbix: ' +
          (triggerName || 'trigger') +
          '\n\n' +
          'Host: ' +
          (host || 'N/A') +
          (hostIp ? ' (' + hostIp + ')' : '') +
          '\n' +
          (message ? 'Mensagem: ' + message + '\n' : '') +
          'Data/Hora: ' +
          datetime

        const interactionCreated = createTicketInteraction(openTicket.id, content, 'Público')

        logIngest(logCol, {
          eventId: eventId,
          host: host,
          hostIp: hostIp,
          triggerName: triggerName,
          severity: isNaN(severityNum) ? 0 : severityNum,
          eventValue: eventValue || 'RESOLVED',
          result: interactionCreated ? 'resolved_accompaniment' : 'resolved_no_system_user',
          detail:
            'Acompanhamento registrado no chamado sem fechá-lo' +
            (interactionCreated ? '' : ' (sem usuário de sistema para author)'),
          ticketId: openTicket.id,
          ticketNumber: openTicket.getString('number'),
          sourceIp: sourceIp,
        })

        return e.json(200, {
          ok: true,
          action: 'resolved_accompaniment',
          ticket_id: openTicket.id,
          ticket_number: openTicket.getString('number'),
          host: dedupeKey,
          message: 'Acompanhamento do evento resolved registrado no chamado vinculado.',
        })
      }

      logIngest(logCol, {
        eventId: eventId,
        host: host,
        hostIp: hostIp,
        triggerName: triggerName,
        severity: isNaN(severityNum) ? 0 : severityNum,
        eventValue: eventValue || 'RESOLVED',
        result: 'resolved_without_ticket',
        detail: 'Evento resolved recebido sem chamado aberto vinculado',
        sourceIp: sourceIp,
      })

      return e.json(200, {
        ok: true,
        action: 'none',
        host: dedupeKey,
        message: 'Evento resolved recebido, mas não havia chamado aberto vinculado.',
      })
    }

    // 5. Cenário ALERTA (PROBLEM): dedupe host+trigger agrupa no chamado aberto
    if (openTicket) {
      const content =
        'Alerta repetido do monitoramento Zabbix: ' +
        (triggerName || 'trigger') +
        '\n\n' +
        'Host: ' +
        (host || 'N/A') +
        (hostIp ? ' (' + hostIp + ')' : '') +
        '\n' +
        'Severidade: ' +
        (isNaN(severityNum) ? String(severityRaw || 'N/A') : severityNum) +
        '\n' +
        (message ? 'Mensagem: ' + message + '\n' : '') +
        (eventId ? 'Event ID: ' + eventId + '\n' : '') +
        'Data/Hora: ' +
        datetime

      const interactionCreated = createTicketInteraction(openTicket.id, content, 'Público')

      logIngest(logCol, {
        eventId: eventId,
        host: host,
        hostIp: hostIp,
        triggerName: triggerName,
        severity: isNaN(severityNum) ? 0 : severityNum,
        eventValue: eventValue,
        result: interactionCreated ? 'deduplicated' : 'deduplicated_no_system_user',
        detail:
          'Alerta repetido agrupado como acompanhamento no chamado aberto' +
          (interactionCreated ? '' : ' (sem usuário de sistema para author)'),
        ticketId: openTicket.id,
        ticketNumber: openTicket.getString('number'),
        sourceIp: sourceIp,
      })

      return e.json(200, {
        ok: true,
        action: 'interaction_added',
        ticket_id: openTicket.id,
        ticket_number: openTicket.getString('number'),
        host: dedupeKey,
        message: 'Alerta repetido: acompanhamento registrado no chamado já em aberto.',
      })
    }

    // 6. Criar NOVO chamado automático
    const ticketsCol = $app.findCollectionByNameOrId('tickets')
    const newTicket = new Record(ticketsCol)

    const titlePrefix =
      '[Zabbix] ' + (host ? host + ' - ' : '') + (triggerName || 'Alerta de Monitoramento')
    const ticketTitle =
      titlePrefix.length > 150 ? titlePrefix.substring(0, 147) + '...' : titlePrefix

    const fullDescription =
      'Alerta automático gerado pela ferramenta de monitoramento Zabbix.\n\n' +
      '• Host: ' +
      (host || 'Não informado') +
      (hostIp ? ' (IP: ' + hostIp + ')' : '') +
      '\n' +
      '• Trigger: ' +
      (triggerName || 'Não informada') +
      '\n' +
      '• Severidade: ' +
      (isNaN(severityNum) ? String(severityRaw || 'N/A') : severityNum) +
      '\n' +
      '• Event ID: ' +
      (eventId || 'N/A') +
      '\n' +
      '• Mensagem do Alerta: ' +
      (message || 'Sem mensagem adicional') +
      '\n' +
      '• Data e Hora do Alerta: ' +
      datetime +
      '\n'

    newTicket.set('title', ticketTitle)
    newTicket.set('description', fullDescription)
    newTicket.set('source', 'Zabbix')
    newTicket.set('monitoring_source', 'Zabbix')
    newTicket.set('monitoring_sensor_id', dedupeKey)
    newTicket.set('monitoring_device', host)
    newTicket.set('status', 'Novo')
    newTicket.set('priority', defaultPriority || mapSeverityToPriority(severityRaw))
    newTicket.set('type', 'Incidente')
    newTicket.set('requester_name', 'Monitoramento Zabbix')
    newTicket.set('requester_email', 'zabbix-alerts@monitoramento.local')

    if (targetCompanyId) newTicket.set('company', targetCompanyId)
    if (defaultQueueId) newTicket.set('queue', defaultQueueId)
    if (defaultCategoryId) newTicket.set('category', defaultCategoryId)

    const assets = findAssetIds(host, hostIp)
    if (assets.equipmentId) newTicket.set('equipment', assets.equipmentId)
    if (assets.configurationItemId) newTicket.set('configuration_item', assets.configurationItemId)

    $app.save(newTicket)

    const createdNumber = newTicket.getString('number')
    $app
      .logger()
      .info(
        'Novo chamado Zabbix aberto com sucesso',
        'ticketId',
        newTicket.id,
        'number',
        createdNumber,
      )

    recordTicketHistory(newTicket.id, 'Abertura Automática (Zabbix)', 'status', '', 'Novo')
    notifyQueueOperators(defaultQueueId, newTicket)

    logIngest(logCol, {
      eventId: eventId,
      host: host,
      hostIp: hostIp,
      triggerName: triggerName,
      severity: isNaN(severityNum) ? 0 : severityNum,
      eventValue: eventValue || 'PROBLEM',
      result: 'ticket_created',
      detail:
        'Chamado criado automaticamente' +
        (assets.equipmentId
          ? ' com ativo vinculado (equipment)'
          : assets.configurationItemId
            ? ' com ativo vinculado (configuration_item)'
            : ''),
      ticketId: newTicket.id,
      ticketNumber: createdNumber,
      sourceIp: sourceIp,
    })

    return e.json(200, {
      ok: true,
      action: 'ticket_created',
      ticket_id: newTicket.id,
      ticket_number: createdNumber,
      host: dedupeKey,
      message: 'Chamado aberto automaticamente pelo alerta do Zabbix.',
    })
  } catch (err) {
    $app.logger().error('Zabbix Webhook erro geral', 'error', err.message)
    return e.json(200, {
      ok: false,
      error: 'Erro no processamento do webhook Zabbix: ' + err.message,
    })
  }
})
