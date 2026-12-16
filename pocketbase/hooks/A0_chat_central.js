// A0_chat_central.js — Central de Atendimento via Chat (portal cliente / ponto focal).
// Rota: POST /backend/v1/chat/session  — cria (ou recupera) a conversa do visitante,
//       grava a mensagem dele e devolve as mensagens existentes.
// A resposta da IA é gerada pelo agente nativo 'primeiro-atendimento' (migração 0730):
// $ai.agent('primeiro-atendimento').chat({ user_id, conversation_id, message }) e gravada
// como mensagem 'ai'. Handoff: status waiting_operator + notificação inline com dedupe.
// Todas as rotas (session e handoff) exigem Bearer token válido do visitante.
//
// Regras JSVM: JSON.parse(String(raw)) para campos JSON; pb.send com { method:'GET' }.

const AGENT_SLUG = 'primeiro-atendimento'
const CONV_COLLECTION = 'chat_conversations'
const MSG_COLLECTION = 'chat_messages'

function jparse(raw, fallback) {
  try {
    return JSON.parse(String(raw ?? ''))
  } catch (_) {
    return fallback
  }
}

function nowIso() {
  return new Date().toISOString().replace('T', ' ').split('.')[0] + '.000Z'
}

function safeContent(text) {
  return String(text ?? '')
    .replace(/<[^>]*>/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 4000)
}

function chatAuthSession(c) {
  // Autenticação compartilhada: token Bearer válido — auth record do PocketBase
  // (usuário do portal cliente / operador) OU sessão de portal_collaborators.
  // Devolve o record da sessão ou null.
  const token = String(c.request.header.get('Authorization') || '')
  const bearer = token.startsWith('Bearer ') ? token.slice(7) : token
  if (!bearer) return null

  let session = null
  try {
    session = $app.findAuthRecordByToken(bearer, 0)
  } catch (_) {
    session = null
  }
  // Sessão de portal (A2_collaborator_portal) não é um auth record.
  if (!session) {
    try {
      const escaped = bearer.split("'").join("\\'")
      session = $app.findFirstRecordByFilter(
        'portal_collaborators',
        "session_token='" + escaped + "'",
      )
    } catch (_) {
      session = null
    }
  }
  return session
}

function chatIsOperator(session) {
  // Operador tem company vazio (a sessão de portal sempre amarra uma empresa).
  return (
    !!session &&
    session.collection().name !== 'portal_collaborators' &&
    !session.getString('company')
  )
}

