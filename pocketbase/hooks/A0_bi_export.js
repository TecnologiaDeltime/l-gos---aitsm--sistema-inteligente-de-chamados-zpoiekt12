// ============================================================================
// A0_bi_export.js — Exportação de dados para BI (LÓGOS AITSM)
//
// Seções do JSON: chamados, clientes, contratos, periodos_horas, equipamentos.
// Filtro ?from=&to=: aplica-se SOMENTE a chamados (data de criação).
// Equipamentos (e as demais seções) vêm sempre completos — BI faz snapshot.
// O comportamento é ecoado em resumo.periodo_filtro.aplica_a ('chamados').
//
// Rota:
//   GET /backend/v1/export/bi?from=AAAA-MM-DD&to=AAAA-MM-DD
//
// Autenticação: header `Authorization: Bearer <token>` (token de API semeado
// em system_settings.bi_export_token pela migração 0742). Fallback prático
// (mesmo padrão do webhook PRTG deste projeto): query param ?token=<token>.
// Sem token ou token inválido → 401 sem vazar dados.
//
// IMPORTANTE (runtime Goja/PocketBase): cada callback roda numa POOL DE VM
// SEPARADA — nada de funções top-level ou globalThis. TODA a lógica vive
// INLINE dentro da callback (padrão A2/A9).
// ============================================================================

