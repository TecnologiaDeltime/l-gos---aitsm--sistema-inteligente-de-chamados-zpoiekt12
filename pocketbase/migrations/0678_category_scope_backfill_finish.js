// Migração 0678: finaliza o backfill de 'scope' em 'tkt_categories'.
// A 0675 (full-scan) abortou no JSVM e a 0676 corrigiu no máximo um lote de
// 500 linhas antes de ser reescrita; sobraram categorias com scope = ''
// (inclusive de 2026-11). Este backfill é idempotente: processa em lotes de
// 500, repetindo passes até não restar nenhuma linha sem escopo válido.
// PocketBase não dispara hooks em app.save() dentro de migração, por isso o
// A0_category_scope (herança de escopo do pai) não interfere aqui.
migrate(
  (app) => {
    try {
      var col = app.findCollectionByNameOrId('tkt_categories')
      var found = false
      for (var i = 0; i < col.fields.length; i++) {
        if (col.fields[i].name === 'scope') found = true
      }
      if (!found) return // campo não existe — nada a backfillar
    } catch (_) {
      return // coleção não existe (base vazia) — no-op
    }

    var total = 0
    try {
      // Loop de passes: cada pass corrige até 500 linhas; repete até zerar.
      for (var pass = 0; pass < 100; pass++) {
        var recs = app.findRecordsByFilter('tkt_categories', "scope = ''", '-created', 0, 500)
        if (!recs || recs.length === 0) break
        for (var j = 0; j < recs.length; j++) {
          var r = recs[j]
          // Herda o escopo do pai quando existir; senão assume 'cliente'.
          var scope = 'cliente'
          var parentId = String(r.get('parent') || '')
          if (parentId) {
            try {
              var pai = app.findRecordById('tkt_categories', parentId)
              var paiScope = String(pai.get('scope') || '')
              if (paiScope === 'interno') scope = 'interno'
            } catch (_e) {
              // pai inexistente/excluído — mantém 'cliente'
            }
          }
          r.set('scope', scope)
          app.save(r)
          total++
        }
      }
      console.log('[0678] backfill scope concluído, registros corrigidos: ' + total)
    } catch (err) {
      console.warn('[0678] backfill scope falhou após ' + total + ' registros:', err)
    }
  },
  (app) => {
    // Down: no-op — não remove o campo (0675 é o dono dele).
  },
)
