// A9_chat_ai_selftest.js — TEMPORÁRIO: exercita a resposta da IA do chat em
// runtime, sem depender de login do navegador. Cria uma conversa de teste,
// grava a mensagem do visitante, chama o agente nativo 'primeiro-atendimento'
// e devolve a mensagem gerada. Protegido por chave (?key=...). A limpeza
// (exclusão da conversa de teste) é feita pela MESMA rota com ?mode=cleanup.
// REMOVER este arquivo após o teste.

function selftestJparse(raw, fallback) {
  try {
    return JSON.parse(String(raw ?? ''))
  } catch (_) {
    return fallback
  }
}

function selftestRun(c) {
  const key = String((c.requestInfo().query && c.requestInfo().query.get('key')) || '')
  if (!key || key !== $os.getenv('CHAT_SELFTEST_KEY')) {
    return c.json(403, { error: 'chave inválida' })
  }
  const mode = String((c.requestInfo().query && c.requestInfo().query.get('mode')) || 'run')

  // Empresa de teste fixa (FRJR) e admin de referência para o agente.
  const companyId = 'k3oavd94uoespt4'
  let adminId = ''
  try {
    const admins = $app.findRecordsByFilter('users', "role='admin' && active=true", 'created', 1, 0)
    if (admins && admins.length) adminId = admins[0].id
  } catch (_) {}
  if (!adminId) return c.json(500, { error: 'nenhum admin ativo para o agente' })

  // Limpeza: apaga conversas de teste anteriores (visitor_token __selftest__).
  const cleanup = () => {
    let removed = 0
    try {
      const olds = $app.findRecordsByFilter(
        'chat_conversations',
        "visitor_token='__selftest__'",
        '',
        100,
        0,
      )
      for (const conv of olds) {
        try {
          const msgs = $app.findRecordsByFilter(
            'chat_messages',
            "conversation='" + conv.id + "'",
            '',
            500,
            0,
          )
          for (const m of msgs) $app.delete(m)
        } catch (_) {}
        $app.delete(conv)
        removed++
      }
    } catch (_) {}
    return removed
  }

  if (mode === 'cleanup') {
    const removed = cleanup()
    return c.json(200, { ok: true, removed: removed })
  }

  cleanup() // começa limpo

  // 1) cria a conversa de teste (mesma forma do chatSession)
  const coll = $app.findCollectionByNameOrId('chat_conversations')
  const conv = new Record(coll)
  conv.set('company', companyId)
  conv.set('visitor_token', '__selftest__')
  conv.set('visitor_kind', 'client')
  conv.set('visitor_label', 'Teste IA (selftest)')
  conv.set('status', 'ai')
  $app.save(conv)

  const msgColl = $app.findCollectionByNameOrId('chat_messages')
  const greeting = new Record(msgColl)
  greeting.set('conversation', conv.id)
  greeting.set('sender', 'ai')
  greeting.set('author_name', 'Assistente Virtual')
  greeting.set('content', 'Olá! Como posso ajudar?')
  $app.save(greeting)

  // 2) mensagem do visitante
  const visitorText = 'Meu computador não liga desde ontem, o que faço?'
  const msg = new Record(msgColl)
  msg.set('conversation', conv.id)
  msg.set('sender', 'visitor')
  msg.set('author_name', 'Teste IA (selftest)')
  msg.set('content', visitorText)
  $app.save(msg)

  // 3) aciona o agente nativo (mesmo caminho do A0_chat_central)
  const convCtx =
    'CONTEXTO INTERNO (não repita ao cliente): conversa id ' +
    conv.id +
    ', empresa id ' +
    companyId +
    '. Cliente de TESTE. NÃO abra chamado nem mude o status — apenas responda com cordialidade.'
  let aiText = ''
  let agentError = ''
  try {
    const result = $ai.agent('primeiro-atendimento').chat({
      user_id: adminId,
      conversation_id: conv.id,
      message: convCtx + '\n\nMensagem do cliente: ' + visitorText,
    })
    aiText = String((result && result.content) || '').trim()
  } catch (err) {
    agentError = String(err)
  }
  if (aiText) {
    const aiMsg = new Record(msgColl)
    aiMsg.set('conversation', conv.id)
    aiMsg.set('sender', 'ai')
    aiMsg.set('author_name', 'Assistente Virtual')
    aiMsg.set('content', aiText)
    $app.save(aiMsg)
  }

  return c.json(200, {
    ok: !!aiText,
    conversation_id: conv.id,
    agent_error: agentError,
    ai_message: aiText,
  })
}

routerAdd('GET', '/backend/v1/chat/ai-selftest', selftestRun)
