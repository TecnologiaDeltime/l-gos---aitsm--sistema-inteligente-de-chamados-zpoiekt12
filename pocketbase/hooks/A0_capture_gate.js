// A0_capture_gate — Regra de negócio (v0.0.689):
// "Um chamado aberto não pode ser resolvido, nem registrar horas de log
//  e horas trabalhadas sem captura."
//
// Camada backend (autoritativa): bloqueia nos pontos onde o dado é gravado,
// independentemente da tela usada (ficha, Tela Dividida, Kanban, bulk, API).
//
// - tickets              (update REQUEST): recusar mudança para Resolvido se o
//                        chamado não tem captured_by (chamado aberto não capturado).
// - ticket_interactions  (create/update REQUEST): recusar lançamento/edição de
//                        horas de log (duration_minutes > 0) em chamado não capturado.
// - time_entries         (create/update REQUEST): recusar horas trabalhadas em
//                        chamado não capturado.
//
// TODOS os gates usam hooks de REQUEST (onRecordCreateRequest/onRecordUpdateRequest):
// 1) têm e.auth / e.hasSuperuserAuth — permitem o bypass de superuser/admin;
// 2) NÃO disparam em $app.save() interno — o auto-resolve do PRTG, saves de
//    outros hooks (cronômetro, recálculos) e integrações do sistema continuam
//    funcionando sem passar pelo gate (isento por construção).
// As rotas customizadas de horas (POST accompaniment, PUT worked-hours/edit,
// PUT interactions/{id}/edit) gravam via $app.save() e por isso recebem a
// checagem INLINE no próprio callback (mesma mensagem/400).
//
// Padrão do projeto (JSVM): TODA a lógica fica INLINE dentro de cada callback —
// funções/constantes top-level NÃO são visíveis nos callbacks (escopo próprio
// por callback no pool da JSVM; foi exatamente o erro de deploy anterior).
// e.next() sempre no fim para não pular a gravação.

// ---------- Gate de RESOLUÇÃO (tickets update) ----------
onRecordUpdateRequest((e) => {
  // Bypass: superuser e admin (padrão dos demais gates A0 do projeto)
  if (e.hasSuperuserAuth()) {
    e.next()
    return
  }
  var role = ''
  if (e.auth) {
    try {
      role = String(e.auth.getString('role') || '')
    } catch (_) {}
  }
  if (role === 'admin') {
    e.next()
    return
  }

  var rec = e.record
  if (!rec) {
    e.next()
    return
  }
  // Vale só para mudança de status para Resolvido
  var newStatus = ''
  try {
    newStatus = String(rec.getString('status') || '')
  } catch (_) {}
  if (newStatus !== 'Resolvido') {
    e.next()
    return
  }
  var oldStatus = ''
  try {
    oldStatus = String(rec.original().getString('status') || '')
  } catch (_) {}
  if (oldStatus === 'Resolvido') {
    // já estava resolvido (edição da solução/dados) — não re-bloqueia
    e.next()
    return
  }
  // Encerrado/Cancelado mantêm histórico e não exigem captura
  if (oldStatus === 'Encerrado' || oldStatus === 'Cancelado') {
    e.next()
    return
  }

  var captured = ''
  try {
    captured = String(rec.getString('captured_by') || '')
  } catch (_) {}
  if (!captured) {
    $app
      .logger()
      .warn(
        'A0_capture_gate: resolução bloqueada sem captura',
        'ticket',
        rec.id,
        'user',
        e.auth ? e.auth.id : '',
        'role',
        role,
      )
    throw new BadRequestError(
      'Chamado não capturado — capture o chamado antes de resolver (regra de gestão de atendimento).',
    )
  }
  e.next()
}, 'tickets')

// ---------- Gate de HORAS DE LOG (ticket_interactions create) ----------
onRecordCreateRequest((e) => {
  // Bypass: superuser e admin
  if (e.hasSuperuserAuth()) {
    e.next()
    return
  }
  try {
    if (e.auth && String(e.auth.getString('role') || '') === 'admin') {
      e.next()
      return
    }
  } catch (_) {}

  var rec = e.record
  if (!rec) {
    e.next()
    return
  }
  var hasHours = false
  try {
    hasHours = Number(rec.getInt('duration_minutes') || 0) > 0
  } catch (_) {}
  if (!hasHours) {
    e.next()
    return
  }
  var ticketId = ''
  try {
    ticketId = String(rec.getString('ticket') || '')
  } catch (_) {}
  if (!ticketId) {
    e.next()
    return
  }
  var t1 = null
  try {
    t1 = $app.findRecordById('tickets', ticketId)
  } catch (_) {}
  if (t1) {
    var st1 = ''
    try {
      st1 = String(t1.getString('status') || '')
    } catch (_) {}
    // Chamados fechados/resolvidos/cancelados não exigem captura p/ lançamento
    if (st1 !== 'Resolvido' && st1 !== 'Encerrado' && st1 !== 'Cancelado') {
      var cap1 = ''
      try {
        cap1 = String(t1.getString('captured_by') || '')
      } catch (_) {}
      if (!cap1) {
        $app
          .logger()
          .warn(
            'A0_capture_gate: horas de log bloqueadas sem captura (create)',
            'ticket',
            ticketId,
            'user',
            e.auth ? e.auth.id : '',
          )
        throw new BadRequestError(
          'Chamado não capturado — capture o chamado antes de lançar horas (regra de gestão de atendimento).',
        )
      }
    }
  }
  e.next()
}, 'ticket_interactions')

