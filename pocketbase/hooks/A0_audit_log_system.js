// ============================================================================
// A0_audit_log_system — Captura global de auditoria (LOG DE AUDITORIA)
// ----------------------------------------------------------------------------
// Regras do JSVM deste projeto: lógica 100% INLINE nos callbacks (sem helpers
// globais); Record usa `.id` (NUNCA `.getId()`).
//
// - Captura criação/atualização/exclusão de TODAS as coleções (wildcard),
//   respeitando audit_settings (key='global'): ligado/desligado, origens
//   (operador/automacao/agente/sistema) e coleções monitoradas.
// - Origem: autenticado = operador; sem auth = sistema; coleções marcadas como
//   automação/autonoma do sistema (ver AUTONOMOUS_COLLECTIONS) = automacao;
//   registros escritos por agentes de IA = agente (marcado pelos próprios
//   hooks de agente via campo interno _audit_source).
// - Anti-loop: ignora audit_logs, audit_settings e system_settings.
// - Privacidade: campos com /password|senha|token|secret|credential|apikey/i
//   nunca são gravados no log (nem valor antigo, nem novo).
// - Falha de log NUNCA aborta a operação original (try/catch em tudo).
// - Cron diário de retenção apaga logs mais antigos que retention_days.
// ============================================================================

onRecordAfterCreateSuccess(function (e) {
  try {
    // ---------- configurações (falha => padrão seguro: ligado, tudo) ----------
    var enabled = true
    var logOperador = true
    var logAgente = true
    var logSistema = true
    var tracked = null
    try {
      var sRec = $app.findFirstRecordByFilter('audit_settings', "key = 'global'")
      enabled = sRec.getBool('enabled')
      logOperador = sRec.getBool('log_operador')
      logAgente = sRec.getBool('log_agente')
      logSistema = sRec.getBool('log_sistema')
      try {
        var raw = sRec.getString('tracked_collections')
        if (raw) {
          var parsed = JSON.parse(raw)
          if (Object.prototype.toString.call(parsed) === '[object Array]' && parsed.length > 0) {
            tracked = parsed
          }
        }
      } catch (_) {}
    } catch (_) {}
    if (!enabled) return e.next()

    var record = e.record
    if (!record) return e.next()
    var colName = ''
    try {
      colName = record.collection().name
    } catch (_) {
      return e.next()
    }
    // Anti-loop: nunca auditar as próprias coleções de auditoria/configuração
    if (colName === 'audit_logs' || colName === 'audit_settings' || colName === 'system_settings') {
      return e.next()
    }

    // Origem: agente IA marca com _audit_source='agente' no próprio registro
    // (antes de salvar) ou no registro ORIGINAL do evento; com auth = operador;
    // sem auth = sistema/automação (hooks e crons do próprio PocketBase).
    var origin = 'sistema'
    if (e.auth) {
      origin = 'operador'
    } else {
      try {
        var srcMark = record.getString('_audit_source')
        if (srcMark === 'agente') origin = 'agente'
      } catch (_) {}
    }
    if (origin === 'operador' && !logOperador) return e.next()
    if ((origin === 'sistema' || origin === 'automacao') && !logSistema) return e.next()
    if (origin === 'agente' && !logAgente) return e.next()

    // Filtro por coleções monitoradas
    if (tracked) {
      var isTracked = false
      for (var t = 0; t < tracked.length; t++) {
        var item = tracked[t]
        if (item && item.collection === colName && item.enabled !== false) {
          isTracked = true
          break
        }
      }
      if (!isTracked) return e.next()
    }

    // ---------- autor / papel ----------
    var actorName = 'Sistema'
    var actorRole = 'sistema'
    if (e.auth) {
      try {
        actorName =
          e.auth.getString('name') ||
          (e.auth.getString('first_name') + ' ' + e.auth.getString('last_name')).trim() ||
          e.auth.getString('email') ||
          e.auth.id
      } catch (_) {
        actorName = e.auth.id
      }
      try {
        actorRole = e.auth.getString('role') || 'operador'
      } catch (_) {}
    } else if (origin === 'agente') {
      actorName = 'Agente IA'
      actorRole = 'agente'
    }

    // ---------- rótulo da entidade ----------
    var entityLabel = ''
    var labelFields = ['name', 'title', 'subject', 'summary', 'label', 'username', 'email', 'code']
    for (var lf = 0; lf < labelFields.length; lf++) {
      try {
        var lv = record.getString(labelFields[lf])
        if (lv) {
          entityLabel = lv
          break
        }
      } catch (_) {}
    }
    if (!entityLabel) entityLabel = record.id

    // ---------- diff antes/depois (sem campos sensíveis) ----------
    var newVals = {}
    var changed = 0
    try {
      var fields = record.collection().fields
      for (var i = 0; i < fields.length; i++) {
        var fname = ''
        try {
          fname = fields[i].name
        } catch (_) {
          continue
        }
        if (!fname || fname === 'updated' || fname === 'created') continue
        if (/password|senha|token|secret|credential|apikey|api_key/i.test(fname)) continue
        var newVal = ''
        try {
          newVal = String(record.getString(fname))
        } catch (_) {}
        if (newVal) {
          if (newVal.length > 1500) newVal = newVal.substring(0, 1500) + '…'
          newVals[fname] = newVal
          changed++
        }
      }
    } catch (diffErr) {
      console.log('audit_logs: diff de criação em ' + colName + ' falhou: ' + diffErr)
    }
    var description = 'Criou ' + colName + ' "' + entityLabel + '"'

    try {
      var auditCol = $app.findCollectionByNameOrId('audit_logs')
      var log = new Record(auditCol)
      log.set('action', 'Criou registro')
      log.set('entity_type', colName)
      log.set('entity_id', record.id)
      log.set('description', description)
      log.set('old_values', '{}')
      log.set('new_values', JSON.stringify(newVals))
      log.set('origin', origin)
      log.set('action_type', 'criacao')
      log.set('entity_collection', colName)
      log.set('entity_label', entityLabel)
      log.set('actor_name', actorName)
      log.set('actor_role', actorRole)
      try {
        if (e.auth) log.set('user', e.auth.id)
        if (e.httpContext && e.httpContext.remoteAddr())
          log.set('ip_address', e.httpContext.remoteAddr())
        if (e.httpContext && e.httpContext.request())
          log.set('user_agent', e.httpContext.request().header.get('User-Agent'))
      } catch (_) {}
      $app.save(log)
    } catch (saveErr) {
      // Falha de log nunca aborta a operação original
      console.log('audit_logs: falha ao gravar criação em ' + colName + ': ' + saveErr)
    }
    return e.next()
  } catch (err) {
    console.log('audit_logs: erro na captura de criação: ' + err)
    return e.next()
  }
}, '*')

