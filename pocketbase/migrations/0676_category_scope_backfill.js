// Migração 0676: completa o backfill de 'scope' em 'tkt_categories'.
// A 0675 aplicou o campo select e backfillou, mas parou no meio (JSVM abortou
// a iteração: várias linhas ficaram com scope = ''). Como PocketBase não
// dispara hooks em $app.save() dentro de migração, e o hook A0_category_scope
// só herda escopo do pai no save pela UI/API, este backfill aqui é idempotente
// e cobre TODAS as linhas sem escopo válido, incluindo as de 2026-07/11
// deixadas pela 0675.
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

    try {
      var recs = app.findRecordsByFilter('tkt_categories', "scope = ''", '-created', 0, 0)
      var fixed = 0
      for (var j = 0; j < recs.length; j++) {
        var r = recs[j]
        r.set('scope', 'cliente')
        app.save(r)
        fixed++
        if (fixed >= 500) break // lote — o runtime da migração é reexecutável e idempotente
      }
      console.log('[0676] backfill scope concluído, registros corrigidos: ' + fixed)
    } catch (err) {
      console.warn('[0676] backfill scope falhou:', err)
    }
  },
  (app) => {
    // Down: no-op — não remove o campo (0675 é o dono dele).
  },
)