// ---------- Gate de HORAS DE LOG (ticket_interactions update) ----------
onRecordUpdateRequest((e) => {
  // Bypass: superuser e admin
  if (e.hasSuperuserAuth()) {
    e.next()
    return
  }
  try {
    if (e.auth && String(e.auth.getString('role') || '') === 'admin') {
      e.next()
      return
    }
  } catch (_) {}

  var recU = e.record
  if (!recU) {
    e.next()
    return
  }
  var hasHoursU = false
  try {
    hasHoursU = Number(recU.getInt('duration_minutes') || 0) > 0
  } catch (_) {}
  if (!hasHoursU) {
    e.next()
    return
  }
  var ticketIdU = ''
  try {
    ticketIdU = String(recU.getString('ticket') || '')
  } catch (_) {}
  if (!ticketIdU) {
    e.next()
    return
  }
  var t2 = null
  try {
    t2 = $app.findRecordById('tickets', ticketIdU)
  } catch (_) {}
  if (t2) {
    var st2 = ''
    try {
      st2 = String(t2.getString('status') || '')
    } catch (_) {}
    if (st2 !== 'Resolvido' && st2 !== 'Encerrado' && st2 !== 'Cancelado') {
      var cap2 = ''
      try {
        cap2 = String(t2.getString('captured_by') || '')
      } catch (_) {}
      if (!cap2) {
        $app
          .logger()
          .warn(
            'A0_capture_gate: horas de log bloqueadas sem captura (update)',
            'ticket',
            ticketIdU,
            'user',
            e.auth ? e.auth.id : '',
          )
        throw new BadRequestError(
          'Chamado não capturado — capture o chamado antes de lançar/editar horas (regra de gestão de atendimento).',
        )
      }
    }
  }
  e.next()
}, 'ticket_interactions')

// ---------- Gate de HORAS TRABALHADAS (time_entries create) ----------
onRecordCreateRequest((e) => {
  // Bypass: superuser e admin
  if (e.hasSuperuserAuth()) {
    e.next()
    return
  }
  try {
    if (e.auth && String(e.auth.getString('role') || '') === 'admin') {
      e.next()
      return
    }
  } catch (_) {}

  var recC = e.record
  if (!recC) {
    e.next()
    return
  }
  var hasMinutesC = false
  try {
    hasMinutesC = Number(recC.getInt('duration_minutes') || 0) > 0
  } catch (_) {}
  if (!hasMinutesC) {
    e.next()
    return
  }
  var ticketIdC = ''
  try {
    ticketIdC = String(recC.getString('ticket') || '')
  } catch (_) {}
  if (!ticketIdC) {
    e.next()
    return
  }
  var t3 = null
  try {
    t3 = $app.findRecordById('tickets', ticketIdC)
  } catch (_) {}
  if (t3) {
    var st3 = ''
    try {
      st3 = String(t3.getString('status') || '')
    } catch (_) {}
    if (st3 !== 'Resolvido' && st3 !== 'Encerrado' && st3 !== 'Cancelado') {
      var cap3 = ''
      try {
        cap3 = String(t3.getString('captured_by') || '')
      } catch (_) {}
      if (!cap3) {
        $app
          .logger()
          .warn(
            'A0_capture_gate: horas trabalhadas bloqueadas sem captura (create)',
            'ticket',
            ticketIdC,
            'user',
            e.auth ? e.auth.id : '',
          )
        throw new BadRequestError(
          'Chamado não capturado — capture o chamado antes de lançar horas trabalhadas (regra de gestão de atendimento).',
        )
      }
    }
  }
  e.next()
}, 'time_entries')

// ---------- Gate de HORAS TRABALHADAS (time_entries update) ----------
onRecordUpdateRequest((e) => {
  // Bypass: superuser e admin
  if (e.hasSuperuserAuth()) {
    e.next()
    return
  }
  try {
    if (e.auth && String(e.auth.getString('role') || '') === 'admin') {
      e.next()
      return
    }
  } catch (_) {}

  var recUU = e.record
  if (!recUU) {
    e.next()
    return
  }
  var hasMinutesUU = false
  try {
    hasMinutesUU = Number(recUU.getInt('duration_minutes') || 0) > 0
  } catch (_) {}
  if (!hasMinutesUU) {
    e.next()
    return
  }
  var ticketIdUU = ''
  try {
    ticketIdUU = String(recUU.getString('ticket') || '')
  } catch (_) {}
  if (!ticketIdUU) {
    e.next()
    return
  }
  var t4 = null
  try {
    t4 = $app.findRecordById('tickets', ticketIdUU)
  } catch (_) {}
  if (t4) {
    var st4 = ''
    try {
      st4 = String(t4.getString('status') || '')
    } catch (_) {}
    if (st4 !== 'Resolvido' && st4 !== 'Encerrado' && st4 !== 'Cancelado') {
      var cap4 = ''
      try {
        cap4 = String(t4.getString('captured_by') || '')
      } catch (_) {}
      if (!cap4) {
        $app
          .logger()
          .warn(
            'A0_capture_gate: horas trabalhadas bloqueadas sem captura (update)',
            'ticket',
            ticketIdUU,
            'user',
            e.auth ? e.auth.id : '',
          )
        throw new BadRequestError(
          'Chamado não capturado — capture o chamado antes de lançar/editar horas trabalhadas (regra de gestão de atendimento).',
        )
      }
    }
  }
  e.next()
}, 'time_entries')