function chatSession(c) {
  const jparse = globalThis.__chatJparse,
    nowIso = globalThis.__chatNowIso,
    safeContent = globalThis.__chatSafeContent,
    chatAuthSession = globalThis.__chatAuthSession,
    chatIsOperator = globalThis.__chatIsOperator,
    chatUserCanOperateChat = globalThis.__chatCanOperate,
    chatOperatorEntry = globalThis.__chatOperatorEntry,
    chatEscapeFilter = globalThis.__chatEscapeFilter,
    chatRequireOperator = globalThis.__chatRequireOperator,
    chatLoadConversationForOperator = globalThis.__chatLoadConv,
    chatLastMessages = globalThis.__chatLastMessages,
    notifyOperatorsQueue = globalThis.__chatNotifyQueue
  const session = chatAuthSession(c)
  if (!session) {
    return c.json(401, { error: 'Não autenticado.' })
  }
  const bearer = String(c.request.header.get('Authorization') || '').replace(/^Bearer /, '')

  const isCollaborator = session.collection().name === 'portal_collaborators'
  const isUser = !isCollaborator
  const body = jparse(c.requestInfo().body, {})
  const message = safeContent(body.message)
  const conversationId = String(body.conversation_id || '')
  const userKind = isCollaborator ? 'collaborator' : 'client'
  const userLabel = safeContent(session.getString('name') || 'Cliente')

  // ---------- contexto do visitante ----------
  // MODO SUPORTE: operador interno (sem empresa própria) visualizando o portal
  // de um cliente. A empresa vem do body.company_id e é VALIDADA: precisa existir.
  // O ponto focal tem empresa própria e ignora o campo. O visitante é de TESTE:
  // grava visitor_kind='client' e o nome do admin como rótulo.
  let companyId = session.getString('company') || ''
  let supportMode = false
  if (isUser && !companyId) {
    const requested = String(body.company_id || '')
    if (!requested) {
      return c.json(403, {
        error: 'Não foi possível identificar a empresa do visitante (company_id ausente).',
      })
    }
    try {
      const comp = $app.findRecordById('companies', requested)
      companyId = comp.id
      supportMode = true
    } catch (_) {
      return c.json(403, { error: 'Empresa informada no modo suporte não existe.' })
    }
  }
  if (!companyId) {
    return c.json(403, { error: 'Não foi possível identificar a empresa do visitante.' })
  }

  // ---------- conversa ----------
  let conversation = null
  if (conversationId) {
    try {
      conversation = $app.findRecordById(CONV_COLLECTION, conversationId)
      if (conversation.getString('company') !== companyId) {
        return c.json(403, { error: 'Conversa pertence a outra empresa.' })
      }
      if (conversation.getString('visitor_token') !== bearer) {
        return c.json(403, { error: 'Conversa pertence a outro visitante.' })
      }
    } catch (_) {
      conversation = null
    }
  }
  let isNewConversation = false
  if (!conversation) {
    isNewConversation = true
    const coll = $app.findCollectionByNameOrId(CONV_COLLECTION)
    const rec = new Record(coll)
    rec.set('company', companyId)
    rec.set('visitor_token', bearer)
    rec.set('visitor_kind', userKind)
    rec.set('visitor_label', userLabel)
    rec.set('status', 'ai')
    rec.set('last_message_at', nowIso())
    $app.save(rec)
    conversation = rec

    // Saudação humanizada de abertura, gravada como mensagem da IA.
    const msgColl = $app.findCollectionByNameOrId(MSG_COLLECTION)
    const greeting = new Record(msgColl)
    greeting.set('conversation', conversation.id)
    greeting.set('sender', 'ai')
    greeting.set('author_name', 'Assistente Virtual')
    greeting.set(
      'content',
      'Olá! 👋 Que bom te ver por aqui! Eu sou a assistente virtual e estou aqui pra te ajudar com o que precisar. Posso abrir um chamado pra você, dar notícias de um chamado que já está em andamento, ou chamar um atendente — é só me dizer, do seu jeito, sem pressa. 😊',
    )
    $app.save(greeting)
  }
  if (conversation.getString('status') === 'closed') {
    return c.json(400, { error: 'Esta conversa já foi encerrada.' })
  }

  // ---------- mensagem do visitante ----------
  if (message) {
    const msgColl = $app.findCollectionByNameOrId(MSG_COLLECTION)
    const msg = new Record(msgColl)
    msg.set('conversation', conversation.id)
    msg.set('sender', 'visitor')
    msg.set('author_name', userLabel)
    msg.set('content', message)
    $app.save(msg)
  }

  // ---------- resposta da IA ----------
  // A IA responde enquanto a conversa ainda está com ela (status 'ai');
  // depois do handoff quem responde é o operador.
  if (conversation.getString('status') === 'ai' && message) {
    conversation.set('last_message_at', nowIso())
    $app.save(conversation)

    try {
      // O agente nativo precisa rodar com uma identidade REAL de 'users' com
      // papel admin: o runtime dele resolve user_id na coleção users e executa
      // as ferramentas (criar chamado, atualizar conversa) nesse contexto.
      // Token de visitante não existe em users — por isso a IA nunca respondeu.
      let agentUserId = ''
      try {
        const admins = $app.findRecordsByFilter(
          'users',
          "role='admin' && active=true",
          'created',
          1,
          0,
        )
        if (admins && admins.length) agentUserId = admins[0].id
      } catch (_) {}
      if (!agentUserId) {
        try {
          const anyUser = $app.findRecordsByFilter('users', 'active=true', 'created', 1, 0)
          if (anyUser && anyUser.length) agentUserId = anyUser[0].id
        } catch (_) {}
      }
      if (!agentUserId) throw new Error('Nenhum usuário interno disponível para o agente de chat')

      const visitorEmail = String(session.getString('email') || '').trim()
      const convCtx = [
        'CONTEXTO INTERNO (use para agir; não repita literalmente ao cliente):',
        '- Conversa id ' +
          conversation.id +
          ' (coleção chat_conversations), empresa id ' +
          companyId +
          '.',
        '- Cliente: ' + userLabel + (visitorEmail ? ' <' + visitorEmail + '>' : '') + '.',
        '- ABRIR CHAMADO: crie em tickets com company=' +
          companyId +
          ', requester_name="' +
          userLabel +
          '"' +
          (visitorEmail ? ', requester_email="' + visitorEmail + '"' : '') +
          ', type="Incidente" (ou o mais adequado), source="Portal", prioridade P4 (P2/P1 só se crítico), title curto e description com o relato do cliente (mencione que veio do chat). Para o campo number (obrigatório), consulte os chamados mais recentes e siga o MESMO padrão, incrementando a sequência. Depois, atualize a conversa (chat_conversations id ' +
          conversation.id +
          ') gravando o id do chamado no campo ticket, e informe o número ao cliente.',
        '- PEDIR ATENDENTE / assunto crítico: atualize a conversa (chat_conversations id ' +
          conversation.id +
          ') com status="waiting_operator" e handoff_reason com o motivo, e avise o cliente que um atendente vai continuar por ali.',
      ].join('\n')

      const agentResult = $ai.agent(AGENT_SLUG).chat({
        user_id: agentUserId,
        conversation_id: conversation.id,
        message: convCtx + '\n\nMensagem do cliente: ' + message,
      })
      const aiText = safeContent(agentResult && agentResult.content)
      if (aiText) {
        const msgColl = $app.findCollectionByNameOrId(MSG_COLLECTION)
        const aiMsg = new Record(msgColl)
        aiMsg.set('conversation', conversation.id)
        aiMsg.set('sender', 'ai')
        aiMsg.set('author_name', 'Assistente Virtual')
        aiMsg.set('content', aiText)
        $app.save(aiMsg)
      }
    } catch (err) {
      // Falha da IA não derruba o chat: avisa com mensagem humanizada.
      const msgColl = $app.findCollectionByNameOrId(MSG_COLLECTION)
      const fb = new Record(msgColl)
      fb.set('conversation', conversation.id)
      fb.set('sender', 'ai')
      fb.set('author_name', 'Assistente Virtual')
      fb.set(
        'content',
        'Desculpe, tive uma instabilidade aqui agora. 😔 Pode repetir a mensagem, por favor? Se preferir, posso transferir você para um de nossos atendentes.',
      )
      $app.save(fb)
      console.log('chat agent error: ' + err)
    }

    // Rede de segurança do handoff: se o cliente pediu atendente e a IA não
    // sinalizou (ferramenta não executou), sinaliza aqui. Também notifica a
    // fila quando a conversa ficou aguardando operador (dedupe interno 30min).
    try {
      const fresh = $app.findRecordById(CONV_COLLECTION, conversation.id)
      const wantsHuman =
        /atendente|operador|humano|pessoa real|falar com algu[eé]m|encaminh|transfer/i.test(message)
      if (wantsHuman && fresh.getString('status') === 'ai') {
        fresh.set('status', 'waiting_operator')
        fresh.set('handoff_reason', 'Cliente pediu atendente (sinalização automática)')
        fresh.set('handoff_at', nowIso())
        $app.save(fresh)
      }
      if (fresh.getString('status') === 'waiting_operator') {
        notifyOperatorsQueue(fresh, fresh.getString('handoff_reason') || 'Cliente pediu atendente')
      }
    } catch (_) {}
  }

  // ---------- devolve o estado ----------
  const msgs = $app.findRecordsByFilter(MSG_COLLECTION, 'conversation={:c}', 'created', 200, 0, {
    c: conversation.id,
  })
  const out = []
  for (const m of msgs) {
    out.push({
      id: m.id,
      sender: m.getString('sender'),
      author_name: m.getString('author_name'),
      content: m.getString('content'),
      created: m.getString('created'),
    })
  }

  return c.json(200, {
    conversation_id: conversation.id,
    status: conversation.getString('status'),
    ticket_id: conversation.getString('ticket'),
    messages: out,
  })
}

