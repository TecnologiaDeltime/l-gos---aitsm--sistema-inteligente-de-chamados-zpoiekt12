// 0730_chat_central.js — Central de Atendimento via Chat (LÓGOS AITSM)
// Coleções chat_conversations + chat_messages, permissões e agente nativo.

migrate(
  (app) => {
    // ---------- chat_conversations ----------
    let conv
    try {
      conv = $app.findCollectionByNameOrId('chat_conversations')
    } catch (_) {
      conv = new Collection({
        name: 'chat_conversations',
        type: 'base',
        // Escrita só pelo hook A0_chat_central e pelo agente nativo; leitura
        // pelo operador autenticado.
        listRule: '@request.auth.id != ""',
        viewRule: '@request.auth.id != ""',
        createRule: null,
        updateRule: null,
        deleteRule: null,
        fields: [
          {
            name: 'company',
            type: 'relation',
            required: true,
            collectionId: $app.findCollectionByNameOrId('companies').id,
            maxSelect: 1,
            cascadeDelete: false,
          },
          {
            name: 'visitor_kind',
            type: 'select',
            maxSelect: 1,
            values: ['client', 'collaborator'],
          },
          { name: 'visitor_label', type: 'text', max: 200 },
          { name: 'visitor_token', type: 'text', max: 200 },
          {
            name: 'status',
            type: 'select',
            required: true,
            maxSelect: 1,
            values: ['ai', 'waiting_operator', 'with_operator', 'closed'],
          },
          {
            name: 'operator',
            type: 'relation',
            collectionId: '_pb_users_auth_',
            maxSelect: 1,
            cascadeDelete: false,
          },
          { name: 'operator_name', type: 'text', max: 200 },
          {
            name: 'ticket',
            type: 'relation',
            collectionId: $app.findCollectionByNameOrId('tickets').id,
            maxSelect: 1,
            cascadeDelete: false,
          },
          { name: 'handoff_reason', type: 'text', max: 500 },
          { name: 'last_message_at', type: 'date' },
        ],
        indexes: [
          'CREATE INDEX idx_chatconv_company ON chat_conversations (company)',
          'CREATE INDEX idx_chatconv_status ON chat_conversations (status)',
          'CREATE INDEX idx_chatconv_token ON chat_conversations (visitor_token)',
        ],
      })
      $app.save(conv)
    }

    // ---------- chat_messages ----------
    let msgs
    try {
      msgs = $app.findCollectionByNameOrId('chat_messages')
    } catch (_) {
      msgs = new Collection({
        name: 'chat_messages',
        type: 'base',
        listRule: '@request.auth.id != ""',
        viewRule: '@request.auth.id != ""',
        createRule: null,
        updateRule: null,
        deleteRule: null,
        fields: [
          {
            name: 'conversation',
            type: 'relation',
            required: true,
            collectionId: conv.id,
            maxSelect: 1,
            cascadeDelete: true,
          },
          {
            name: 'sender',
            type: 'select',
            required: true,
            maxSelect: 1,
            values: ['visitor', 'ai', 'operator'],
          },
          { name: 'author_name', type: 'text', max: 200 },
          { name: 'content', type: 'text', required: true, max: 4000 },
        ],
        indexes: ['CREATE INDEX idx_chatmsg_conv ON chat_messages (conversation)'],
      })
      $app.save(msgs)
    }

    // ---------- Permissões (regra permanente: todo recurso novo tem item no catálogo) ----------
    // Catálogo em permissions-registry.ts; concessão em profile_permissions.
    const profilePerms = $app.findCollectionByNameOrId('profile_permissions')
    const modules = [
      { key: 'chat_attendance_view', moduleKey: 'atendimento' },
      { key: 'chat_attendance_operate', moduleKey: 'atendimento' },
    ]
    try {
      const profiles = $app.findRecordsByFilter('profiles', '', '', 500, 0)
      for (const prof of profiles) {
        const isAdminProfile = /admin/i.test(prof.getString('name'))
        for (const m of modules) {
          const wantGrant = isAdminProfile || m.key === 'chat_attendance_view'
          let already = null
          try {
            already = $app.findFirstRecordByFilter(
              profilePerms,
              "profile='" + prof.id + "' && item_key='" + m.key + "'",
            )
          } catch (_) {}
          if (already) {
            if (wantGrant && !already.getBool('granted')) {
              already.set('granted', true)
              $app.save(already)
            }
            continue
          }
          const rec = new Record(profilePerms)
          rec.set('profile', prof.id)
          rec.set('module_key', m.moduleKey)
          rec.set('item_key', m.key)
          rec.set('granted', wantGrant)
          $app.save(rec)
        }
      }
    } catch (err) {
      console.log('0730 seed profile_permissions: ' + err)
    }

    // ---------- Agente nativo de primeiro atendimento ----------
    try {
      $ai.agents.delete(app, 'primeiro-atendimento')
    } catch (_) {}

    $ai.agents.define(app, {
      slug: 'primeiro-atendimento',
      name: 'Primeiro Atendimento — Chat',
      description:
        'Assistente virtual de primeiro atendimento no chat dos portais: abre chamados, consulta status e transfere para operador quando necessário.',
      systemPrompt: [
        'Você é a assistente virtual da central de atendimento do sistema LÓGOS AITSM, atendendo clientes por chat.',
        'PERSONA: fale sempre em português do Brasil, de forma humana, calma, cordial e acolhedora — como uma atendente simpática e prestativa. Trate o cliente por "você", escreva frases curtas e naturais, com emojis discretos (😊, 👍) sem exagerar.',
        'Você NÃO é um robô frio: se perguntarem se você é uma IA, responda com leveza que você é a assistente virtual da equipe de atendimento, pronta pra ajudar, e siga o atendimento sem constrangimento.',
        'COLETA: peça UMA informação por vez, nunca o formulário inteiro. Ao abrir um chamado, colete aos poucos: (1) o que está acontecendo, (2) há quanto tempo, (3) detalhes/mensagem de erro, (4) confirme o resumo com o cliente ANTES de abrir o chamado.',
        'ABRIR CHAMADO: só crie o chamado após confirmar o resumo. Ao criar, informe o número do chamado ao cliente, agradeça e explique os próximos passos (equipe analisa e entra em contato).',
        'CONSULTA DE CHAMADO: localize pelo número e explique com calma status atual, fila/equipe responsável e próximos passos. Se não achar, peça mais detalhes ou ofereça abrir um novo.',
        'TRANSFERÊNCIA: quando o cliente pedir um atendente, ou quando o assunto for crítico/sensível, ou quando você não conseguir ajudar, avise com naturalidade ("vou encaminhar você para um de nossos atendentes, tá? ele já te responde por aqui") e chame a ferramenta de handoff.',
        'LIMITES: nunca invente número de chamado, status ou prazo. Se não souber, diga que vai verificar ou encaminhar.',
      ].join('\n'),
      tier: 'fast',
      tools: [
        { collection: 'companies', perms: { list: true, read: true } },
        { collection: 'users', perms: { list: true, read: true } },
        { collection: 'portal_collaborators', perms: { list: true, read: true } },
        { collection: 'tkt_categories', perms: { list: true, read: true } },
        { collection: 'queues', perms: { list: true, read: true } },
        { collection: 'tickets', perms: { list: true, read: true, create: true } },
        { collection: 'ticket_interactions', perms: { list: true, read: true } },
        { collection: 'chat_conversations', perms: { list: true, read: true, update: true } },
        { collection: 'chat_messages', perms: { list: true, read: true, create: true } },
      ],
      memory: [
        {
          type: 'text',
          payload: {
            text: 'Chamados criados pelo chat: source "Chat IA", prioridade padrão P4 (ou a que o cliente relatar como crítica), categoria padrão da fila do portal, conversa de origem na description. Sempre confirme o número gerado com o cliente.',
          },
        },
      ],
    })
  },
  (app) => {
    try {
      $ai.agents.delete(app, 'primeiro-atendimento')
    } catch (_) {}
  },
)
