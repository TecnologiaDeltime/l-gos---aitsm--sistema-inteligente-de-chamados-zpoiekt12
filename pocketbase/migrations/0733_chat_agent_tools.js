// 0733_chat_agent_tools.js — Refinamentos do agente 'primeiro-atendimento'
// (criado na 0730): 1) ferramenta de handoff explicada na própria lista de
// ferramentas (a IA precisa saber COMO pedir transferência — a conversa tem
// status/handoff_reason); 2) tool 'chat_messages' com update para o runtime
// poder etiquetar; 3) regrava o prompt com as instruções de ticket number.
// Recria o agente (define é idempotente por slug: sobrescreve a definição).
// Padrão JSVM de migração: parâmetro `app` (NÃO usar $app aqui).

migrate(
  (app) => {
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
        'TRANSFERÊNCIA: quando o cliente pedir um atendente, ou quando o assunto for crítico/sensível, ou quando você não conseguir ajudar, avise com naturalidade ("vou encaminhar você para um de nossos atendentes, tá? ele já te responde por aqui") e atualize a conversa (chat_conversations) da conversa atual com status="waiting_operator" e handoff_reason com o motivo — o sistema faz o resto (fila + notificação).',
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
            text: 'Chamados criados pelo chat: source "Portal" (valor válido do enum; a memória antiga citava "Chat IA", que não existe), prioridade padrão P4 (ou a que o cliente relatar como crítica), categoria padrão da fila do portal, conversa de origem na description. Sempre confirme o número gerado com o cliente.',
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
