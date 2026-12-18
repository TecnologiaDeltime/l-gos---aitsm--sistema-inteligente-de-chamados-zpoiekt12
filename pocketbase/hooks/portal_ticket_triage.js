/// <reference path="../pb_data/types.d.ts" />

/**
 * portal_ticket_triage.js — Triagem automática por IA do Portal do Cliente (v2).
 * Todas as funções auxiliares são declaradas INLINE dentro do callback routerAdd para compatibilidade com o pool JSVM do PocketBase.
 */

routerAdd(
  'POST',
  '/backend/v1/ai/portal-triage',
  (e) => {
    // --- Helpers inline ---
    const recordHistory = function (app, data) {
      try {
        const col = app.findCollectionByNameOrId('portal_triage_history')
        if (!col) return
        const rec = new Record(col)
        rec.set('ticket_id', data.ticketId || '')
        rec.set('ticket_number', data.ticketNumber || '')
        rec.set('title', (data.title || '').slice(0, 300))
        rec.set('suggested_category_id', data.suggestedCategoryId || '')
        rec.set('suggested_category_name', data.suggestedCategoryName || '')
        rec.set('suggested_subcategory_id', data.suggestedSubcategoryId || '')
        rec.set('suggested_subcategory_name', data.suggestedSubcategoryName || '')
        rec.set('queue_id', data.queueId || '')
        rec.set('queue_name', data.queueName || '')
        rec.set('confidence', data.confidence || 0)
        rec.set('reason', (data.reason || '').slice(0, 1000))
        rec.set('applied', Boolean(data.applied))
        rec.set('source', data.source || 'portal')
        rec.set('match_method', data.matchMethod || 'ai')
        app.save(rec)
      } catch (err) {
        console.warn('[PORTAL_TRIAGE] Falha ao registrar portal_triage_history:', err)
      }
    }

    const getQueueName = function (app, queueId) {
      if (!queueId) return ''
      try {
        const q = app.findRecordById('queues', queueId)
        return q ? q.getString('name') || '' : ''
      } catch (_) {
        return ''
      }
    }

    const heuristicMatch = function (text, categories) {
      if (!text) return null
      const clean = text.toLowerCase()
      const keywordsMap = [
        { words: ['vpn', 'acesso remoto', 'anydesk', 'teamviewer', 'openvpn'], boost: 0.85 },
        {
          words: [
            'internet',
            'navegação',
            'sem rede',
            'conexão',
            'wi-fi',
            'wifi',
            'cabo de rede',
            'roteador',
            'link',
          ],
          boost: 0.8,
        },
        {
          words: [
            'email',
            'e-mail',
            'outlook',
            'webmail',
            'caixa postal',
            'troca de senha de email',
          ],
          boost: 0.8,
        },
        {
          words: ['impressora', 'impressão', 'toner', 'imprimir', 'papel preso', 'scanner'],
          boost: 0.8,
        },
        {
          words: [
            'computador',
            'notebook',
            'desktop',
            'não liga',
            'tela azul',
            'formatação',
            'lentidão',
          ],
          boost: 0.75,
        },
        {
          words: [
            'senha',
            'login',
            'bloqueio',
            'desbloqueio',
            'reset de senha',
            'usuário bloqueado',
          ],
          boost: 0.8,
        },
        { words: ['sistema', 'erp', 'software', 'erro no sistema', 'banco de dados'], boost: 0.7 },
      ]

      let best = null
      let maxScore = 0

      for (let i = 0; i < categories.length; i++) {
        const cat = categories[i]
        const name = (cat.getString('name') || '').toLowerCase()
        const desc = (cat.getString('description') || '').toLowerCase()

        let score = 0
        if (name.length >= 4 && clean.includes(name)) {
          score += 0.6
        }

        for (let k = 0; k < keywordsMap.length; k++) {
          const entry = keywordsMap[k]
          for (let w = 0; w < entry.words.length; w++) {
            const word = entry.words[w]
            if (clean.includes(word) && (name.includes(word) || desc.includes(word))) {
              score = Math.max(score, entry.boost)
            }
          }
        }

        if (score > maxScore) {
          maxScore = score
          best = cat
        }
      }

      if (best && maxScore >= 0.5) {
        const isSub = Boolean(best.getString('parent'))
        return {
          categoryId: isSub ? best.getString('parent') : best.id,
          subcategoryId: isSub ? best.id : '',
          name: best.getString('name'),
          confidence: maxScore,
          reason: 'Encaixe heurístico por termos-chave ("' + best.getString('name') + '").',
        }
      }

      return null
    }

    const dbg = []
    const applied = {
      applied: false,
      ticketId: '',
      category: '',
      subcategory: '',
      queue: '',
      confidence: 0,
      reason: '',
    }

    let body = {}
    try {
      body = e.requestInfo().body || {}
    } catch (_) {}

    const ticketId = body.ticketId || body.ticket_id
    if (!ticketId) {
      return e.json(400, { error: 'ticketId é obrigatório' })
    }
    applied.ticketId = ticketId

    // 1. Carregar chamado
    let ticket
    try {
      ticket = $app.findRecordById('tickets', ticketId)
    } catch (err) {
      return e.json(404, { error: 'Chamado não encontrado: ' + ticketId })
    }

    const title = ticket.getString('title') || ''
    const description = ticket.getString('description') || ''
    const ticketNumber = ticket.getString('number') || ticket.id
    dbg.push('chamado carregado: ' + ticketNumber + ' | "' + title + '"')

    // Escopo do catálogo: chamado interno → categorias internas;
    // chamado de cliente/portal → categorias de cliente.
    const ticketScope = ticket.getBool('is_internal') ? 'interno' : 'cliente'
    dbg.push('escopo do catálogo: ' + ticketScope)

    // 2. Ler configurações globais
    let triageEnabled = true
    let minConfidence = 0.45
    let defaultQueueId = ''

    try {
      const settingsRecs = $app.findRecordsByFilter('system_settings', 'key = "global"', '', 1, 0)
      if (settingsRecs && settingsRecs.length > 0) {
        const s = settingsRecs[0]
        triageEnabled = s.getBool('portal_auto_triage_enabled')
        const cfgConf = s.getFloat('portal_triage_min_confidence')
        if (cfgConf && cfgConf > 0) minConfidence = cfgConf
        defaultQueueId = s.getString('portal_triage_default_queue') || ''
      }
    } catch (errSettings) {
      dbg.push('erro ao ler system_settings: ' + errSettings)
    }

    if (!defaultQueueId) {
      try {
        const queues = $app.findRecordsByFilter('queues', 'id != ""', 'name', 1, 0)
        if (queues.length > 0) defaultQueueId = queues[0].id
      } catch (_) {}
    }

    if (!triageEnabled) {
      applied.reason = 'Triagem automática desativada nas configurações.'
      dbg.push('triagem desativada')
      recordHistory($app, {
        ticketId,
        ticketNumber,
        title,
        suggestedCategoryId: '',
        suggestedCategoryName: '',
        suggestedSubcategoryId: '',
        suggestedSubcategoryName: '',
        queueId: defaultQueueId,
        queueName: getQueueName($app, defaultQueueId),
        confidence: 0,
        reason: applied.reason,
        applied: false,
        source: 'disabled',
        matchMethod: 'none',
      })
      var resObj = Object.assign({}, applied, { debug: dbg })
      return e.json(200, resObj)
    }

    // 3. Montar catálogo completo de atividades e subatividades
    // CONFORMIDADE: nunca oferecer à IA atividades EXCLUÍDAS (soft-delete) ou
    // inativas — duplicatas excluídas do catálogo concorriam na triagem e
    // aplicavam SLA antigo (caso 'Computador não liga': 240min da duplicata
    // excluída em vez dos 480min da atividade ativa).
    let allCategories = []
    try {
      const rawCats = $app.findRecordsByFilter('tkt_categories', 'id != ""', 'name', 0, 0)
      for (let rc = 0; rc < rawCats.length; rc++) {
        if (rawCats[rc].getBool('deleted')) continue
        if (rawCats[rc].get('active') === false) continue
        // Filtro por escopo: nunca oferecer à IA categorias de outro escopo
        const catScope = rawCats[rc].getString('scope') || 'cliente'
        if (catScope !== ticketScope) continue
        allCategories.push(rawCats[rc])
      }
    } catch (errCats) {
      dbg.push('falha ao ler tkt_categories: ' + errCats)
    }

    const parentCategories = []
    const subcategoryMap = {}
    const categoryById = {}

    for (let i = 0; i < allCategories.length; i++) {
      const cat = allCategories[i]
      categoryById[cat.id] = cat
      const parentId = cat.getString('parent')
      if (parentId) {
        if (!subcategoryMap[parentId]) subcategoryMap[parentId] = []
        subcategoryMap[parentId].push(cat)
      } else {
        parentCategories.push(cat)
      }
    }

    // 4. Montar resumo de artigos da Base de Conhecimento
    let kbArticles = []
    try {
      kbArticles = $app.findRecordsByFilter(
        'knowledge_articles',
        'status = "published"',
        '-created',
        30,
        0,
      )
    } catch (_) {}

    const kbContext = []
    for (let k = 0; k < kbArticles.length; k++) {
      const art = kbArticles[k]
      const artTitle = art.getString('title') || ''
      const artCategory = art.getString('category') || ''
      const artActivity = art.getString('activity') || ''
      const artTokens = art.getString('tokens') || art.getString('tags') || ''
      const artSummary = (art.getString('content') || '').replace(/<[^>]*>?/gm, ' ').slice(0, 160)
      kbContext.push(
        '- ' +
          artTitle +
          ' (Ref: ' +
          (artActivity || artCategory || 'Geral') +
          (artTokens ? ', tags: ' + artTokens : '') +
          '): ' +
          artSummary,
      )
    }

    // 5. Montar texto do catálogo formatado para o prompt
    const catalogLines = []
    for (let p = 0; p < parentCategories.length; p++) {
      const pCat = parentCategories[p]
      const pId = pCat.id
      const pName = pCat.getString('name') || ''
      const pDesc = pCat.getString('description') || ''
      const pQueue = pCat.getString('queue') || ''
      let line = '[' + pId + '] ' + pName + (pDesc ? ' — ' + pDesc : '')
      if (pQueue) line += ' (Fila: ' + pQueue + ')'
      catalogLines.push(line)

      const subs = subcategoryMap[pId] || []
      for (let s = 0; s < subs.length; s++) {
        const sub = subs[s]
        const sId = sub.id
        const sName = sub.getString('name') || ''
        const sDesc = sub.getString('description') || ''
        const sQueue = sub.getString('queue') || pQueue
        let subLine = '   └── [' + sId + '] Sub: ' + sName + (sDesc ? ' — ' + sDesc : '')
        if (sQueue) subLine += ' (Fila: ' + sQueue + ')'
        catalogLines.push(subLine)
      }
    }

    // 6. Preparar prompt de triagem
    const promptText =
      'Analise o chamado abaixo aberto pelo cliente e classifique-o no catálogo de serviços:\n\n' +
      'TÍTULO: ' +
      title +
      '\n' +
      'DESCRIÇÃO: ' +
      (description || '(sem descrição)') +
      '\n\n' +
      '=== CATÁLOGO DE ATIVIDADES E SUBATIVIDADES ===\n' +
      catalogLines.join('\n') +
      '\n\n' +
      (kbContext.length > 0
        ? '=== REFERÊNCIAS DA BASE DE CONHECIMENTO ===\n' + kbContext.join('\n') + '\n\n'
        : '') +
      'INSTRUÇÕES:\n' +
      '1. Encontre a atividade principal (category_id) e a subatividade (subcategory_id, se houver correspondente no catálogo).\n' +
      '2. Considere termos do dia a dia: VPN, rede, internet, conexão, Wi-Fi, e-mail, Outlook, impressora, sistema, senha, login, lentidão, formatação, backup, acesso, etc.\n' +
      '3. Responda ESTRITAMENTE em formato JSON puro, sem crases e sem explicações externas:\n' +
      '{"category_id": "...", "subcategory_id": "...", "confidence": 0.85, "reason": "justificativa sucinta"}'

    dbg.push('prompt montado (' + promptText.length + ' chars)')

    // 7. Chamada ao agente ou $ai.chat
    let rawResponse = ''
    let matchMethod = 'agent'
    try {
      const agent = $ai.agent('portal-ticket-triage-agent')
      if (agent && typeof agent.send === 'function') {
        const res = agent.send(promptText)
        rawResponse = typeof res === 'string' ? res : res.text || res.reply || JSON.stringify(res)
        dbg.push('agente respondeu via .send()')
      } else if (agent && typeof agent.chat === 'function') {
        const res = agent.chat({ message: promptText })
        rawResponse = typeof res === 'string' ? res : res.content || res.text || JSON.stringify(res)
        dbg.push('agente respondeu via .chat()')
      } else {
        throw new Error('Agente não possui método send() nem chat()')
      }
    } catch (errAgent) {
      dbg.push('agente nativo falhou: ' + errAgent + ' — tentando fallback $ai.chat')
      try {
        const chatRes = $ai.chat({
          model: 'fast',
          messages: [
            {
              role: 'system',
              content:
                'Você é o classificador automático de chamados do Lógos AITSM. Responda APENAS com JSON: {"category_id", "subcategory_id", "confidence", "reason"}.',
            },
            { role: 'user', content: promptText },
          ],
        })
        if (chatRes && chatRes.choices && chatRes.choices.length > 0) {
          rawResponse = chatRes.choices[0].message.content || ''
          matchMethod = 'ai_chat'
          dbg.push('$ai.chat respondeu com sucesso')
        }
      } catch (errChat) {
        dbg.push('$ai.chat falhou: ' + errChat)
      }
    }

    // 8. Fazer parse do JSON retornado pela IA
    let parsed = null
    if (rawResponse) {
      try {
        let clean = rawResponse.trim()
        if (clean.startsWith('```json')) clean = clean.slice(7)
        if (clean.startsWith('```')) clean = clean.slice(3)
        if (clean.endsWith('```')) clean = clean.slice(0, -3)
        clean = clean.trim()

        const startIdx = clean.indexOf('{')
        const endIdx = clean.lastIndexOf('}')
        if (startIdx >= 0 && endIdx > startIdx) {
          clean = clean.slice(startIdx, endIdx + 1)
        }
        parsed = JSON.parse(clean)
        dbg.push('JSON parseado com sucesso: ' + JSON.stringify(parsed))
      } catch (errParse) {
        dbg.push('falha ao parsear JSON: ' + errParse + ' | raw: ' + rawResponse.slice(0, 100))
      }
    }

    let chosenCategoryId = ''
    let chosenSubcategoryId = ''
    let chosenConfidence = 0
    let chosenReason = ''

    if (parsed) {
      chosenCategoryId = (parsed.category_id || parsed.activity_id || '').trim()
      chosenSubcategoryId = (parsed.subcategory_id || parsed.subactivity_id || '').trim()
      chosenConfidence = typeof parsed.confidence === 'number' ? parsed.confidence : 0
      chosenReason = parsed.reason || ''
    }

    // 9. Fallback heurístico inteligente se IA não conseguiu ou confiança foi baixa
    if ((!chosenCategoryId || chosenConfidence < minConfidence) && allCategories.length > 0) {
      dbg.push('ativando busca heurística de contingência no catálogo')
      const hMatch = heuristicMatch(title + ' ' + description, allCategories)
      if (hMatch && hMatch.confidence >= 0.5) {
        dbg.push('match heurístico encontrado: ' + hMatch.name + ' (' + hMatch.confidence + ')')
        if (!chosenCategoryId || hMatch.confidence > chosenConfidence) {
          chosenCategoryId = hMatch.categoryId
          chosenSubcategoryId = hMatch.subcategoryId
          chosenConfidence = hMatch.confidence
          chosenReason = hMatch.reason
          matchMethod = 'heuristic'
        }
      }
    }

    // 10. Validar e resolver categorias e subcategorias encontradas
    // Suporte tanto por ID exato quanto por correspondência de nome
    let validCategory = null
    let validSubcategory = null

    const findCategoryByIdOrName = function (idOrName) {
      if (!idOrName) return null
      const term = String(idOrName).trim().toLowerCase()
      if (categoryById[idOrName]) return categoryById[idOrName]
      for (let i = 0; i < allCategories.length; i++) {
        const c = allCategories[i]
        if (c.id === idOrName) return c
        const cName = (c.getString('name') || '').trim().toLowerCase()
        if (cName === term) return c
      }
      // busca parcial
      for (let i = 0; i < allCategories.length; i++) {
        const c = allCategories[i]
        const cName = (c.getString('name') || '').trim().toLowerCase()
        if (term.length >= 3 && (cName.indexOf(term) !== -1 || term.indexOf(cName) !== -1)) {
          return c
        }
      }
      return null
    }

    if (chosenCategoryId) {
      const candidate = findCategoryByIdOrName(chosenCategoryId)
      if (candidate) {
        if (candidate.getString('parent')) {
          validSubcategory = candidate
          const parentId = candidate.getString('parent')
          if (categoryById[parentId]) {
            validCategory = categoryById[parentId]
          }
        } else {
          validCategory = candidate
        }
      }
    }

    if (chosenSubcategoryId) {
      const candidateSub = findCategoryByIdOrName(chosenSubcategoryId)
      if (candidateSub) {
        validSubcategory = candidateSub
        const pId = candidateSub.getString('parent')
        if (pId && !validCategory && categoryById[pId]) {
          validCategory = categoryById[pId]
        }
      }
    }

    // Se mesmo após IA + heurística ainda não tiver categoria, seleciona a melhor correspondência no catálogo
    if (!validCategory && allCategories.length > 0) {
      const fallbackMatch = heuristicMatch(title + ' ' + description, allCategories)
      if (fallbackMatch && fallbackMatch.categoryId && categoryById[fallbackMatch.categoryId]) {
        validCategory = categoryById[fallbackMatch.categoryId]
        if (fallbackMatch.subcategoryId && categoryById[fallbackMatch.subcategoryId]) {
          validSubcategory = categoryById[fallbackMatch.subcategoryId]
        }
        chosenConfidence = Math.max(chosenConfidence, fallbackMatch.confidence || 0.4)
        chosenReason =
          chosenReason || fallbackMatch.reason || 'Classificado por aproximação no catálogo.'
        matchMethod = 'heuristic_fallback'
      } else {
        // Fallback garantido: primeira categoria ativa
        const rootCats = allCategories.filter((c) => !c.getString('parent'))
        if (rootCats.length > 0) {
          validCategory = rootCats[0]
          chosenConfidence = Math.max(chosenConfidence, 0.3)
          chosenReason = chosenReason || 'Classificado na atividade padrão do catálogo.'
          matchMethod = 'catalog_default'
        }
      }
    }

    // Se temos subcategoria mas sem categoria principal resolvida, herda do parent da subcategoria
    if (validSubcategory && !validCategory && validSubcategory.getString('parent')) {
      const pId = validSubcategory.getString('parent')
      if (categoryById[pId]) validCategory = categoryById[pId]
    }

    // Se temos categoria principal mas sem subcategoria, e ela possui subatividades, tenta achar a melhor subatividade
    if (validCategory && !validSubcategory) {
      const subList = subcategoryMap[validCategory.id] || []
      if (subList.length > 0) {
        const textToMatch = (title + ' ' + description).toLowerCase()
        let bestSub = null
        for (let sI = 0; sI < subList.length; sI++) {
          const sName = (subList[sI].getString('name') || '').toLowerCase()
          if (sName && textToMatch.indexOf(sName) !== -1) {
            bestSub = subList[sI]
            break
          }
        }
        if (bestSub) {
          validSubcategory = bestSub
        } else {
          validSubcategory = subList[0] // atribui primeira subatividade para não ficar vazio
        }
      }
    }

    // 11. Determinar fila de destino
    let targetQueueId = ''
    if (validSubcategory && validSubcategory.getString('queue')) {
      targetQueueId = validSubcategory.getString('queue')
    } else if (validCategory && validCategory.getString('queue')) {
      targetQueueId = validCategory.getString('queue')
    }
    if (!targetQueueId) {
      targetQueueId = defaultQueueId
    }

    // 12. Regra de autonomia total da IA:
    // Sempre aplicar quando houver qualquer atividade identificada (NUNCA deixar vazio)
    const shouldApply = Boolean(validCategory)
    let finalReason = chosenReason || 'Classificado automaticamente pela IA no catálogo.'
    if (chosenConfidence < minConfidence) {
      finalReason +=
        ' (Classificado com baixa confiança: ' + Math.round(chosenConfidence * 100) + '%)'
    }

    const finalCategoryName = validCategory ? validCategory.getString('name') : ''
    const finalSubcategoryName = validSubcategory ? validSubcategory.getString('name') : ''
    const finalQueueName = getQueueName($app, targetQueueId)

    // 13. Persistir no chamado
    // SLA: fonte ÚNICA de verdade é o catálogo (subatividade > atividade,
    // por campo), com fallback do sistema (30/240 min). Gravado AQUI, junto com
    // a categorização da IA — não depende de nenhum outro caminho preencher.
    const applyCatalogSla = function (app, rec, categoryId, subId) {
      let resp = 0
      let sol = 0
      let actName = ''
      if (subId) {
        try {
          const sub = app.findRecordById('tkt_categories', subId)
          resp = sub.getInt('sla_response_minutes') || 0
          sol = sub.getInt('sla_solution_minutes') || 0
          actName = sub.getString('name') || ''
        } catch (_) {}
      }
      if (categoryId && (resp <= 0 || sol <= 0)) {
        try {
          const main = app.findRecordById('tkt_categories', categoryId)
          if (main) {
            if (resp <= 0) resp = main.getInt('sla_response_minutes') || 0
            if (sol <= 0) sol = main.getInt('sla_solution_minutes') || 0
            if (!actName) actName = main.getString('name') || ''
          }
        } catch (_) {}
      }
      if (resp <= 0) resp = 30
      if (sol <= 0) sol = 240

      // Pauses acumuladas de SLA somam ao prazo de solução — o recálculo
      // da triagem não pode consumir o tempo já parado.
      const pauseTotalMin = rec.getInt('sla_pause_total_minutes') || 0

      // Contabilidade por expediente (empresa operadora) — helper 100% INLINE.
      // REGRA (comprovada): globalThis.bhComputeDeadline publicado por
      // A1_sla_business_hours.js NÃO é visível entre pools de VM da JSVM e o
      // fallback de calendário contínuo gravava prazo FORA do expediente
      // (caso 'Prazo 18/12, 23:52' no card SLA Solução). Sem cadastro de
      // expediente => null => calendário contínuo 24x7 (comportamento correto).
      const bhDeadline = function (fromMs, minutes) {
        if (!minutes || minutes <= 0) return null
        let cs = null
        try {
          const rows = $app.findRecordsByFilter('company_settings', 'id != ""', '', 1, 0)
          if (rows && rows.length > 0) cs = rows[0]
        } catch (_) {}
        if (!cs) return null
        let parsed = null
        try {
          parsed = JSON.parse(String(cs.get('business_hours')))
        } catch (_) {}
        if (!parsed) return null
        const hhmm = function (s) {
          if (!s) return -1
          const m = String(s)
            .trim()
            .match(/^(\d{1,2}):(\d{2})$/)
          if (!m) return -1
          const h = parseInt(m[1], 10)
          const mi = parseInt(m[2], 10)
          if (isNaN(h) || isNaN(mi) || h > 24 || mi > 59) return -1
          return h * 60 + mi
        }
        const week = []
        let hasAny = false
        for (let d = 0; d < 7; d++) {
          const day = parsed[String(d)] || parsed[d] || null
          const en = !!(day && (day.enabled === true || day.enabled === 'true'))
          const st = day ? hhmm(day.start) : -1
          const ed = day ? hhmm(day.end) : -1
          const ok = en && st >= 0 && ed > st
          week.push({ enabled: ok, start: ok ? st : -1, end: ok ? ed : -1 })
          if (ok) hasAny = true
        }
        if (!hasAny) return null
        let offsetMin = -180
        const tz = cs.getString('timezone') || ''
        if (tz && tz !== 'America/Sao_Paulo') {
          const op = parseInt(tz, 10)
          if (!isNaN(op)) offsetMin = op * 60
        }
        let hol = null
        try {
          const hp = JSON.parse(String(cs.get('holidays')))
          if (hp && hp.length) {
            hol = {}
            for (let hi = 0; hi < hp.length; hi++) {
              const it = hp[hi]
              if (!it) continue
              const ds = typeof it === 'string' ? it : String(it.date || '')
              const ymd = ds.match(/^(\d{4})-(\d{2})-(\d{2})/)
              if (ymd) hol[ymd[1] + '-' + ymd[2] + '-' + ymd[3]] = true
              else {
                const dm = ds.match(/^(\d{1,2})\/(\d{1,2})$/)
                if (dm) hol['*-' + ('0' + dm[2]).slice(-2) + '-' + ('0' + dm[1]).slice(-2)] = true
                else hol[ds] = true
              }
            }
          }
        } catch (_) {}
        const keyOf = function (utcMs) {
          const d = new Date(utcMs + offsetMin * 60000)
          return (
            d.getUTCFullYear() +
            '-' +
            ('0' + (d.getUTCMonth() + 1)).slice(-2) +
            '-' +
            ('0' + d.getUTCDate()).slice(-2)
          )
        }
        const nextKey = function (k) {
          const d = new Date(new Date(k + 'T00:00:00Z').getTime() + 86400000)
          return (
            d.getUTCFullYear() +
            '-' +
            ('0' + (d.getUTCMonth() + 1)).slice(-2) +
            '-' +
            ('0' + d.getUTCDate()).slice(-2)
          )
        }
        const winFor = function (k) {
          const d0 = new Date(k + 'T00:00:00Z')
          const day = week[d0.getUTCDay()]
          if (!day || !day.enabled) return null
          if (hol && (hol[k] || hol['*-' + k.slice(5)])) return null
          const base = d0.getTime() - offsetMin * 60000
          return { start: base + day.start * 60000, end: base + day.end * 60000 }
        }
        let remaining = minutes
        let guard = 0
        let cursor = fromMs
        let dKey = keyOf(cursor)
        while (remaining > 0 && guard < 400) {
          guard++
          const win = winFor(dKey)
          if (!win) {
            dKey = nextKey(dKey)
            continue
          }
          if (cursor < win.start) cursor = win.start
          if (cursor >= win.end) {
            dKey = nextKey(dKey)
            continue
          }
          const avail = Math.floor((win.end - cursor) / 60000)
          if (avail >= remaining) {
            cursor += remaining * 60000
            remaining = 0
            break
          }
          remaining -= avail
          cursor = win.end
          dKey = nextKey(dKey)
        }
        if (remaining > 0) return null
        return new Date(cursor).toISOString()
      }
      const nowMs = Date.now()
      let respDl = bhDeadline(nowMs, resp)
      let solDl = bhDeadline(nowMs, sol + pauseTotalMin)
      if (!respDl) respDl = new Date(nowMs + resp * 60000).toISOString()
      if (!solDl) solDl = new Date(nowMs + (sol + pauseTotalMin) * 60000).toISOString()

      return { resp: resp, sol: sol, respDl: respDl, solDl: solDl, actName: actName }
    }

    try {
      let changed = false
      if (validCategory) {
        ticket.set('category', validCategory.id)
        changed = true
      }
      if (validSubcategory) {
        ticket.set('subcategory', validSubcategory.id)
        changed = true
      }
      if (targetQueueId) {
        ticket.set('queue', targetQueueId)
        changed = true
      }

      if (validCategory || validSubcategory) {
        const sla = applyCatalogSla(
          $app,
          ticket,
          validCategory ? validCategory.id : '',
          validSubcategory ? validSubcategory.id : '',
        )
        // Fail-safe: NUNCA encurtar prazo de RESPOSTA já gravado (recálculo
        // só estende — chamados reclassificados depois de já abertos).
        const curRespDlMs = ticket.getString('sla_response_deadline')
          ? new Date(String(ticket.getString('sla_response_deadline')).replace(' ', 'T')).getTime()
          : 0
        const newRespDlMs = new Date(sla.respDl).getTime()
        if (!curRespDlMs || isNaN(curRespDlMs) || newRespDlMs > curRespDlMs) {
          ticket.set('sla_response_deadline', sla.respDl)
        }
        // Fail-safe: NUNCA encurtar prazo de solução já gravado (protege
        // chamados reclassificados depois de já abertos).
        const curSolDlMs = ticket.getString('sla_solution_deadline')
          ? new Date(ticket.getString('sla_solution_deadline')).getTime()
          : 0
        const newSolDlMs = new Date(sla.solDl).getTime()
        if (!curSolDlMs || isNaN(curSolDlMs) || newSolDlMs > curSolDlMs) {
          ticket.set('sla_solution_deadline', sla.solDl)
        }
        ticket.set('sla_source', 'Atividade: ' + (sla.actName || 'Catálogo'))
        dbg.push(
          'SLA aplicado pela IA: resp ' +
            sla.resp +
            'min / sol ' +
            sla.sol +
            'min (' +
            sla.actName +
            ')',
        )
        changed = true
      }

      // Preencher SEMPRE triage_suggestions para o card Triagem por IA funcionar
      const triageSuggestionObj = {
        type: ticket.getString('type') || 'Incidente',
        category: validCategory ? validCategory.id : '',
        category_name: finalCategoryName,
        subcategory: validSubcategory ? validSubcategory.id : '',
        subcategory_name: finalSubcategoryName,
        queue: targetQueueId,
        queue_name: finalQueueName,
        confidence: chosenConfidence,
        reason: finalReason,
        source: matchMethod,
        applied: shouldApply,
      }
      ticket.set('triage_suggestions', triageSuggestionObj)
      changed = true

      if (changed) {
        $app.save(ticket)
        dbg.push('chamado atualizado com sucesso!')
      }

      applied.applied = shouldApply
      applied.category = finalCategoryName
      applied.subcategory = finalSubcategoryName
      applied.queue = finalQueueName
      applied.confidence = chosenConfidence
      applied.reason = finalReason
    } catch (errSave) {
      dbg.push('falha ao salvar chamado: ' + errSave)
      applied.reason = 'Erro ao persistir no chamado: ' + errSave
    }

    // 14. Registrar no histórico de triagem (portal_triage_history)
    recordHistory($app, {
      ticketId,
      ticketNumber,
      title,
      suggestedCategoryId: validCategory ? validCategory.id : '',
      suggestedCategoryName: finalCategoryName,
      suggestedSubcategoryId: validSubcategory ? validSubcategory.id : '',
      suggestedSubcategoryName: finalSubcategoryName,
      queueId: targetQueueId,
      queueName: finalQueueName,
      confidence: chosenConfidence,
      reason: finalReason,
      applied: applied.applied,
      source: 'IA',
      matchMethod: matchMethod,
    })

    var finalRes = Object.assign({}, applied, { debug: dbg })
    return e.json(200, finalRes)
  },
  $apis.requireAuth(),
)