onRecordAfterUpdateSuccess(function (e) {
  try {
    // ---------- configurações (falha => padrão seguro: ligado, tudo) ----------
    var enabled = true
    var logOperador = true
    var logAgente = true
    var logSistema = true
    var tracked = null
    try {
      var sRec = $app.findFirstRecordByFilter('audit_settings', "key = 'global'")
      enabled = sRec.getBool('enabled')
      logOperador = sRec.getBool('log_operador')
      logAgente = sRec.getBool('log_agente')
      logSistema = sRec.getBool('log_sistema')
      try {
        var raw = sRec.getString('tracked_collections')
        if (raw) {
          var parsed = JSON.parse(raw)
          if (Object.prototype.toString.call(parsed) === '[object Array]' && parsed.length > 0) {
            tracked = parsed
          }
        }
      } catch (_) {}
    } catch (_) {}
    if (!enabled) return e.next()

    var record = e.record
    if (!record) return e.next()
    var colName = ''
    try {
      colName = record.collection().name
    } catch (_) {
      return e.next()
    }
    if (colName === 'audit_logs' || colName === 'audit_settings' || colName === 'system_settings') {
      return e.next()
    }

    var origin = 'sistema'
    if (e.auth) {
      origin = 'operador'
    } else {
      try {
        var srcMark = record.getString('_audit_source')
        if (srcMark === 'agente') origin = 'agente'
      } catch (_) {}
    }
    if (origin === 'operador' && !logOperador) return e.next()
    if ((origin === 'sistema' || origin === 'automacao') && !logSistema) return e.next()
    if (origin === 'agente' && !logAgente) return e.next()

    if (tracked) {
      var isTracked = false
      for (var t = 0; t < tracked.length; t++) {
        var item = tracked[t]
        if (item && item.collection === colName && item.enabled !== false) {
          isTracked = true
          break
        }
      }
      if (!isTracked) return e.next()
    }

    var actorName = 'Sistema'
    var actorRole = 'sistema'
    if (e.auth) {
      try {
        actorName =
          e.auth.getString('name') ||
          (e.auth.getString('first_name') + ' ' + e.auth.getString('last_name')).trim() ||
          e.auth.getString('email') ||
          e.auth.id
      } catch (_) {
        actorName = e.auth.id
      }
      try {
        actorRole = e.auth.getString('role') || 'operador'
      } catch (_) {}
    } else if (origin === 'agente') {
      actorName = 'Agente IA'
      actorRole = 'agente'
    }

    var entityLabel = ''
    var labelFields = ['name', 'title', 'subject', 'summary', 'label', 'username', 'email', 'code']
    for (var lf = 0; lf < labelFields.length; lf++) {
      try {
        var lv = record.getString(labelFields[lf])
        if (lv) {
          entityLabel = lv
          break
        }
      } catch (_) {}
    }
    if (!entityLabel) entityLabel = record.id

    var oldVals = {}
    var newVals = {}
    var changed = 0
    var original = null
    try {
      original = record.original()
    } catch (_) {}
    try {
      var fields = record.collection().fields
      for (var i = 0; i < fields.length; i++) {
        var fname = ''
        try {
          fname = fields[i].name
        } catch (_) {
          continue
        }
        if (!fname || fname === 'updated' || fname === 'created') continue
        if (/password|senha|token|secret|credential|apikey|api_key/i.test(fname)) continue
        var oldVal = ''
        var newVal = ''
        try {
          oldVal = original ? String(original.getString(fname)) : ''
        } catch (_) {}
        try {
          newVal = String(record.getString(fname))
        } catch (_) {}
        if (oldVal === newVal) continue
        if (oldVal.length > 1500) oldVal = oldVal.substring(0, 1500) + '…'
        if (newVal.length > 1500) newVal = newVal.substring(0, 1500) + '…'
        oldVals[fname] = oldVal
        newVals[fname] = newVal
        changed++
      }
    } catch (diffErr) {
      console.log('audit_logs: diff de atualização em ' + colName + ' falhou: ' + diffErr)
    }
    if (changed === 0) return e.next()
    var description =
      'Atualizou ' + colName + ' "' + entityLabel + '" (' + changed + ' campo(s) alterado(s))'

    try {
      var auditCol = $app.findCollectionByNameOrId('audit_logs')
      var log = new Record(auditCol)
      log.set('action', 'Atualizou registro')
      log.set('entity_type', colName)
      log.set('entity_id', record.id)
      log.set('description', description)
      log.set('old_values', JSON.stringify(oldVals))
      log.set('new_values', JSON.stringify(newVals))
      log.set('origin', origin)
      log.set('action_type', 'atualizacao')
      log.set('entity_collection', colName)
      log.set('entity_label', entityLabel)
      log.set('actor_name', actorName)
      log.set('actor_role', actorRole)
      try {
        if (e.auth) log.set('user', e.auth.id)
        if (e.httpContext && e.httpContext.remoteAddr())
          log.set('ip_address', e.httpContext.remoteAddr())
        if (e.httpContext && e.httpContext.request())
          log.set('user_agent', e.httpContext.request().header.get('User-Agent'))
      } catch (_) {}
      $app.save(log)
    } catch (saveErr) {
      console.log('audit_logs: falha ao gravar atualização em ' + colName + ': ' + saveErr)
    }
    return e.next()
  } catch (err) {
    console.log('audit_logs: erro na captura de atualização: ' + err)
    return e.next()
  }
}, '*')

