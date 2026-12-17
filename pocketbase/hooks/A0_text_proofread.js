/**
 * A0_text_proofread.js — Corretor de Texto por IA (logs de acompanhamento e
 * resoluções de chamados). Consulta o agente nativo PERSISTENTE 'corretor-texto'
 * (definido na migração 0736) e devolve a versão revisada como SUGESTÃO.
 *
 * ROTA: POST /backend/v1/ai/text-proofread
 *   body: { text: string, kind?: 'log'|'resolution' }
 *   resp: { corrected: string, revised: bool, agent: 'corretor-texto'|'fallback' }
 *
 * Somente leitura: NÃO grava nada no banco — o usuário aceita/descarta no
 * frontend; a gravação acontece pelos fluxos já existentes (interação/resolução).
 * Falha da IA nunca derruba a rota com texto do operador em jogo: devolve
 * 200 com revised=false e mensagem amigável (frontend mostra aviso e mantém
 * o texto intacto).
 */

// Extrai texto do retorno do agente/$ai.chat (string ou objeto de conteúdo).
function __proofreadExtract(raw) {
  if (raw === null || raw === undefined) return ''
  if (typeof raw === 'string') return raw
  var candidates = [raw.content, raw.reply, raw.text, raw.message, raw.answer, raw.output]
  for (var i = 0; i < candidates.length; i++) {
    if (typeof candidates[i] === 'string' && candidates[i].trim()) return candidates[i]
  }
  // Algumas versões aninham em .data ou .result
  var nested = [raw.data, raw.result]
  for (var j = 0; j < nested.length; j++) {
    var n = nested[j]
    if (n && typeof n === 'object') {
      var inner = [n.content, n.reply, n.text, n.message]
      for (var k = 0; k < inner.length; k++) {
        if (typeof inner[k] === 'string' && inner[k].trim()) return inner[k]
      }
    }
    if (typeof n === 'string' && n.trim()) return n
  }
  return ''
}

// Remove cercas de código ```...``` e linhas de cortesia ("Aqui está...", "Segue...")
function __proofreadClean(text) {
  var t = String(text || '')
  // Bloco de código cercado: usa só o conteúdo interno (mantém \n internos)
  var fence = t.match(/```(?:[a-zA-Z0-9]*)\n?([\s\S]*?)```/)
  if (fence && fence[1] && fence[1].trim()) t = fence[1]
  // Cortesia antes do texto (uma linha, até 160 chars, sem pontuação final de bloco)
  t = t.replace(
    /^\s*(aqui est[áa] o texto (corrigido|revisado)[^:\n]{0,120}|segue (o )?(texto|vers[ãa]o) (corrigid[oa]|revisad[oa])[^:\n]{0,120}|texto corrigido[^:\n]{0,120}):\s*\n?/i,
    '',
  )
  return t.replace(/^\s+|\s+$/g, '')
}

// Pega apenas o conteúdo JSON de ticket_interactions (JSVM: JSON.parse(String(raw)))
function __proofreadJparse(raw) {
  try {
    return JSON.parse(String(raw))
  } catch (_) {
    return {}
  }
}

function __proofreadPermissionGranted(userId) {
  // Permissão 'tickets_ai_text_review' em profile_permissions (migração 0737):
  // perfis com a linha granted=true. Falha aberta (fail-open) para não derrubar
  // o recurso por indisponibilidade da consulta — o gate real é a UI.
  try {
    var user = $app.findRecordById('users', userId)
    var profileId = user.getString('profile_id') || ''
    if (!profileId) return true
    var rows = $app.findRecordsByFilter(
      'profile_permissions',
      'profile = "' + profileId.split("'").join("\\'") + '" && item_key = "tickets_ai_text_review"',
      '',
      1,
      0,
    )
    if (rows.length === 0) return true
    return rows[0].getBool('granted')
  } catch (_) {
    return true
  }
}

