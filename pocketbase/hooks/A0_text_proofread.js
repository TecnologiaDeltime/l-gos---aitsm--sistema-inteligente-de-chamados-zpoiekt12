/**
 * A0_text_proofread.js — Corretor de Texto por IA (logs de acompanhamento e
 * resoluções de chamados). Consulta o agente nativo PERSISTENTE 'corretor-texto'
 * (definido na migração 0736) e devolve a versão revisada como SUGESTÃO.
 *
 * ROTA: POST /backend/v1/ai/text-proofread
 *   body: { text: string, kind?: 'log'|'resolution' }
 *   resp: { corrected: string, revised: bool, agent: string, message: string }
 *
 * Escopo JSVM: PocketBase executa callbacks em pool separado — TODA a lógica
 * vive INLINE dentro do corpo deste callback (nenhuma função/variável de
 * top-level de arquivo). Padrão dos hooks A0_whatsapp_notify e A9_period_closing.
 *
 * Somente leitura: NÃO grava nada no banco — o usuário aceita/descarta no
 * frontend; a gravação acontece pelos fluxos já existentes (interação/resolução).
 * Falha da IA nunca derruba a rota com texto do operador em jogo: devolve
 * 200 com revised=false e mensagem amigável (frontend mostra aviso e mantém
 * o texto intacto).
 */

routerAdd('POST', '/backend/v1/ai/text-proofread', (e) => {
  const authRecord = e.auth
  if (!authRecord) {
    return e.json(401, { error: 'Autenticação necessária.' })
  }

  // ---- helpers (INLINE no corpo do callback — escopo do callback) ----

  // Extrai texto do retorno do agente/$ai.chat (string ou objeto de conteúdo).
  const proofreadExtract = (raw) => {
    if (raw === null || raw === undefined) return ''
    if (typeof raw === 'string') return raw
    const candidates = [raw.content, raw.reply, raw.text, raw.message, raw.answer, raw.output]
    for (let i = 0; i < candidates.length; i++) {
      if (typeof candidates[i] === 'string' && candidates[i].trim()) return candidates[i]
    }
    // Algumas versões aninham em .data ou .result
    const nested = [raw.data, raw.result]
    for (let j = 0; j < nested.length; j++) {
      const n = nested[j]
      if (n && typeof n === 'object') {
        const inner = [n.content, n.reply, n.text, n.message]
        for (let k = 0; k < inner.length; k++) {
          if (typeof inner[k] === 'string' && inner[k].trim()) return inner[k]
        }
      }
      if (typeof n === 'string' && n.trim()) return n
    }
    return ''
  }

  // Remove cercas de código ```...``` e linhas de cortesia ("Aqui está...", "Segue...")
  const proofreadClean = (text) => {
    let t = String(text || '')
    // Bloco de código cercado: usa só o conteúdo interno (mantém \n internos)
    const fence = t.match(/```(?:[a-zA-Z0-9]*)\n?([\s\S]*?)```/)
    if (fence && fence[1] && fence[1].trim()) t = fence[1]
    // Cortesia antes do texto (uma linha, até 160 chars)
    t = t.replace(
      /^\s*(aqui est[áa] o texto (corrigido|revisado)[^:\n]{0,120}|segue (o )?(texto|vers[ãa]o) (corrigid[oa]|revisad[oa])[^:\n]{0,120}|texto corrigido[^:\n]{0,120}):\s*\n?/i,
      '',
    )
    return t.replace(/^\s+|\s+$/g, '')
  }

  // Permissão 'tickets_ai_text_review' em profile_permissions (migração 0737):
  // perfis com a linha granted=true. Falha aberta (fail-open) para não derrubar
  // o recurso por indisponibilidade da consulta — o gate real é a UI.
  const proofreadPermissionGranted = (userId) => {
    try {
      const user = $app.findRecordById('users', userId)
      const profileId = user.getString('profile_id') || ''
      if (!profileId) return true
      const safe = String(profileId).split('"').join('\\"')
      const rows = $app.findRecordsByFilter(
        'profile_permissions',
        'profile = "' + safe + '" && item_key = "tickets_ai_text_review"',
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

  // ---- corpo da rota ----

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

  if (!proofreadPermissionGranted(authRecord.id)) {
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
    const agentResponse = agent.chat({
      user_id: authRecord.id,
      message:
        'Revisar o texto abaixo (' +
        (kind === 'resolution' ? 'resolução do chamado' : 'log de acompanhamento') +
        '). Devolva SOMENTE o texto corrigido.\n\n"""' +
        original +
        '\n"""',
    })
    corrected = proofreadClean(proofreadExtract(agentResponse))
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
      corrected = proofreadClean(proofreadExtract(fallbackRes))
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

  // Sanidade: se a IA devolveu algo degenerado (vazio real ou idêntico),
  // ainda devolve como sugestão — o usuário decide.
  return e.json(200, {
    corrected: corrected,
    revised: true,
    agent: usedAgent,
    message: corrected.trim() === original.trim() ? 'Nenhum erro encontrado no texto.' : '',
  })
})