// ---------- Handoff para operador (chamado pelo próprio agente via HTTP tool) ----------
function chatHandoff(c) {
  const jparse = globalThis.__chatJparse,
    nowIso = globalThis.__chatNowIso,
    safeContent = globalThis.__chatSafeContent,
    chatAuthSession = globalThis.__chatAuthSession,
    chatIsOperator = globalThis.__chatIsOperator,
    chatUserCanOperateChat = globalThis.__chatCanOperate,
    chatOperatorEntry = globalThis.__chatOperatorEntry,
    chatEscapeFilter = globalThis.__chatEscapeFilter,
    chatRequireOperator = globalThis.__chatRequireOperator,
    chatLoadConversationForOperator = globalThis.__chatLoadConv,
    chatLastMessages = globalThis.__chatLastMessages,
    notifyOperatorsQueue = globalThis.__chatNotifyQueue
  const session = chatAuthSession(c)
  if (!session) {
    return c.json(401, { error: 'Não autenticado.' })
  }
  const bearer = String(c.request.header.get('Authorization') || '').replace(/^Bearer /, '')

  const body = jparse(c.requestInfo().body, {})
  const conversationId = String(body.conversation_id || '')
  const reason = safeContent(body.reason || '')
  if (!conversationId) return c.json(400, { error: 'conversation_id é obrigatório.' })

  let conversation
  try {
    conversation = $app.findRecordById(CONV_COLLECTION, conversationId)
  } catch (_) {
    return c.json(404, { error: 'Conversa não encontrada.' })
  }
  // Token tem de ser da MESMA sessão que abriu a conversa (exceto operador).
  if (conversation.getString('visitor_token') !== bearer && !chatIsOperator(session)) {
    return c.json(403, { error: 'Conversa pertence a outro visitante.' })
  }
  if (conversation.getString('status') === 'closed') {
    return c.json(400, { error: 'Conversa já encerrada.' })
  }

  conversation.set('status', 'waiting_operator')
  conversation.set('handoff_reason', reason)
  conversation.set('handoff_at', nowIso())
  $app.save(conversation)

  // Mensagem humanizada de transferência (a IA anuncia na conversa).
  const msgColl = $app.findCollectionByNameOrId(MSG_COLLECTION)
  const sys = new Record(msgColl)
  sys.set('conversation', conversation.id)
  sys.set('sender', 'ai')
  sys.set('author_name', 'Assistente Virtual')
  sys.set(
    'content',
    'Tranquilo! 🙋 Para que você receba a melhor ajuda possível, vou encaminhar você para um de nossos atendentes. Ele já vai te responder por aqui, certinho — só uma instantinho, tudo bem? Enquanto isso, posso adiantar alguma informação pra você?',
  )
  $app.save(sys)

  try {
    notifyOperatorsQueue(conversation, reason)
  } catch (err) {
    console.log('chat handoff notify error: ' + err)
  }

  return c.json(200, { ok: true, status: 'waiting_operator' })
}

// ---------- Notificação da fila (padrão inline com dedupe via email_sent_logs) ----------
function notifyOperatorsQueue(conversation, reason) {
  const alertKey = 'chat_waiting_operator'
  const refId = conversation.id
  let companyLabel = 'Cliente'
  try {
    const client = $app.findRecordById('companies', conversation.getString('company'))
    companyLabel = client.getString('trade_name') || client.getString('legal_name') || 'Cliente'
  } catch (_) {}

  const visitor = conversation.getString('visitor_label') || 'Visitante'
  const subject = '[LÓGOS AITSM] Nova conversa de chat aguardando operador — ' + companyLabel
  const body =
    '<p>Olá!</p>' +
    '<p>A conversa de <strong>' +
    visitor +
    '</strong> (' +
    companyLabel +
    ') está <strong>aguardando um operador</strong> na Central de Atendimento via Chat.</p>' +
    '<p><em>Motivo informado pela IA:</em> ' +
    (reason || 'não informado') +
    '</p>' +
    '<p>Acesse a <strong>Central de Atendimento via Chat</strong> no sistema LÓGOS AITSM para assumir o atendimento.</p>'

  // Destinatários: admin, gestor e perfis com chat_attendance_operate via profile_permissions.
  const seen = {}
  const addRecipient = function (email) {
    email = String(email || '').trim()
    if (email && !seen[email]) seen[email] = true
  }

  try {
    const perms = $app.findRecordsByFilter(
      'profile_permissions',
      "item_key='chat_attendance_operate' && granted=true",
      '',
      500,
      0,
    )
    for (const p of perms) {
      try {
        const prof = $app.findRecordById('profiles', p.getString('profile'))
        const users = $app.findRecordsByFilter('users', 'profile_id={:p}', '', 500, 0, {
          p: prof.id,
        })
        for (const u of users) addRecipient(u.getString('email') || u.email())
      } catch (_) {}
    }
  } catch (_) {}
  try {
    const admins = $app.findRecordsByFilter('users', "role='admin' || role='gestor'", '', 100, 0)
    for (const u of admins) addRecipient(u.getString('email') || u.email())
  } catch (_) {}

  for (const email of Object.keys(seen)) {
    // Dedupe por conversa+destinatário (janela de 30 min). findFirstRecordByFilter
    // com params extras falha em silêncio no JSVM — filtro com valores inline.
    try {
      const cutoff = new Date(Date.now() - 30 * 60 * 1000).toISOString()
      const esc = String(email).split("'").join("\\'")
      const dup = $app.findFirstRecordByFilter(
        'email_sent_logs',
        "alert_key='" +
          alertKey +
          "' && reference_id='" +
          refId +
          "' && recipient='" +
          esc +
          "' && sent_at>'" +
          cutoff +
          "'",
      )
      if (dup) continue
    } catch (_) {}

    try {
      $app.newMailClient().send(
        new MailerMessage({
          from: {
            address: $app.settings().meta.senderAddress,
            name: $app.settings().meta.senderName,
          },
          to: [{ address: email }],
          subject: subject,
          html: body,
        }),
      )
      const logColl = $app.findCollectionByNameOrId('email_sent_logs')
      const log = new Record(logColl)
      log.set('alert_key', alertKey)
      log.set('reference_id', refId)
      log.set('recipient', email)
      log.set('sent_at', nowIso())
      log.set('subject', subject)
      $app.save(log)
    } catch (err) {
      console.log('chat notify send error (' + email + '): ' + err)
    }
  }
}

