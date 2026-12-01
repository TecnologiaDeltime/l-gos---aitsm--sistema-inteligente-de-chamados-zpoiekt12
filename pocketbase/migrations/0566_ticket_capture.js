migrate(
  (app) => {
    // Campos de CAPTURA do chamado (botão "Capturar" na ficha):
    // - captured_by: operador que capturou (relation users)
    // - captured_at: data/hora da captura
    // - captured_by_name: nome denormalizado (para fila/PDF sem expand)
    const col = app.findCollectionByNameOrId('tickets')

    if (!col.fields.getByName('captured_by')) {
      col.fields.add(
        new RelationField({
          name: 'captured_by',
          collectionId: '_pb_users_auth_',
          maxSelect: 1,
        }),
      )
    }
    if (!col.fields.getByName('captured_at')) {
      col.fields.add(new DateField({ name: 'captured_at' }))
    }
    if (!col.fields.getByName('captured_by_name')) {
      col.fields.add(new TextField({ name: 'captured_by_name', max: 200 }))
    }

    app.save(col)
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('tickets')
      for (const n of ['captured_by', 'captured_at', 'captured_by_name']) {
        try {
          col.fields.removeByName(n)
        } catch (_) {}
      }
      app.save(col)
    } catch (_) {}
  },
)
