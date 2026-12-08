// A0_capture_gate — Regra de negócio (v0.0.686):
// "Um chamado aberto não pode ser resolvido, nem registrar horas de log
//  e horas trabalhadas sem captura."
//
// Camada backend (autoritativa): bloqueia nos pontos onde o dado é gravado,
// independentemente da tela usada (ficha, Tela Dividida, Kanban, bulk, API).
//
// - tickets              (update REQUEST): recusar mudança para Resolvido se o
//                        chamado não tem captured_by (chamado aberto não capturado).
//                        Usa onRecordUpdateRequest (hook de request, com e.auth e
//                        e.hasSuperuserAuth): cobre todo PATCH da API de tickets e
//                        NÃO dispara em $app.save() interno — assim o auto-resolve
//                        do PRTG (ação do sistema) e saves de outros hooks
//                        continuam funcionando.
// - ticket_interactions  (create/update): recusar lançamento de horas de log
//                        (duration_minutes > 0) em chamado não capturado.
// - time_entries         (create/update): recusar horas trabalhadas em chamado
//                        não capturado.
//
// Padrão do projeto (JSVM): TODA a lógica fica INLINE dentro de cada callback —
// funções/constantes top-level NÃO são visíveis nos callbacks (escopo próprio
// por callback no pool da JSVM; foi exatamente o erro de deploy anterior).
// e.next() sempre no fim para não pular a gravação.

// ---------- Gate de RESOLUÇÃO (request hook, com auth) ----------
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

  var t = null
  try {
    t = $app.findRecordById('tickets', rec.id)
  } catch (_) {}
  if (t) {
    var st = ''
    try {
      st = String(t.getString('status') || '')
    } catch (_) {}
    if (st !== 'Encerrado' && st !== 'Cancelado') {
      var cap = ''
      try {
        cap = String(t.getString('captured_by') || '')
      } catch (_) {}
      if (!cap) {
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
    }
  }
  e.next()
}, 'tickets')

onRecordCreate((e) => {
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
    if (st1 !== 'Encerrado' && st1 !== 'Cancelado') {
      var cap1 = ''
      try {
        cap1 = String(t1.getString('captured_by') || '')
      } catch (_) {}
      if (!cap1) {
        throw new BadRequestError(
          'Chamado não capturado: capture o chamado antes de registrar horas.',
        )
      }
    }
  }
  e.next()
}, 'ticket_interactions')

onRecordUpdate((e) => {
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
  var t2 = null
  try {
    t2 = $app.findRecordById('tickets', ticketId)
  } catch (_) {}
  if (t2) {
    var st2 = ''
    try {
      st2 = String(t2.getString('status') || '')
    } catch (_) {}
    if (st2 !== 'Encerrado' && st2 !== 'Cancelado') {
      var cap2 = ''
      try {
        cap2 = String(t2.getString('captured_by') || '')
      } catch (_) {}
      if (!cap2) {
        throw new BadRequestError(
          'Chamado não capturado: capture o chamado antes de registrar horas.',
        )
      }
    }
  }
  e.next()
}, 'ticket_interactions')

onRecordCreate((e) => {
  var rec = e.record
  if (!rec) {
    e.next()
    return
  }
  var hasMinutes = false
  try {
    hasMinutes = Number(rec.getInt('duration_minutes') || 0) > 0
  } catch (_) {}
  if (!hasMinutes) {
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
  var t3 = null
  try {
    t3 = $app.findRecordById('tickets', ticketId)
  } catch (_) {}
  if (t3) {
    var st3 = ''
    try {
      st3 = String(t3.getString('status') || '')
    } catch (_) {}
    if (st3 !== 'Encerrado' && st3 !== 'Cancelado') {
      var cap3 = ''
      try {
        cap3 = String(t3.getString('captured_by') || '')
      } catch (_) {}
      if (!cap3) {
        throw new BadRequestError(
          'Chamado não capturado: capture o chamado antes de registrar horas trabalhadas.',
        )
      }
    }
  }
  e.next()
}, 'time_entries')

onRecordUpdate((e) => {
  var rec = e.record
  if (!rec) {
    e.next()
    return
  }
  var hasMinutes = false
  try {
    hasMinutes = Number(rec.getInt('duration_minutes') || 0) > 0
  } catch (_) {}
  if (!hasMinutes) {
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
  var t4 = null
  try {
    t4 = $app.findRecordById('tickets', ticketId)
  } catch (_) {}
  if (t4) {
    var st4 = ''
    try {
      st4 = String(t4.getString('status') || '')
    } catch (_) {}
    if (st4 !== 'Encerrado' && st4 !== 'Cancelado') {
      var cap4 = ''
      try {
        cap4 = String(t4.getString('captured_by') || '')
      } catch (_) {}
      if (!cap4) {
        throw new BadRequestError(
          'Chamado não capturado: capture o chamado antes de registrar horas trabalhadas.',
        )
      }
    }
  }
  e.next()
}, 'time_entries')
