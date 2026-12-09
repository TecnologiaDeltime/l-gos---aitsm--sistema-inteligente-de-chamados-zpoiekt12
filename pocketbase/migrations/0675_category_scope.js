// Migração 0675: campo de escopo 'scope' em 'tkt_categories'.
// Valores: 'cliente' (padrão) | 'interno'. Preserva o comportamento atual:
// TODAS as categorias existentes são backfilladas para 'cliente' (idempotente —
// em base vazia/replay é no-op). Atividade/subcategoria herda o escopo do pai
// no save (hook A0_category_scope).
migrate(
  (app) => {
    try {
      var col = app.findCollectionByNameOrId('tkt_categories')
      var found = false
      for (var i = 0; i < col.fields.length; i++) {
        if (col.fields[i].name === 'scope') found = true
      }
      if (!found) {
        col.fields.add(
          new SelectField({
            name: 'scope',
            values: ['cliente', 'interno'],
            maxSelect: 1,
            defaultValue: 'cliente',
          }),
        )
        app.save(col)
      }
    } catch (_) {
      // coleção tkt_categories não existe (base vazia) — nada a fazer
      return
    }

    // Backfill idempotente: qualquer registro sem escopo válido vira 'cliente'
    try {
      var recs = app.findRecordsByFilter('tkt_categories', 'id != ""', '-created', 0, 0)
      for (var j = 0; j < recs.length; j++) {
        var r = recs[j]
        var v = String(r.get('scope') || '').trim()
        if (v !== 'cliente' && v !== 'interno') {
          r.set('scope', 'cliente')
          app.save(r)
        }
      }
    } catch (err) {
      console.warn('[0675] backfill scope falhou:', err)
    }
  },
  (app) => {
    try {
      var colDown = app.findCollectionByNameOrId('tkt_categories')
      for (var k = colDown.fields.length - 1; k >= 0; k--) {
        if (colDown.fields[k].name === 'scope') {
          colDown.fields.removeByName('scope')
          app.save(colDown)
        }
      }
    } catch (_) {}
  },
)