// ---------- Transferência entre operadores (Central de Atendimento) ----------

function chatEscapeFilter(raw) {
  return String(raw ?? '')
    .split("'")
    .join("\\'")
}

// Tem a permissão de operar o atendimento de chat (catálogo 'atendimento'
// > chat_attendance_operate). Admin/gestor sempre podem.
function chatUserCanOperateChat(user) {
  if (!user) return false
  const role = user.getString('role')
  if (role === 'admin' || role === 'gestor') return true
  const profileId = user.getString('profile_id')
  if (!profileId) return false
  try {
    const perm = $app.findFirstRecordByFilter(
      'profile_permissions',
      "profile='" +
        chatEscapeFilter(profileId) +
        "' && item_key='chat_attendance_operate' && granted=true",
    )
    return !!perm
  } catch (_) {
    return false
  }
}

function chatOperatorEntry(u) {
  const lastActivity = u.getString('session_last_activity') || u.getString('updated')
  let online = false
  try {
    if (lastActivity) {
      online = Date.now() - new Date(lastActivity).getTime() < 15 * 60 * 1000
    }
  } catch (_) {}
  return {
    id: u.id,
    name: u.getString('name') || u.getString('email'),
    email: u.getString('email'),
    online: online,
    last_activity: lastActivity,
  }
}

// GET /backend/v1/chat/operators — lista de operadores elegíveis a receber
// transferência (têm chat_attendance_operate), com indicador de online.
function chatOperatorsList(c) {
  const jparse = globalThis.__chatJparse,
    nowIso = globalThis.__chatNowIso,
    safeContent = globalThis.__chatSafeContent,
    chatAuthSession = globalThis.__chatAuthSession,
    chatIsOperator = globalThis.__chatIsOperator,
    chatUserCanOperateChat = globalThis.__chatCanOperate,
    chatOperatorEntry = globalThis.__chatOperatorEntry,
    chatEscapeFilter = globalThis.__chatEscapeFilter,
    chatRequireOperator = globalThis.__chatRequireOperator,
    chatLoadConversationForOperator = globalThis.__chatLoadConv,
    chatLastMessages = globalThis.__chatLastMessages,
    notifyOperatorsQueue = globalThis.__chatNotifyQueue
  const session = chatAuthSession(c)
  if (!session) {
    return c.json(401, { error: 'Não autenticado.' })
  }
  if (!chatIsOperator(session)) {
    return c.json(403, { error: 'Apenas operadores internos podem listar operadores.' })
  }
  if (!chatUserCanOperateChat(session)) {
    return c.json(403, { error: 'Você não tem permissão para operar o atendimento de chat.' })
  }

  const seen = {}
  const out = []
  const pushUser = function (u) {
    if (!u || seen[u.id] || u.id === session.id) return
    seen[u.id] = true
    out.push(chatOperatorEntry(u))
  }

  try {
    const perms = $app.findRecordsByFilter(
      'profile_permissions',
      "item_key='chat_attendance_operate' && granted=true",
      '',
      500,
      0,
    )
    for (const p of perms) {
      try {
        const prof = $app.findRecordById('profiles', p.getString('profile'))
        const users = $app.findRecordsByFilter(
          'users',
          'profile_id={:p} && active=true',
          '',
          500,
          0,
          {
            p: prof.id,
          },
        )
        for (const u of users) pushUser(u)
      } catch (_) {}
    }
  } catch (_) {}
  try {
    const admins = $app.findRecordsByFilter(
      'users',
      "(role='admin' || role='gestor') && active=true",
      '',
      100,
      0,
    )
    for (const u of admins) pushUser(u)
  } catch (_) {}

  out.sort(function (a, b) {
    return String(a.name).localeCompare(String(b.name))
  })
  return c.json(200, { operators: out })
}