// ROTA AUXILIAR: GET /backend/v1/ai/portal-triage/history?ticketId=...
routerAdd(
  'GET',
  '/backend/v1/ai/portal-triage/history',
  (e) => {
    try {
      const ticketId = e.requestInfo().query.ticketId || e.requestInfo().query.ticket_id || ''
      const limit = parseInt(e.requestInfo().query.limit || '50', 10)

      let filter = 'id != ""'
      if (ticketId) {
        filter += ' && ticket_id = "' + ticketId.replace(/"/g, '') + '"'
      }

      const recs = $app.findRecordsByFilter('portal_triage_history', filter, '-created', limit, 0)
      const list = []
      for (let i = 0; i < recs.length; i++) {
        const r = recs[i]
        list.push({
          id: r.id,
          ticket_id: r.getString('ticket_id'),
          ticket_number: r.getString('ticket_number'),
          title: r.getString('title'),
          suggested_category_id: r.getString('suggested_category_id'),
          suggested_category_name: r.getString('suggested_category_name'),
          suggested_subcategory_id: r.getString('suggested_subcategory_id'),
          suggested_subcategory_name: r.getString('suggested_subcategory_name'),
          queue_id: r.getString('queue_id'),
          queue_name: r.getString('queue_name'),
          confidence: r.getFloat('confidence'),
          reason: r.getString('reason'),
          applied: r.getBool('applied'),
          source: r.getString('source'),
          match_method: r.getString('match_method'),
          created: r.getString('created'),
        })
      }

      return e.json(200, { items: list, total: list.length })
    } catch (err) {
      return e.json(500, { error: 'Falha ao buscar histórico de triagem: ' + err })
    }
  },
  $apis.requireAuth(),
)

// ROTA DE SUGESTÃO PRÉ-CRIAÇÃO (Chamados Filhos / Formulários Interativos): POST /backend/v1/ai/portal-triage/suggest
routerAdd(
  'POST',
  '/backend/v1/ai/portal-triage/suggest',
  (e) => {
    const heuristicMatch = function (text, categories) {
      if (!text) return null
      const clean = text.toLowerCase()
      const keywordsMap = [
        { words: ['vpn', 'acesso remoto', 'anydesk', 'teamviewer', 'openvpn'], boost: 0.85 },
        {
          words: [
            'internet',
            'navegação',
            'sem rede',
            'conexão',
            'wi-fi',
            'wifi',
            'cabo de rede',
            'roteador',
            'link',
          ],
          boost: 0.8,
        },
        {
          words: [
            'email',
            'e-mail',
            'outlook',
            'webmail',
            'caixa postal',
            'troca de senha de email',
          ],
          boost: 0.8,
        },
        {
          words: ['impressora', 'impressão', 'toner', 'imprimir', 'papel preso', 'scanner'],
          boost: 0.8,
        },
        {
          words: [
            'computador',
            'notebook',
            'desktop',
            'não liga',
            'tela azul',
            'formatação',
            'lentidão',
          ],
          boost: 0.75,
        },
        {
          words: [
            'senha',
            'login',
            'bloqueio',
            'desbloqueio',
            'reset de senha',
            'usuário bloqueado',
          ],
          boost: 0.8,
        },
        { words: ['sistema', 'erp', 'software', 'erro no sistema', 'banco de dados'], boost: 0.7 },
      ]

      let best = null
      let maxScore = 0

      for (let i = 0; i < categories.length; i++) {
        const cat = categories[i]
        const name = (cat.getString('name') || '').toLowerCase()
        const desc = (cat.getString('description') || '').toLowerCase()

        let score = 0
        if (name.length >= 4 && clean.includes(name)) {
          score += 0.6
        }

        for (let k = 0; k < keywordsMap.length; k++) {
          const entry = keywordsMap[k]
          for (let w = 0; w < entry.words.length; w++) {
            const word = entry.words[w]
            if (clean.includes(word) && (name.includes(word) || desc.includes(word))) {
              score = Math.max(score, entry.boost)
            }
          }
        }

        if (score > maxScore) {
          maxScore = score
          best = cat
        }
      }

      if (best && maxScore >= 0.5) {
        const isSub = Boolean(best.getString('parent'))
        return {
          categoryId: isSub ? best.getString('parent') : best.id,
          subcategoryId: isSub ? best.id : '',
          name: best.getString('name'),
          confidence: maxScore,
          reason: 'Encaixe heurístico por termos-chave ("' + best.getString('name') + '").',
        }
      }

      return null
    }

    const getQueueName = function (app, queueId) {
      if (!queueId) return ''
      try {
        const q = app.findRecordById('queues', queueId)
        return q ? q.getString('name') || '' : ''
      } catch (_) {
        return ''
      }
    }

    let body = {}
    try {
      body = e.requestInfo().body || {}
    } catch (_) {}

    const title = (body.title || '').trim()
    const description = (body.description || '').trim()

    if (!title && !description) {
      return e.json(400, { error: 'Título ou descrição devem ser fornecidos para sugestão.' })
    }

    // 1. Ler configurações globais
    let triageEnabled = true
    let minConfidence = 0.45
    let defaultQueueId = ''

    try {
      const settingsRecs = $app.findRecordsByFilter('system_settings', 'key = "global"', '', 1, 0)
      if (settingsRecs && settingsRecs.length > 0) {
        const s = settingsRecs[0]
        triageEnabled = s.getBool('portal_auto_triage_enabled')
        const cfgConf = s.getFloat('portal_triage_min_confidence')
        if (cfgConf && cfgConf > 0) minConfidence = cfgConf
        defaultQueueId = s.getString('portal_triage_default_queue') || ''
      }
    } catch (_) {}

    if (!defaultQueueId) {
      try {
        const queues = $app.findRecordsByFilter('queues', 'id != ""', 'name', 1, 0)
        if (queues.length > 0) defaultQueueId = queues[0].id
      } catch (_) {}
    }

    // 2. Montar catálogo completo de atividades e subatividades
    // CONFORMIDADE: nunca oferecer à IA atividades EXCLUÍDAS (soft-delete) ou
    // inativas (mesma regra do bloco de triagem acima).
    // ESCOPO: rotas de sugestão usam categorias de CLIENTE (portal do cliente
    // e chamados filhos herdam a modalidade do chamado pai).
    const suggestScope = body.scope === 'interno' ? 'interno' : 'cliente'
    let allCategories = []
    try {
      const rawCats2 = $app.findRecordsByFilter('tkt_categories', 'id != ""', 'name', 0, 0)
      for (let rc2 = 0; rc2 < rawCats2.length; rc2++) {
        if (rawCats2[rc2].getBool('deleted')) continue
        if (rawCats2[rc2].get('active') === false) continue
        // Filtro por escopo: nunca oferecer à IA categorias de outro escopo
        const catScope2 = rawCats2[rc2].getString('scope') || 'cliente'
        if (catScope2 !== suggestScope) continue
        allCategories.push(rawCats2[rc2])
      }
    } catch (_) {}

    const parentCategories = []
    const subcategoryMap = {}
    const categoryById = {}

    for (let i = 0; i < allCategories.length; i++) {
      const cat = allCategories[i]
      categoryById[cat.id] = cat
      const parentId = cat.getString('parent')
      if (parentId) {
        if (!subcategoryMap[parentId]) subcategoryMap[parentId] = []
        subcategoryMap[parentId].push(cat)
      } else {
        parentCategories.push(cat)
      }
    }

    // 3. Montar resumo de artigos da Base de Conhecimento
    let kbArticles = []
    try {
      kbArticles = $app.findRecordsByFilter(
        'knowledge_articles',
        'status = "published"',
        '-created',
        30,
        0,
      )
    } catch (_) {}

    const kbContext = []
    for (let k = 0; k < kbArticles.length; k++) {
      const art = kbArticles[k]
      const artTitle = art.getString('title') || ''
      const artCategory = art.getString('category') || ''
      const artActivity = art.getString('activity') || ''
      const artTokens = art.getString('tokens') || art.getString('tags') || ''
      const artSummary = (art.getString('content') || '').replace(/<[^>]*>?/gm, ' ').slice(0, 160)
      kbContext.push(
        '- ' +
          artTitle +
          ' (Ref: ' +
          (artActivity || artCategory || 'Geral') +
          (artTokens ? ', tags: ' + artTokens : '') +
          '): ' +
          artSummary,
      )
    }

    // 4. Montar texto do catálogo formatado para o prompt
    const catalogLines = []
    for (let p = 0; p < parentCategories.length; p++) {
      const pCat = parentCategories[p]
      const pId = pCat.id
      const pName = pCat.getString('name') || ''
      const pDesc = pCat.getString('description') || ''
      const pQueue = pCat.getString('queue') || ''
      let line = '[' + pId + '] ' + pName + (pDesc ? ' — ' + pDesc : '')
      if (pQueue) line += ' (Fila: ' + pQueue + ')'
      catalogLines.push(line)

      const subs = subcategoryMap[pId] || []
      for (let s = 0; s < subs.length; s++) {
        const sub = subs[s]
        const sId = sub.id
        const sName = sub.getString('name') || ''
        const sDesc = sub.getString('description') || ''
        const sQueue = sub.getString('queue') || pQueue
        let subLine = '   └── [' + sId + '] Sub: ' + sName + (sDesc ? ' — ' + sDesc : '')
        if (sQueue) subLine += ' (Fila: ' + sQueue + ')'
        catalogLines.push(subLine)
      }
    }

    // 5. Preparar prompt
    const promptText =
      'Analise a solicitação abaixo para categorização no catálogo de serviços:\n\n' +
      'TÍTULO: ' +
      title +
      '\n' +
      'DESCRIÇÃO: ' +
      (description || '(sem descrição)') +
      '\n\n' +
      '=== CATÁLOGO DE ATIVIDADES E SUBATIVIDADES ===\n' +
      catalogLines.join('\n') +
      '\n\n' +
      (kbContext.length > 0
        ? '=== REFERÊNCIAS DA BASE DE CONHECIMENTO ===\n' + kbContext.join('\n') + '\n\n'
        : '') +
      'INSTRUÇÕES:\n' +
      '1. Encontre a atividade principal (category_id) e a subatividade (subcategory_id, se houver correspondente no catálogo).\n' +
      '2. Considere termos do dia a dia: VPN, rede, internet, conexão, Wi-Fi, e-mail, Outlook, impressora, sistema, senha, login, lentidão, formatação, backup, acesso, etc.\n' +
      '3. Responda ESTRITAMENTE em formato JSON puro, sem crases e sem explicações externas:\n' +
      '{"category_id": "...", "subcategory_id": "...", "confidence": 0.85, "reason": "justificativa sucinta"}'

    // 6. Chamada à IA
    let rawResponse = ''
    let matchMethod = 'agent'
    try {
      const agent = $ai.agent('portal-ticket-triage-agent')
      if (agent && typeof agent.send === 'function') {
        const res = agent.send(promptText)
        rawResponse = typeof res === 'string' ? res : res.text || res.reply || JSON.stringify(res)
      } else if (agent && typeof agent.chat === 'function') {
        const res = agent.chat({ message: promptText })
        rawResponse = typeof res === 'string' ? res : res.content || res.text || JSON.stringify(res)
      } else {
        throw new Error('Agente sem send ou chat')
      }
    } catch (_) {
      try {
        const chatRes = $ai.chat({
          model: 'fast',
          messages: [
            {
              role: 'system',
              content:
                'Você é o classificador automático de chamados do Lógos AITSM. Responda APENAS com JSON: {"category_id", "subcategory_id", "confidence", "reason"}.',
            },
            { role: 'user', content: promptText },
          ],
        })
        if (chatRes && chatRes.choices && chatRes.choices.length > 0) {
          rawResponse = chatRes.choices[0].message.content || ''
          matchMethod = 'ai_chat'
        }
      } catch (_) {}
    }

    // 7. Parse do JSON
    let parsed = null
    if (rawResponse) {
      try {
        let clean = rawResponse.trim()
        if (clean.startsWith('```json')) clean = clean.slice(7)
        if (clean.startsWith('```')) clean = clean.slice(3)
        if (clean.endsWith('```')) clean = clean.slice(0, -3)
        clean = clean.trim()

        const startIdx = clean.indexOf('{')
        const endIdx = clean.lastIndexOf('}')
        if (startIdx >= 0 && endIdx > startIdx) {
          clean = clean.slice(startIdx, endIdx + 1)
        }
        parsed = JSON.parse(clean)
      } catch (_) {}
    }

    let chosenCategoryId = ''
    let chosenSubcategoryId = ''
    let chosenConfidence = 0
    let chosenReason = ''

    if (parsed) {
      chosenCategoryId = (parsed.category_id || parsed.activity_id || '').trim()
      chosenSubcategoryId = (parsed.subcategory_id || parsed.subactivity_id || '').trim()
      chosenConfidence = typeof parsed.confidence === 'number' ? parsed.confidence : 0
      chosenReason = parsed.reason || ''
    }

    // 8. Fallback heurístico
    if ((!chosenCategoryId || chosenConfidence < minConfidence) && allCategories.length > 0) {
      const hMatch = heuristicMatch(title + ' ' + description, allCategories)
      if (hMatch && hMatch.confidence >= 0.5) {
        if (!chosenCategoryId || hMatch.confidence > chosenConfidence) {
          chosenCategoryId = hMatch.categoryId
          chosenSubcategoryId = hMatch.subcategoryId
          chosenConfidence = hMatch.confidence
          chosenReason = hMatch.reason
          matchMethod = 'heuristic'
        }
      }
    }

    // 9. Validar ids existentes
    let validCategory = null
    let validSubcategory = null

    if (chosenCategoryId && categoryById[chosenCategoryId]) {
      const candidate = categoryById[chosenCategoryId]
      if (candidate.getString('parent')) {
        validSubcategory = candidate
        const parentId = candidate.getString('parent')
        if (categoryById[parentId]) {
          validCategory = categoryById[parentId]
        }
      } else {
        validCategory = candidate
      }
    }

    if (chosenSubcategoryId && categoryById[chosenSubcategoryId]) {
      const candidateSub = categoryById[chosenSubcategoryId]
      validSubcategory = candidateSub
      const pId = candidateSub.getString('parent')
      if (pId && !validCategory && categoryById[pId]) {
        validCategory = categoryById[pId]
      }
    }

    // 10. Fila associada
    let targetQueueId = ''
    if (validSubcategory && validSubcategory.getString('queue')) {
      targetQueueId = validSubcategory.getString('queue')
    } else if (validCategory && validCategory.getString('queue')) {
      targetQueueId = validCategory.getString('queue')
    }
    if (!targetQueueId) {
      targetQueueId = defaultQueueId
    }

    return e.json(200, {
      category_id: validCategory ? validCategory.id : '',
      category_name: validCategory ? validCategory.getString('name') : '',
      subcategory_id: validSubcategory ? validSubcategory.id : '',
      subcategory_name: validSubcategory ? validSubcategory.getString('name') : '',
      queue_id: targetQueueId,
      queue_name: getQueueName($app, targetQueueId),
      confidence: chosenConfidence,
      reason:
        chosenReason ||
        (validCategory
          ? 'Classificado com base no catálogo de serviços.'
          : 'Não foi possível identificar categoria com confiança.'),
      match_method: matchMethod,
      min_confidence: minConfidence,
    })
  },
  $apis.requireAuth(),
)