routerAdd('GET', '/backend/v1/export/bi', (e) => {
  // ---------- autenticação por token ----------
  var rawAuth = ''
  try {
    rawAuth = String(e.request.header.get('Authorization') || '')
  } catch (_) {}
  var providedToken = rawAuth.replace(/^Bearer\s+/i, '').trim()

  // fallback: ?token= (padrão PRTG já usado neste projeto)
  if (!providedToken) {
    try {
      var q0 = e.requestInfo().query
      if (q0) {
        if (typeof q0.get === 'function') providedToken = String(q0.get('token') || '').trim()
        else providedToken = String(q0.token || '').trim()
      }
    } catch (_) {}
  }

  if (!providedToken) {
    return e.json(401, {
      error:
        'Token de API ausente. Envie o header Authorization: Bearer <token> ou ?token=<token>.',
    })
  }

  var expectedToken = ''
  try {
    // Gotcha JSVM: findFirstRecordByFilter com SOMENTE 2 args (args extras falham em silêncio)
    var sysRec = $app.findFirstRecordByFilter('system_settings', 'key = "global"')
    if (sysRec) {
      expectedToken = String(sysRec.getString('bi_export_token') || '').trim()
    }
  } catch (_) {
    expectedToken = ''
  }

  if (!expectedToken || providedToken.length !== expectedToken.length) {
    return e.json(401, { error: 'Token de API inválido.' })
  }
  var diff = 0
  for (var ti = 0; ti < providedToken.length; ti++) {
    diff |= providedToken.charCodeAt(ti) ^ expectedToken.charCodeAt(ti)
  }
  if (diff !== 0) {
    return e.json(401, { error: 'Token de API inválido.' })
  }

  // ---------- filtro de período (query params from / to) ----------
  var fromRaw = ''
  var toRaw = ''
  try {
    var q = e.requestInfo().query
    if (q) {
      if (typeof q.get === 'function') {
        fromRaw = String(q.get('from') || '').trim()
        toRaw = String(q.get('to') || '').trim()
      } else {
        fromRaw = String(q.from || '').trim()
        toRaw = String(q.to || '').trim()
      }
    }
  } catch (_) {}

  var isoDate = /^\d{4}-\d{2}-\d{2}$/
  var fromIso = null
  var toIso = null
  if (fromRaw) {
    if (!isoDate.test(fromRaw)) {
      return e.json(400, { error: 'Parâmetro from inválido. Use AAAA-MM-DD.' })
    }
    fromIso = fromRaw + ' 00:00:00.000Z'
  }
  if (toRaw) {
    if (!isoDate.test(toRaw)) {
      return e.json(400, { error: 'Parâmetro to inválido. Use AAAA-MM-DD.' })
    }
    toIso = toRaw + ' 23:59:59.999Z'
  }

  var ticketFilter = 'id != ""'
  if (fromIso && toIso) {
    ticketFilter = "created >= '" + fromIso + "' && created <= '" + toIso + "'"
  } else if (fromIso) {
    ticketFilter = "created >= '" + fromIso + "'"
  } else if (toIso) {
    ticketFilter = "created <= '" + toIso + "'"
  }

  // ---------- helpers de formatação ----------
  var fmtIso = function (rec, field) {
    try {
      var dt = rec.getDateTime(field)
      if (!dt) return null
      var s = String(dt)
      if (!s) return null
      s = s.replace(' ', 'T')
      return s.indexOf('Z') === -1 ? s + 'Z' : s
    } catch (_) {
      return null
    }
  }

  var fmtDateOnly = function (rec, field) {
    try {
      var dt = rec.getDateTime(field)
      if (!dt) return null
      var s = String(dt)
      return s ? s.substring(0, 10) : null
    } catch (_) {
      return null
    }
  }

  var num = function (rec, field) {
    try {
      return rec.getFloat(field)
    } catch (_) {
      return 0
    }
  }

  var boolVal = function (rec, field) {
    try {
      return rec.getBool(field)
    } catch (_) {
      return false
    }
  }

  var str = function (rec, field) {
    try {
      var v = String(rec.getString(field) || '').trim()
      return v || null
    } catch (_) {
      return null
    }
  }

  // leitura paginada (lotes de 500) — onRow não deve lançar
  var readAll = function (collection, filter, sort, onRow) {
    var total = 0
    var offset = 0
    var batch = 500
    while (true) {
      var rows = []
      try {
        rows = $app.findRecordsByFilter(collection, filter, sort, batch, offset)
      } catch (err) {
        $app
          .logger()
          .error('bi-export: erro lendo ' + collection, 'error', String(err && err.message))
        break
      }
      for (var i = 0; i < rows.length; i++) {
        try {
          onRow(rows[i])
        } catch (_) {}
      }
      total += rows.length
      if (rows.length < batch) break
      offset += batch
    }
    return total
  }

  // ---------- seção: clientes (companies) ----------
  var companies = []
  var companyNames = {}
  readAll('companies', 'id != ""', 'code', function (rec) {
    var id = rec.id
    var companyName = str(rec, 'trade_name') || str(rec, 'legal_name') || id
    companyNames[id] = companyName
    companies.push({
      id: id,
      code: str(rec, 'code') || null,
      nome: companyName,
      razao_social: str(rec, 'legal_name'),
      cnpj: str(rec, 'document'),
      status: str(rec, 'status'),
      cidade: str(rec, 'address_city'),
      estado: str(rec, 'address_state'),
      email: str(rec, 'email'),
      telefone: str(rec, 'phone'),
      criado_em: fmtIso(rec, 'created'),
      atualizado_em: fmtIso(rec, 'updated'),
    })
  })

  // ---------- seção: contratos ----------
  var contracts = []
  var contractNumbers = {}
  var contractClientNames = {}
  readAll('contracts', 'id != ""', 'created', function (rec) {
    var companyId = str(rec, 'company') || ''
    var contractNumber = str(rec, 'number') || rec.id
    contractNumbers[rec.id] = contractNumber
    contractClientNames[rec.id] = companyNames[companyId] || ''
    contracts.push({
      id: rec.id,
      client_id: companyId || null,
      client_name: companyNames[companyId] || null,
      numero: contractNumber,
      tipo: str(rec, 'type'),
      status: str(rec, 'status'),
      data_inicio: fmtDateOnly(rec, 'start_date'),
      data_fim: fmtDateOnly(rec, 'end_date'),
      horas_mensais: num(rec, 'monthly_hours'),
      horas_nivel1: num(rec, 'hours_level1'),
      horas_nivel2: num(rec, 'hours_level2'),
      horas_nivel3: num(rec, 'hours_level3'),
      horas_backoffice: num(rec, 'hours_backoffice'),
      horas_administrativo: num(rec, 'hours_administrativo'),
      horas_consultoria: num(rec, 'hours_consultoria'),
      horas_acumulativas: boolVal(rec, 'accumulative_hours'),
      sla_resposta_min: num(rec, 'sla_response_time'),
      sla_solucao_min: num(rec, 'sla_solution_time'),
      criado_em: fmtIso(rec, 'created'),
      atualizado_em: fmtIso(rec, 'updated'),
    })
  })

  // ---------- seção: equipamentos (CMDB) ----------
  var unitNames = {}
  var departmentNames = {}
  var loadNames = function (collection) {
    var map = {}
    readAll(collection, 'id != ""', 'created', function (rec) {
      var nm = str(rec, 'name')
      if (nm) map[rec.id] = nm
    })
    return map
  }
  unitNames = loadNames('company_units')
  departmentNames = loadNames('company_departments')

  var equipments = []
  readAll('equipments', 'id != ""', 'created', function (rec) {
    var companyId = str(rec, 'company') || ''
    var unitId = str(rec, 'unit') || ''
    var departmentId = str(rec, 'department') || ''
    // Vínculo com contrato (relation opcional, maxSelect 1 — migração 0743).
    // Em maxSelect 1 o JSVM devolve string (não array) — aceitar os dois formatos.
    var contractId = ''
    var recContract = rec.get('contract')
    if (typeof recContract === 'string' && recContract) contractId = recContract
    else if (recContract && recContract.length) contractId = String(recContract[0])
    var contractNumber = contractNumbers[contractId] || null
    // A coleção contracts NÃO tem campo de nome: rótulo legível derivado de
    // número + nome do cliente (ex.: "0001 · Terramaris").
    var contractLabel = contractNumber
      ? contractClientNames[contractId]
        ? contractNumber + ' · ' + contractClientNames[contractId]
        : contractNumber
      : null
    equipments.push({
      id: rec.id,
      client_id: companyId || null,
      client_name: companyNames[companyId] || null,
      contract_id: contractId || null,
      contract_number: contractNumber,
      contract_name: contractLabel,
      filial_id: unitId || null,
      filial_nome: unitNames[unitId] || null,
      departamento_id: departmentId || null,
      departamento_nome: departmentNames[departmentId] || null,
      nome: str(rec, 'name') || rec.id,
      tipo: str(rec, 'device_type'),
      tipo_categoria: str(rec, 'type'),
      hostname: str(rec, 'hostname'),
      fabricante: str(rec, 'manufacturer'),
      modelo: str(rec, 'model'),
      numero_serie: str(rec, 'serial_number'),
      numero_patrimonio: str(rec, 'patrimony_number'),
      ip: str(rec, 'ip_address'),
      sistema_operacional: str(rec, 'operating_system'),
      processador: str(rec, 'processor'),
      nucleos_processador: str(rec, 'processor_cores'),
      ram_total: str(rec, 'ram_total'),
      armazenamento: str(rec, 'storage'),
      tipo_armazenamento: str(rec, 'storage_type'),
      responsavel: str(rec, 'responsible_user'),
      responsavel_tecnico: str(rec, 'owner'),
      localizacao: str(rec, 'location'),
      status: str(rec, 'status'),
      disponibilidade: str(rec, 'availability_status'),
      garantia_ate: fmtDateOnly(rec, 'warranty_until'),
      fornecedor: str(rec, 'supplier'),
      data_aquisicao: fmtDateOnly(rec, 'acquisition_date'),
      observacoes: str(rec, 'notes'),
      criado_em: fmtIso(rec, 'created'),
      atualizado_em: fmtIso(rec, 'updated'),
    })
  })

  // ---------- seção: períodos de horas (contratada x utilizada por mês) ----------
  var periods = []
  readAll('contract_periods', 'id != ""', '-period_start', function (rec) {
    var contractId = str(rec, 'contract') || ''
    periods.push({
      id: rec.id,
      contract_id: contractId || null,
      contract_number: contractNumbers[contractId] || null,
      period_start: fmtDateOnly(rec, 'period_start'),
      period_end: fmtDateOnly(rec, 'period_end'),
      status: str(rec, 'status'),
      ciclo: num(rec, 'cycle_number'),
      horas_contratadas: num(rec, 'contracted_hours'),
      horas_utilizadas: num(rec, 'consumed_hours'),
      criado_em: fmtIso(rec, 'created'),
      atualizado_em: fmtIso(rec, 'updated'),
    })
  })

  // ---------- seção: chamados (tickets) ----------
  var resolveName = function (collection, id) {
    if (!id) return null
    try {
      var rr = $app.findRecordById(collection, id)
      return str(rr, 'name') || null
    } catch (_) {
      return null
    }
  }

  var tickets = []
  readAll('tickets', ticketFilter, '-created', function (rec) {
    var companyId = str(rec, 'company') || ''
    var contractId = str(rec, 'contract') || ''
    tickets.push({
      id: rec.id,
      numero: str(rec, 'number') || null,
      client_id: companyId || null,
      client_name: companyNames[companyId] || null,
      contract_id: contractId || null,
      contract_number: contractNumbers[contractId] || null,
      titulo: str(rec, 'title'),
      tipo: str(rec, 'type'),
      categoria: resolveName('tkt_categories', str(rec, 'category')),
      subcategoria: resolveName('tkt_categories', str(rec, 'subcategory')),
      fila: resolveName('queues', str(rec, 'queue')),
      status: str(rec, 'status'),
      prioridade: str(rec, 'priority'),
      sla_status: str(rec, 'sla_status'),
      origem: str(rec, 'source'),
      impacto: str(rec, 'impact'),
      urgencia: str(rec, 'urgency'),
      solicitante: str(rec, 'requester_name'),
      email_solicitante: str(rec, 'requester_email'),
      atribuido_a: resolveName('users', str(rec, 'assigned_to')),
      horas_trabalhadas: num(rec, 'work_hours'),
      horas_faturaveis: num(rec, 'billable_hours'),
      horas_nao_faturaveis: num(rec, 'non_billable_hours'),
      sla_resposta_em: fmtIso(rec, 'sla_response_at'),
      sla_solucao_em: fmtIso(rec, 'sla_solution_at'),
      sla_resposta_prazo: fmtIso(rec, 'sla_response_deadline'),
      sla_solucao_prazo: fmtIso(rec, 'sla_solution_deadline'),
      data_resolucao: fmtIso(rec, 'resolution_date'),
      data_fechamento: fmtIso(rec, 'closure_date'),
      reaberturas: num(rec, 'reopen_count'),
      satisfacao_nota: num(rec, 'satisfaction_score'),
      criado_em: fmtIso(rec, 'created'),
      atualizado_em: fmtIso(rec, 'updated'),
    })
  })

  // ---------- resumo ----------
  return e.json(200, {
    exportacao: 'logos-aitsm-bi',
    versao: 1,
    resumo: {
      total_chamados: tickets.length,
      total_clientes: companies.length,
      total_contratos: contracts.length,
      total_periodos_horas: periods.length,
      total_equipamentos: equipments.length,
      periodo_filtro: {
        from: fromRaw || null,
        to: toRaw || null,
        // O período filtra apenas CHAMADOS (data de criação). Equipamentos,
        // clientes, contratos e períodos de horas vêm sempre completos.
        aplica_a: 'chamados',
      },
      extraido_em: new Date().toISOString(),
    },
    chamados: tickets,
    clientes: companies,
    contratos: contracts,
    periodos_horas: periods,
    equipamentos: equipments,
  })
})