// POST /backend/v1/chat/transfer — transfere a conversa para outro operador.
// Body: { conversation_id, target_operator_id }.
// Regras: quem transfere é o responsável atual (ou admin/gestor com a permissão);
// o destino precisa ter chat_attendance_operate — 403 caso contrário.
function chatTransfer(c) {
  const jparse = globalThis.__chatJparse,
    nowIso = globalThis.__chatNowIso,
    safeContent = globalThis.__chatSafeContent,
    chatAuthSession = globalThis.__chatAuthSession,
    chatIsOperator = globalThis.__chatIsOperator,
    chatUserCanOperateChat = globalThis.__chatCanOperate,
    chatOperatorEntry = globalThis.__chatOperatorEntry,
    chatEscapeFilter = globalThis.__chatEscapeFilter,
    chatRequireOperator = globalThis.__chatRequireOperator,
    chatLoadConversationForOperator = globalThis.__chatLoadConv,
    chatLastMessages = globalThis.__chatLastMessages,
    notifyOperatorsQueue = globalThis.__chatNotifyQueue
  const session = chatAuthSession(c)
  if (!session) {
    return c.json(401, { error: 'Não autenticado.' })
  }
  if (!chatIsOperator(session)) {
    return c.json(403, { error: 'Apenas operadores internos podem transferir conversas.' })
  }
  if (!chatUserCanOperateChat(session)) {
    return c.json(403, { error: 'Você não tem permissão para operar o atendimento de chat.' })
  }

  const body = jparse(c.requestInfo().body, {})
  const conversationId = String(body.conversation_id || '')
  const targetId = String(body.target_operator_id || '')
  const note = safeContent(body.note || '')
  if (!conversationId) return c.json(400, { error: 'conversation_id é obrigatório.' })
  if (!targetId) return c.json(400, { error: 'target_operator_id é obrigatório.' })

  let conversation
  try {
    conversation = $app.findRecordById(CONV_COLLECTION, conversationId)
  } catch (_) {
    return c.json(404, { error: 'Conversa não encontrada.' })
  }
  const status = conversation.getString('status')
  if (status === 'closed') {
    return c.json(400, { error: 'Conversa já encerrada.' })
  }
  if (status === 'ai') {
    return c.json(400, { error: 'Esta conversa ainda está com a assistente virtual.' })
  }

  // Quem transfere: responsável atual da conversa (ou supervisor com a permissão).
  const isCurrentOperator = conversation.getString('operator') === session.id
  const role = session.getString('role')
  const isSupervisor = role === 'admin' || role === 'gestor'
  if (!isCurrentOperator && !isSupervisor) {
    return c.json(403, {
      error: 'Somente o operador responsável pela conversa (ou um supervisor) pode transferi-la.',
    })
  }

  let target
  try {
    target = $app.findRecordById('users', targetId)
  } catch (_) {
    return c.json(404, { error: 'Operador de destino não encontrado.' })
  }
  if (target.id === session.id) {
    return c.json(400, { error: 'Escolha um operador diferente de você.' })
  }
  if (target.getBool('active') === false) {
    return c.json(403, { error: 'Operador de destino está inativo.' })
  }
  if (!chatUserCanOperateChat(target)) {
    return c.json(403, {
      error: 'O operador de destino não tem permissão de atendimento via chat.',
    })
  }

  const targetName = target.getString('name') || target.getString('email')

  // A transferência limpa o indicador de digitação de quem transferiu.
  if (conversation.getString('typing_user_id') === session.id) {
    conversation.set('typing_side', '')
    conversation.set('typing_user_id', '')
    conversation.set('typing_name', '')
    conversation.set('typing_at', null)
  }

  // A propriedade muda para o operador destino: sai da lista ativa de quem
  // transfere e entra na lista do destino, que assume e responde normalmente.
  conversation.set('operator', target.id)
  conversation.set('operator_name', targetName)
  conversation.set('status', 'with_operator')
  if (note) conversation.set('handoff_reason', note)
  conversation.set('handoff_at', nowIso())
  $app.save(conversation)

  // Mensagem automática NA conversa, humanizada e sem detalhes internos.
  const msgColl = $app.findCollectionByNameOrId(MSG_COLLECTION)
  const sys = new Record(msgColl)
  sys.set('conversation', conversation.id)
  sys.set('sender', 'ai')
  sys.set('author_name', 'Assistente Virtual')
  sys.set(
    'content',
    'Um instante! 🙂 Estou transferindo seu atendimento para um colega do time, que vai continuar te ajudando por aqui mesmo. Ele já vai te enviar uma mensagem, tudo bem?',
  )
  $app.save(sys)

  // Notificação in-app para o operador destino.
  try {
    let companyLabel = ''
    try {
      const client = $app.findRecordById('companies', conversation.getString('company'))
      companyLabel = client.getString('trade_name') || client.getString('legal_name') || ''
    } catch (_) {}
    const visitor = conversation.getString('visitor_label') || 'Visitante'
    const notifColl = $app.findCollectionByNameOrId('notifications')
    const notif = new Record(notifColl)
    notif.set('user', target.id)
    notif.set('title', 'Conversa de chat transferida para você')
    notif.set(
      'message',
      (companyLabel ? companyLabel + ' — ' : '') +
        visitor +
        ' está aguardando seu atendimento na Central de Atendimento via Chat.' +
        (note ? ' Observação: ' + note : ''),
    )
    notif.set('type', 'Atribuição')
    notif.set('read', false)
    $app.save(notif)
  } catch (err) {
    console.log('chat transfer notify error: ' + err)
  }

  return c.json(200, {
    ok: true,
    status: 'with_operator',
    operator: { id: target.id, name: targetName },
  })
}

// ---------- Rotas de escrita do OPERADOR (Central de Atendimento) ----------
// As coleções chat_conversations/chat_messages têm createRule/updateRule = null
// (escrita só por hook). O frontend NÃO consegue gravar direto no PocketBase —
// todo envio/assunção/encerramento do operador passa por aqui, com o Bearer
// token do operador e o gate chat_attendance_operate.

function chatRequireOperator(c) {
  const session = chatAuthSession(c)
  if (!session) {
    c.json(401, { error: 'Não autenticado.' })
    return null
  }
  if (!chatIsOperator(session)) {
    c.json(403, { error: 'Apenas operadores internos podem operar o atendimento.' })
    return null
  }
  if (!chatUserCanOperateChat(session)) {
    c.json(403, { error: 'Você não tem permissão para operar o atendimento via chat.' })
    return null
  }
  return session
}

function chatLoadConversationForOperator(c, session) {
  const body = jparse(c.requestInfo().body, {})
  const conversationId = String(body.conversation_id || '')
  if (!conversationId) {
    c.json(400, { error: 'conversation_id é obrigatório.' })
    return null
  }
  let conversation
  try {
    conversation = $app.findRecordById(CONV_COLLECTION, conversationId)
  } catch (_) {
    c.json(404, { error: 'Conversa não encontrada.' })
    return null
  }
  return { conversation, body }
}

function chatLastMessages(conversationId) {
  const msgs = $app.findRecordsByFilter(MSG_COLLECTION, 'conversation={:c}', 'created', 200, 0, {
    c: conversationId,
  })
  const out = []
  for (const m of msgs) {
    out.push({
      id: m.id,
      sender: m.getString('sender'),
      author_name: m.getString('author_name'),
      content: m.getString('content'),
      created: m.getString('created'),
    })
  }
  return out
}