onRecordAfterDeleteSuccess(function (e) {
  try {
    var record = e.record
    if (!record) return e.next()
    var colName = ''
    try {
      colName = record.collection().name
    } catch (_) {
      return e.next()
    }
    if (colName === 'audit_logs' || colName === 'audit_settings' || colName === 'system_settings') {
      return e.next()
    }

    var enabled = true
    var logOperador = true
    var logAgente = true
    var logSistema = true
    var tracked = null
    var sRec = null
    try {
      sRec = $app.findFirstRecordByFilter('audit_settings', "key = 'global'")
      if (sRec) {
        enabled = sRec.getBool('enabled')
        logOperador = sRec.getBool('log_operador')
        logAgente = sRec.getBool('log_agente')
        logSistema = sRec.getBool('log_sistema')
        try {
          var raw = sRec.getString('tracked_collections')
          if (raw) {
            var parsed = JSON.parse(raw)
            if (Object.prototype.toString.call(parsed) === '[object Array]' && parsed.length > 0) {
              tracked = parsed
            }
          }
        } catch (_) {}
      }
    } catch (_) {}
    if (!enabled) return e.next()

    var origin = 'sistema'
    if (e.auth) {
      origin = 'operador'
    } else {
      try {
        var srcMark = record.getString('_audit_source')
        if (srcMark === 'agente') origin = 'agente'
      } catch (_) {}
    }
    if (origin === 'operador' && !logOperador) return e.next()
    if ((origin === 'sistema' || origin === 'automacao') && !logSistema) return e.next()
    if (origin === 'agente' && !logAgente) return e.next()

    if (tracked) {
      var isTracked = false
      for (var t = 0; t < tracked.length; t++) {
        var item = tracked[t]
        if (item && item.collection === colName && item.enabled !== false) {
          isTracked = true
          break
        }
      }
      if (!isTracked) return e.next()
    }

    var actorName = 'Sistema'
    var actorRole = 'sistema'
    if (e.auth) {
      try {
        actorName =
          e.auth.getString('name') ||
          (e.auth.getString('first_name') + ' ' + e.auth.getString('last_name')).trim() ||
          e.auth.getString('email') ||
          e.auth.id
      } catch (_) {
        actorName = e.auth.id
      }
      try {
        actorRole = e.auth.getString('role') || 'operador'
      } catch (_) {}
    }

    var entityLabel = ''
    var labelFields = ['name', 'title', 'subject', 'summary', 'label', 'username', 'email', 'code']
    for (var lf = 0; lf < labelFields.length; lf++) {
      try {
        var lv = record.getString(labelFields[lf])
        if (lv) {
          entityLabel = lv
          break
        }
      } catch (_) {}
    }
    if (!entityLabel) entityLabel = record.id

    // exclusão: guarda o estado anterior (sem campos sensíveis)
    var oldVals = {}
    try {
      var fields = record.collection().fields
      for (var i = 0; i < fields.length; i++) {
        var fname = ''
        try {
          fname = fields[i].name
        } catch (_) {
          continue
        }
        if (!fname || fname === 'updated' || fname === 'created') continue
        if (/password|senha|token|secret|credential|apikey|api_key/i.test(fname)) continue
        var oldVal = ''
        try {
          oldVal = String(record.getString(fname))
        } catch (_) {}
        if (!oldVal) continue
        if (oldVal.length > 1500) oldVal = oldVal.substring(0, 1500) + '…'
        oldVals[fname] = oldVal
      }
    } catch (diffErr) {
      console.log('audit_logs: diff de exclusão em ' + colName + ' falhou: ' + diffErr)
    }
    var description = 'Excluiu ' + colName + ' "' + entityLabel + '"'

    try {
      var auditCol = $app.findCollectionByNameOrId('audit_logs')
      var log = new Record(auditCol)
      log.set('action', 'Excluiu registro')
      log.set('entity_type', colName)
      log.set('entity_id', record.id)
      log.set('description', description)
      log.set('old_values', JSON.stringify(oldVals))
      log.set('new_values', '{}')
      log.set('origin', origin)
      log.set('action_type', 'exclusao')
      log.set('entity_collection', colName)
      log.set('entity_label', entityLabel)
      log.set('actor_name', actorName)
      log.set('actor_role', actorRole)
      try {
        if (e.auth) log.set('user', e.auth.id)
        if (e.httpContext && e.httpContext.remoteAddr())
          log.set('ip_address', e.httpContext.remoteAddr())
        if (e.httpContext && e.httpContext.request())
          log.set('user_agent', e.httpContext.request().header.get('User-Agent'))
      } catch (_) {}
      $app.save(log)
    } catch (saveErr) {
      console.log('audit_logs: falha ao gravar exclusão em ' + colName + ': ' + saveErr)
    }
    return e.next()
  } catch (err) {
    console.log('audit_logs: erro na captura de exclusão: ' + err)
    return e.next()
  }
}, '*')

cronAdd('audit_log_retention', '0 4 * * *', function () {
  try {
    var days = 90
    try {
      var sRec = $app.findFirstRecordByFilter('audit_settings', "key = 'global'")
      var d = sRec.getInt('retention_days')
      if (d > 0) days = d
      if (!sRec.getBool('enabled')) return
    } catch (_) {}
    var cutoff = new Date(Date.now() - days * 86400000)
      .toISOString()
      .replace('T', ' ')
      .substring(0, 19)
    $app
      .db()
      .newQuery('DELETE FROM audit_logs WHERE created < {:cutoff}')
      .bind({ cutoff: cutoff })
      .execute()
    console.log('audit_logs: retenção aplicada (removidos anteriores a ' + cutoff + ')')
  } catch (err) {
    console.log('audit_logs: erro na retenção: ' + err)
  }
})
