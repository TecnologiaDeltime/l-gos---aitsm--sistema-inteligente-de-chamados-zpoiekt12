// A0_capture_gate — Regra de negócio (v0.0.686):
// "Um chamado aberto não pode ser resolvido, nem registrar horas de log
//  e horas trabalhadas sem captura."
//
// Camada backend (autoritativa): bloqueia nos pontos onde o dado é gravado,
// independentemente da tela usada (ficha, Tela Dividida, Kanban, bulk, API).
//
// - tickets        (update): recusar mudança para Resolvido se o chamado não
//                  tem captured_by (chamado aberto não capturado).
// - ticket_interactions (create/update): recusar lançamento de horas de log
//                  (duration_minutes > 0) em chamado não capturado.
// - time_entries   (create/update): recusar horas trabalhadas em chamado não
//                  capturado.
//
// Padrão do projeto: helpers INLINE nos callbacks do JSVM (escopo próprio por
// callback), e.next() sempre no fim para não pular a gravação.

var CAPTURE_GATE_MSG_RESOLVE = 'Chamado não capturado: capture o chamado antes de resolver.'
var CAPTURE_GATE_MSG_HORAS = 'Chamado não capturado: capture o chamado antes de registrar horas.'

// Retorna a mensagem de bloqueio para um chamado não capturado, ou '' quando
// liberado (capturado, encerrado/cancelado ou sem vínculo de chamado).
function captureGateBlockMessage(ticketId, kind) {
  if (!ticketId) return ''
  var t
  try {
    t = $app.findRecordById('tickets', String(ticketId))
  } catch (_) {
    return ''
  }
  if (!t) return ''
  // Chamados encerrados/cancelados mantêm histórico e não exigem captura
  var st = String(t.getString('status') || '')
  if (st === 'Encerrado' || st === 'Cancelado') return ''
  // Capturado = tem operador responsável pela captura
  var cap = ''
  try {
    cap = String(t.getString('captured_by') || '')
  } catch (_) {}
  if (cap) return ''
  if (kind === 'resolve') return CAPTURE_GATE_MSG_RESOLVE
  return CAPTURE_GATE_MSG_HORAS
}

onRecordUpdate((e) => {
  var rec = e.record
  if (!rec) {
    e.next()
    return
  }
  // Vale só para mudança de status para Resolvido
  var newStatus = String(rec.getString('status') || '')
  if (newStatus !== 'Resolvido') {
    e.next()
    return
  }
  var oldStatus = ''
  try {
    oldStatus = String(e.record.original().getString('status') || '')
  } catch (_) {
    try {
      oldStatus = String(rec.original().getString('status') || '')
    } catch (_) {}
  }
  if (oldStatus === 'Resolvido') {
    // já estava resolvido (edição de dados da resolução) — não re-bloqueia
    e.next()
    return
  }
  var msg = captureGateBlockMessage(rec.id, 'resolve')
  if (msg) {
    throw new BadRequestError(msg)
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
  } catch (_) {
    try {
      hasHours = Number(rec.get('duration_minutes') || 0) > 0
    } catch (_) {}
  }
  if (!hasHours) {
    e.next()
    return
  }
  var ticketId = ''
  try {
    ticketId = String(rec.getString('ticket') || '')
  } catch (_) {}
  var msg = captureGateBlockMessage(ticketId, 'horas')
  if (msg) {
    throw new BadRequestError(msg)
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
  } catch (_) {
    try {
      hasHours = Number(rec.get('duration_minutes') || 0) > 0
    } catch (_) {}
  }
  if (!hasHours) {
    e.next()
    return
  }
  var ticketId = ''
  try {
    ticketId = String(rec.getString('ticket') || '')
  } catch (_) {}
  var msg = captureGateBlockMessage(ticketId, 'horas')
  if (msg) {
    throw new BadRequestError(msg)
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
  var msg = captureGateBlockMessage(ticketId, 'horas')
  if (msg) {
    throw new BadRequestError(msg)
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
  var msg = captureGateBlockMessage(ticketId, 'horas')
  if (msg) {
    throw new BadRequestError(msg)
  }
  e.next()
}, 'time_entries')