// POST /backend/v1/chat/operator-message — mensagem do operador na conversa.
// Assumir a conversa automaticamente quando ela ainda está com a IA ou na fila.
function chatOperatorMessage(c) {
  const jparse = globalThis.__chatJparse,
    nowIso = globalThis.__chatNowIso,
    safeContent = globalThis.__chatSafeContent,
    chatAuthSession = globalThis.__chatAuthSession,
    chatIsOperator = globalThis.__chatIsOperator,
    chatUserCanOperateChat = globalThis.__chatCanOperate,
    chatOperatorEntry = globalThis.__chatOperatorEntry,
    chatEscapeFilter = globalThis.__chatEscapeFilter,
    chatRequireOperator = globalThis.__chatRequireOperator,
    chatLoadConversationForOperator = globalThis.__chatLoadConv,
    chatLastMessages = globalThis.__chatLastMessages,
    notifyOperatorsQueue = globalThis.__chatNotifyQueue
  const session = chatRequireOperator(c)
  if (!session) return
  const loaded = chatLoadConversationForOperator(c, session)
  if (!loaded) return
  const conversation = loaded.conversation

  const message = safeContent(loaded.body.message || '')
  if (!message) {
    return c.json(400, { error: 'A mensagem não pode ficar vazia.' })
  }
  if (conversation.getString('status') === 'closed') {
    return c.json(400, { error: 'Esta conversa já foi encerrada.' })
  }

  const operatorName = session.getString('name') || session.getString('email')
  const took = conversation.getString('status') !== 'with_operator'

  const msgColl = $app.findCollectionByNameOrId(MSG_COLLECTION)
  const msg = new Record(msgColl)
  msg.set('conversation', conversation.id)
  msg.set('sender', 'operator')
  msg.set('author_name', operatorName)
  msg.set('content', message)
  $app.save(msg)

  if (took) {
    conversation.set('status', 'with_operator')
    conversation.set('operator', session.id)
    conversation.set('operator_name', operatorName)
    $app.save(conversation)
  } else if (conversation.getString('operator') === session.id) {
    // mantém operator_name coerente com o nome atual do usuário
    if (conversation.getString('operator_name') !== operatorName) {
      conversation.set('operator_name', operatorName)
      $app.save(conversation)
    }
  }
  // Mensagem enviada: o indicador de digitação de quem enviou sai na hora.
  if (conversation.getString('typing_user_id') === session.id) {
    conversation.set('typing_side', '')
    conversation.set('typing_user_id', '')
    conversation.set('typing_name', '')
    conversation.set('typing_at', null)
  }
  // Quem respondeu leu as mensagens até aqui (confirmação de leitura).
  conversation.set('read_operator_at', nowIso())
  conversation.set('last_message_at', nowIso())
  $app.save(conversation)

  return c.json(200, {
    ok: true,
    status: conversation.getString('status'),
    operator: { id: session.id, name: operatorName },
    messages: chatLastMessages(conversation.id),
  })
}

// POST /backend/v1/chat/operator-takeover — assume a conversa da fila/IA.
function chatOperatorTakeover(c) {
  const jparse = globalThis.__chatJparse,
    nowIso = globalThis.__chatNowIso,
    safeContent = globalThis.__chatSafeContent,
    chatAuthSession = globalThis.__chatAuthSession,
    chatIsOperator = globalThis.__chatIsOperator,
    chatUserCanOperateChat = globalThis.__chatCanOperate,
    chatOperatorEntry = globalThis.__chatOperatorEntry,
    chatEscapeFilter = globalThis.__chatEscapeFilter,
    chatRequireOperator = globalThis.__chatRequireOperator,
    chatLoadConversationForOperator = globalThis.__chatLoadConv,
    chatLastMessages = globalThis.__chatLastMessages,
    notifyOperatorsQueue = globalThis.__chatNotifyQueue
  const session = chatRequireOperator(c)
  if (!session) return
  const loaded = chatLoadConversationForOperator(c, session)
  if (!loaded) return
  const conversation = loaded.conversation

  const status = conversation.getString('status')
  if (status === 'closed') {
    return c.json(400, { error: 'Esta conversa já foi encerrada.' })
  }
  const operatorName = session.getString('name') || session.getString('email')
  if (status === 'with_operator' && conversation.getString('operator') === session.id) {
    // já é dele — só devolve o estado (idempotente)
    return c.json(200, {
      ok: true,
      status: status,
      operator: { id: session.id, name: operatorName },
      messages: chatLastMessages(conversation.id),
    })
  }
  if (status === 'with_operator' && conversation.getString('operator')) {
    return c.json(409, {
      error:
        'Esta conversa já está em atendimento por ' +
        (conversation.getString('operator_name') || 'outro operador') +
        '. Use a transferência se precisar mudar o responsável.',
    })
  }

  conversation.set('status', 'with_operator')
  conversation.set('operator', session.id)
  conversation.set('operator_name', operatorName)
  conversation.set('handoff_at', nowIso())
  $app.save(conversation)

  const msgColl = $app.findCollectionByNameOrId(MSG_COLLECTION)
  const intro = new Record(msgColl)
  intro.set('conversation', conversation.id)
  intro.set('sender', 'operator')
  intro.set('author_name', operatorName)
  intro.set(
    'content',
    'Olá! Aqui é ' +
      operatorName +
      ', do time de atendimento. Estou assumindo sua conversa — como posso ajudar? 🙂',
  )
  $app.save(intro)
  conversation.set('last_message_at', nowIso())
  $app.save(conversation)

  return c.json(200, {
    ok: true,
    status: 'with_operator',
    operator: { id: session.id, name: operatorName },
    messages: chatLastMessages(conversation.id),
  })
}

