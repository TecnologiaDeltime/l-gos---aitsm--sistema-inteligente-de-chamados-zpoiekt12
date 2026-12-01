migrate(
  (app) => {
    // Campo de status do artigo da Base de Conhecimento.
    // Usado pelo filtro status = "published" dos procedimentos recomendados na ficha do chamado.
    const col = app.findCollectionByNameOrId('knowledge_articles')

    if (!col.fields.getByName('status')) {
      col.fields.add(
        new SelectField({
          name: 'status',
          values: ['draft', 'published'],
          maxSelect: 1,
        }),
      )
    }

    app.save(col)

    // Artigos existentes nascem publicados (não somem da ficha do chamado).
    const rows = app.findRecordsByFilter('knowledge_articles', '', '', 0, 0)
    for (const r of rows) {
      if (!r.getString('status')) {
        r.set('status', 'published')
        app.save(r)
      }
    }
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('knowledge_articles')
      try {
        col.fields.removeByName('status')
      } catch (_) {}
      app.save(col)
    } catch (_) {}
  },
)
