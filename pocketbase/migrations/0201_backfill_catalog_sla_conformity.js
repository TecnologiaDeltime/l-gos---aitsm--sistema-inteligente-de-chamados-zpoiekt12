/// <reference path="../pb_data/types.d.ts" />
/**
 * 0201 — Conformidade de SLA do catálogo em chamados abertos.
 *
 * Alvo: chamados Novo/Em Triagem/Aguardando Atribuição/Em Atendimento cuja
 * subcategory aponta para uma ATIVIDADE EXCLUÍDA (soft-delete) da
 * tkt_categories — a duplicata excluída aplicava prazo errado (caso
 * 'Computador não liga': 240min da duplicata excluída em vez dos 480min da
 * ativa). Reaponta a subcategory para a atividade ATIVA de mesmo nome (mesmo
 * parent) quando existir, e recalcula os prazos a partir dela.
 *
 * "Nunca encurtar": só grava se o NOVO prazo de solução for MAIOR que o já
 * gravado — pausas e regras da v0.0.626 são preservadas.
 * Idempotente: chamados já conformes não são tocados.
 */
migrate(
  (app) => {
    const openStatuses = ['Novo', 'Em Triagem', 'Aguardando Atribuição', 'Em Atendimento']
    let repointed = 0
    let slaFixed = 0

    // Índice de atividades ATIVAS por nome (para re-apontar excluídas).
    const activeByName = {}
    let cats = []
    try {
      cats = app.findRecordsByFilter('tkt_categories', 'deleted != true && active = true', '', 0, 0)
    } catch (_) {
      try {
        cats = app.findRecordsByFilter('tkt_categories', 'id != ""', '', 0, 0)
      } catch (_e2) {
        cats = []
      }
    }
    for (const c of cats) {
      const nm = (c.getString('name') || '').trim()
      if (nm) activeByName[nm] = c
    }

    for (const status of openStatuses) {
      let records = []
      try {
        records = app.findRecordsByFilter(
          'tickets',
          "status = '" + status + "'",
          '-created',
          500,
          0,
        )
      } catch (_) {
        continue
      }

      for (const rec of records) {
        try {
          const subId = rec.getString('subcategory') || ''
          if (!subId) continue

          let sub = null
          try {
            sub = app.findRecordById('tkt_categories', subId)
          } catch (_) {}

          if (sub && !sub.getBool('deleted')) continue // já conforme

          // Encontrar substituta ATIVA: mesmo nome e mesmo parent.
          const oldName = sub ? (sub.getString('name') || '').trim() : ''
          const oldParent = sub ? sub.getString('parent') : ''
          let replacement = null
          for (const nm in activeByName) {
            const cand = activeByName[nm]
            if (cand.getString('parent') === oldParent && nm === oldName) {
              replacement = cand
              break
            }
          }

          if (replacement) {
            rec.set('subcategory', replacement.id)
            repointed++
          } else {
            // Sem substituta ativa: limpa a atividade excluída para o
            // fallback (categoria principal → contrato) assumir.
            rec.set('subcategory', '')
            sub = null
          }
          sub = replacement || null

          // Recalcular SLA a partir da atividade (nova) ou do fallback.
          let resp = 0
          let sol = 0
          let actName = ''
          if (sub) {
            resp = sub.getInt('sla_response_minutes') || 0
            sol = sub.getInt('sla_solution_minutes') || 0
            actName = sub.getString('name') || ''
          }
          const catId = rec.getString('category') || ''
          if (catId && (resp <= 0 || sol <= 0)) {
            try {
              const main = app.findRecordById('tkt_categories', catId)
              if (main && !main.getBool('deleted')) {
                if (resp <= 0) resp = main.getInt('sla_response_minutes') || 0
                if (sol <= 0) sol = main.getInt('sla_solution_minutes') || 0
                if (!actName) actName = main.getString('name') || ''
              }
            } catch (_) {}
          }
          if (resp <= 0) resp = 30
          if (sol <= 0) sol = 240

          const createdStr = rec.getString('created')
          const createdMs = createdStr ? new Date(createdStr).getTime() : Date.now()
          const baseMs = isNaN(createdMs) ? Date.now() : createdMs
          const newSolDeadline = new Date(baseMs + sol * 60000).toISOString()

          const oldSolDeadline = rec.getString('sla_solution_deadline') || ''
          if (!oldSolDeadline || new Date(newSolDeadline) > new Date(oldSolDeadline)) {
            rec.set('sla_solution_deadline', newSolDeadline)
            if (rec.getString('sla_source') !== 'Sistema: conformidade catálogo') {
              rec.set('sla_source', 'Sistema: conformidade catálogo')
            }
          }
          if (!rec.getString('sla_response_deadline')) {
            rec.set('sla_response_deadline', new Date(baseMs + resp * 60000).toISOString())
          }
          app.save(rec)
          slaFixed++
        } catch (err) {
          console.log('[0201] falha ao conformar chamado ' + rec.id + ': ' + err)
        }
      }
    }

    console.log(
      '[0201] conformidade de SLA do catálogo: ' +
        repointed +
        ' chamado(s) re-apontado(s), ' +
        slaFixed +
        ' salvos',
    )
  },
  (app) => {
    // Down: no-op (re-apontamentos e prazos gravados permanecem)
  },
)