// POST /backend/v1/chat/typing — sinaliza que o participante está digitando.
// Body: { conversation_id, typing }. Grava typing_side/typing_user_id/typing_name/typing_at
// na conversa; o outro participante vê via realtime e considera expirado após
// 8s sem atualização. O frontend chama com throttle de ~3s. Escreve SOMENTE o
// estado de digitação (nunca o conteúdo do rascunho).
// Quem pode sinalizar: operador com gate chat_attendance_operate OU o próprio
// visitante dono da conversa (mesma sessão/empresa, como em /chat/session).
function chatTyping(c) {
  const jparse = globalThis.__chatJparse,
    nowIso = globalThis.__chatNowIso,
    safeContent = globalThis.__chatSafeContent,
    chatAuthSession = globalThis.__chatAuthSession,
    chatIsOperator = globalThis.__chatIsOperator,
    chatUserCanOperateChat = globalThis.__chatCanOperate,
    chatOperatorEntry = globalThis.__chatOperatorEntry,
    chatEscapeFilter = globalThis.__chatEscapeFilter,
    chatRequireOperator = globalThis.__chatRequireOperator,
    chatLoadConversationForOperator = globalThis.__chatLoadConv,
    chatLastMessages = globalThis.__chatLastMessages,
    notifyOperatorsQueue = globalThis.__chatNotifyQueue
  const session = chatAuthSession(c)
  if (!session) {
    return c.json(401, { error: 'Não autenticado.' })
  }
  const bearer = String(c.request.header.get('Authorization') || '').replace(/^Bearer /, '')
  const body = jparse(c.requestInfo().body, {})
  const conversationId = String(body.conversation_id || '')
  if (!conversationId) return c.json(400, { error: 'conversation_id é obrigatório.' })

  let conversation
  try {
    conversation = $app.findRecordById(CONV_COLLECTION, conversationId)
  } catch (_) {
    return c.json(404, { error: 'Conversa não encontrada.' })
  }

  const isCollaborator = session.collection().name === 'portal_collaborators'
  const isOperator = !isCollaborator && chatIsOperator(session) && chatUserCanOperateChat(session)
  // Dono visitante: mesma sessão que abriu a conversa (token), inclusive no
  // modo suporte — o admin tem company vazio, mas abriu a conversa com o token
  // dele (visitor_token é o Bearer da sessão, não um campo de empresa).
  const isVisitorOwner = isCollaborator
    ? session.getString('session_token') === conversation.getString('visitor_token')
    : bearer === conversation.getString('visitor_token')
  if (!isOperator && !isVisitorOwner) {
    return c.json(403, { error: 'Você não participa desta conversa.' })
  }

  // Modo suporte: o admin tem gate de operador, mas NA CONVERSA dele é o
  // visitante (o token dele é o visitor_token) — quem é dono vence.
  const side = isVisitorOwner ? 'visitor' : 'operator'
  if (conversation.getString('status') === 'closed') {
    return c.json(200, { ok: true, typing: false })
  }

  const isTyping = body.typing !== false
  if (!isTyping) {
    // Parou de digitar / enviou: limpa só se for o próprio indicador dele.
    if (
      conversation.getString('typing_side') === side &&
      conversation.getString('typing_user_id') === session.id
    ) {
      conversation.set('typing_side', '')
      conversation.set('typing_user_id', '')
      conversation.set('typing_name', '')
      conversation.set('typing_at', null)
      $app.save(conversation)
    }
    return c.json(200, { ok: true, typing: false })
  }

  conversation.set('typing_side', side)
  conversation.set('typing_user_id', session.id)
  conversation.set('typing_name', session.getString('name') || session.getString('email'))
  conversation.set('typing_at', nowIso())
  $app.save(conversation)
  return c.json(200, { ok: true, typing: true })
}

// POST /backend/v1/chat/read — confirmação de leitura das mensagens.
// Body: { conversation_id, side }. side='visitor' marca read_visitor_at;
// operador marca read_operator_at (o frontend sempre manda side correto, mas o
// lado é recalculado no servidor a partir da sessão — nunca confia no body).
// Quem pode marcar: operador com gate chat_attendance_operate OU o próprio
// visitante dono da conversa (mesma sessão/empresa, como em /chat/typing).
// Só atualiza quando o timestamp avança (idempotente) e grava via $app.save —
// as coleções de chat têm createRule/updateRule null (nunca via navegador).
function chatRead(c) {
  const jparse = globalThis.__chatJparse,
    nowIso = globalThis.__chatNowIso,
    safeContent = globalThis.__chatSafeContent,
    chatAuthSession = globalThis.__chatAuthSession,
    chatIsOperator = globalThis.__chatIsOperator,
    chatUserCanOperateChat = globalThis.__chatCanOperate,
    chatOperatorEntry = globalThis.__chatOperatorEntry,
    chatEscapeFilter = globalThis.__chatEscapeFilter,
    chatRequireOperator = globalThis.__chatRequireOperator,
    chatLoadConversationForOperator = globalThis.__chatLoadConv,
    chatLastMessages = globalThis.__chatLastMessages,
    notifyOperatorsQueue = globalThis.__chatNotifyQueue
  const session = chatAuthSession(c)
  if (!session) {
    return c.json(401, { error: 'Não autenticado.' })
  }
  const bearer = String(c.request.header.get('Authorization') || '').replace(/^Bearer /, '')
  const body = jparse(c.requestInfo().body, {})
  const conversationId = String(body.conversation_id || '')
  if (!conversationId) return c.json(400, { error: 'conversation_id é obrigatório.' })

  let conversation
  try {
    conversation = $app.findRecordById(CONV_COLLECTION, conversationId)
  } catch (_) {
    return c.json(404, { error: 'Conversa não encontrada.' })
  }

  const isCollaborator = session.collection().name === 'portal_collaborators'
  const isOperator = !isCollaborator && chatIsOperator(session) && chatUserCanOperateChat(session)
  const isVisitorOwner = isCollaborator
    ? session.getString('session_token') === conversation.getString('visitor_token')
    : bearer === conversation.getString('visitor_token')
  if (!isOperator && !isVisitorOwner) {
    return c.json(403, { error: 'Você não participa desta conversa.' })
  }

  // Modo suporte: o dono da conversa (visitor_token = token do admin) marca
  // leitura do lado VISITANTE, mesmo tendo gate de operador.
  const field = isVisitorOwner ? 'read_visitor_at' : 'read_operator_at'
  const current = conversation.getString(field)
  const stamp = nowIso()
  // Idempotente: só grava se a leitura avançou (evita save repetido a cada tick).
  if (current && new Date(stamp) - new Date(current) < 5000) {
    return c.json(200, { ok: true, read_at: current })
  }
  conversation.set(field, stamp)
  $app.save(conversation)
  return c.json(200, { ok: true, read_at: stamp })
}