routerAdd('POST', '/backend/v1/ai/text-proofread', (e) => {
  const authRecord = e.auth
  if (!authRecord) {
    return e.json(401, { error: 'Autenticação necessária.' })
  }

  let body = {}
  try {
    body = e.requestInfo().body || {}
  } catch (_) {}

  const rawText = String(body.text || '')
  const kind = String(body.kind || 'log') // 'log' | 'resolution'
  const original = rawText.replace(/^\s+|\s+$/g, '')

  if (!original) {
    return e.json(400, { error: 'Nada para revisar: o texto está vazio.' })
  }
  if (original.length > 20000) {
    return e.json(400, {
      error: 'Texto muito longo para revisão (limite de 20.000 caracteres).',
    })
  }

  if (!__proofreadPermissionGranted(authRecord.id)) {
    return e.json(403, {
      error:
        'Você não tem permissão para usar a correção de texto por IA (tickets_ai_text_review).',
    })
  }

  // Invocação do agente nativo 'corretor-texto' com fallback $ai.chat.
  let corrected = ''
  let usedAgent = 'corretor-texto'
  try {
    const agent = $ai.agent('corretor-texto')
    if (agent && typeof agent.chat === 'function') {
      const agentResponse = agent.chat({
        user_id: authRecord.id,
        message:
          'Revisar o texto abaixo (' +
          (kind === 'resolution' ? 'resolução do chamado' : 'log de acompanhamento') +
          '). Devolva SOMENTE o texto corrigido.\n\n"""' +
          original +
          '\n"""',
      })
      corrected = __proofreadClean(__proofreadExtract(agentResponse))
    } else if (agent && typeof agent.send === 'function') {
      const agentResponse = agent.send(
        'Revisar o texto abaixo. Devolva SOMENTE o texto corrigido.\n\n"""' + original + '\n"""',
      )
      corrected = __proofreadClean(__proofreadExtract(agentResponse))
    }
  } catch (agentErr) {
    console.log(
      '[TEXT_PROOFREAD] Agente corretor-texto indisponível, usando fallback $ai.chat:',
      (agentErr && agentErr.message) || agentErr,
    )
  }

  if (!corrected) {
    usedAgent = 'fallback'
    try {
      const fallbackRes = $ai.chat({
        model: 'fast',
        messages: [
          {
            role: 'system',
            content:
              'Você é o Corretor de Texto do LÓGOS AITSM: revisa português do Brasil em registros de atendimento de TI. Corrija ortografia, acentuação, pontuação, concordância e clareza. PRESERVE obrigatoriamente: o sentido original (nunca invente ou omita informações), o vocabulário técnico de TI (hostname, VPN, DNS, BIOS, driver, ticket, SLA etc. não se traduz nem se altera), nomes próprios e a formatação markdown (negrito **assim**, itálico *assim*, listas "- " / "1." nos mesmos trechos). NUNCA comente, explique, pergunte ou use blocos de código. Devolva APENAS o texto corrigido, no mesmo número aproximado de linhas do original.',
          },
          {
            role: 'user',
            content: original,
          },
        ],
      })
      corrected = __proofreadClean(__proofreadExtract(fallbackRes))
    } catch (fallbackErr) {
      console.error(
        '[TEXT_PROOFREAD] Fallback $ai.chat também falhou:',
        (fallbackErr && fallbackErr.message) || fallbackErr,
      )
    }
  }

  // Falha amigável: texto do operador permanece intacto no frontend.
  if (!corrected || !corrected.trim()) {
    return e.json(200, {
      corrected: '',
      revised: false,
      agent: usedAgent,
      message:
        'A IA não conseguiu revisar o texto agora. Tente novamente em instantes — seu texto permaneceu intacto.',
    })
  }

  // Sanidade: se a IA devolveu algo degenerado (vazio real ou idêntico com
  // caracteres de controle), ainda devolve como sugestão — o usuário decide.
  return e.json(200, {
    corrected: corrected,
    revised: true,
    agent: usedAgent,
    message: corrected.trim() === original.trim() ? 'Nenhum erro encontrado no texto.' : '',
  })
})