// POST /backend/v1/chat/operator-close — encerra a conversa (escrita só pelo hook;
// coleções de chat têm createRule/updateRule null).
function chatOperatorClose(c) {
  const jparse = globalThis.__chatJparse,
    nowIso = globalThis.__chatNowIso,
    safeContent = globalThis.__chatSafeContent,
    chatAuthSession = globalThis.__chatAuthSession,
    chatIsOperator = globalThis.__chatIsOperator,
    chatUserCanOperateChat = globalThis.__chatCanOperate,
    chatOperatorEntry = globalThis.__chatOperatorEntry,
    chatEscapeFilter = globalThis.__chatEscapeFilter,
    chatRequireOperator = globalThis.__chatRequireOperator,
    chatLoadConversationForOperator = globalThis.__chatLoadConv,
    chatLastMessages = globalThis.__chatLastMessages,
    notifyOperatorsQueue = globalThis.__chatNotifyQueue
  const session = chatRequireOperator(c)
  if (!session) return
  const loaded = chatLoadConversationForOperator(c, session)
  if (!loaded) return
  const conversation = loaded.conversation

  if (conversation.getString('status') === 'closed') {
    return c.json(200, { ok: true, status: 'closed' })
  }
  conversation.set('status', 'closed')
  conversation.set('typing_side', '')
  conversation.set('typing_user_id', '')
  conversation.set('typing_name', '')
  conversation.set('typing_at', null)
  $app.save(conversation)
  return c.json(200, { ok: true, status: 'closed' })
}

// GET /backend/v1/chat/conversation-messages?conversation_id=... — mensagens da
// conversa para o operador (complemento do realtime; mesma autenticação).
function chatOperatorMessagesGet(c) {
  const jparse = globalThis.__chatJparse,
    nowIso = globalThis.__chatNowIso,
    safeContent = globalThis.__chatSafeContent,
    chatAuthSession = globalThis.__chatAuthSession,
    chatIsOperator = globalThis.__chatIsOperator,
    chatUserCanOperateChat = globalThis.__chatCanOperate,
    chatOperatorEntry = globalThis.__chatOperatorEntry,
    chatEscapeFilter = globalThis.__chatEscapeFilter,
    chatRequireOperator = globalThis.__chatRequireOperator,
    chatLoadConversationForOperator = globalThis.__chatLoadConv,
    chatLastMessages = globalThis.__chatLastMessages,
    notifyOperatorsQueue = globalThis.__chatNotifyQueue
  const session = chatAuthSession(c)
  if (!session) return c.json(401, { error: 'Não autenticado.' })
  if (!chatIsOperator(session)) return c.json(403, { error: 'Apenas operadores internos.' })
  const q = c.requestInfo().query
  const conversationId = String((q && q.get('conversation_id')) || '')
  if (!conversationId) return c.json(400, { error: 'conversation_id é obrigatório.' })
  let conversation
  try {
    conversation = $app.findRecordById(CONV_COLLECTION, conversationId)
  } catch (_) {
    return c.json(404, { error: 'Conversa não encontrada.' })
  }
  return c.json(200, {
    conversation_id: conversation.id,
    status: conversation.getString('status'),
    operator: conversation.getString('operator'),
    messages: chatLastMessages(conversation.id),
  })
}

routerAdd('POST', '/backend/v1/chat/session', chatSession)
routerAdd('POST', '/backend/v1/chat/handoff', chatHandoff)
routerAdd('GET', '/backend/v1/chat/operators', chatOperatorsList)
routerAdd('POST', '/backend/v1/chat/transfer', chatTransfer)
routerAdd('POST', '/backend/v1/chat/operator-message', chatOperatorMessage)
routerAdd('POST', '/backend/v1/chat/operator-takeover', chatOperatorTakeover)
routerAdd('POST', '/backend/v1/chat/operator-close', chatOperatorClose)
routerAdd('POST', '/backend/v1/chat/typing', chatTyping)
routerAdd('POST', '/backend/v1/chat/read', chatRead)
routerAdd('GET', '/backend/v1/chat/conversation-messages', chatOperatorMessagesGet)

// ---------- Publicação de helpers (JSVM) ----------
// No Skip Cloud cada callback de rota é executado em escopo PRÓPRIO (re-serializado
// no pb.js): helpers de topo de arquivo não são visíveis dentro do callback —
// "ReferenceError: chatAuthSession is not defined". Mesmo padrão dos hooks
// A0_email_alert_helpers.js / A0_inventory.js: publicar em globalThis e sombrear
// os nomes no início de cada callback.
const __chatHelpers = {
  __chatJparse: jparse,
  __chatNowIso: nowIso,
  __chatSafeContent: safeContent,
  __chatAuthSession: chatAuthSession,
  __chatIsOperator: chatIsOperator,
  __chatCanOperate: chatUserCanOperateChat,
  __chatOperatorEntry: chatOperatorEntry,
  __chatEscapeFilter: chatEscapeFilter,
  __chatRequireOperator: chatRequireOperator,
  __chatLoadConv: chatLoadConversationForOperator,
  __chatLastMessages: chatLastMessages,
  __chatNotifyQueue: notifyOperatorsQueue,
}
for (const __k in __chatHelpers) {
  globalThis[__k] = __chatHelpers[__k]
}
