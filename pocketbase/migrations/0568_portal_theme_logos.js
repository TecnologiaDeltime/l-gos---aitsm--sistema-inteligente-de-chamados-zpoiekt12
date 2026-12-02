migrate(
  (app) => {
    // Novos campos de logotipo por tema para os portais externos em design_settings:
    // - portal do colaborador (login /portal/colaborador)
    // - portal do ponto focal (login /cliente)
    // Cada portal ganha uma variante para o Modo Claro e outra para o Modo Escuro.
    // O logotipo de documentos (report_logo) permanece inalterado.
    const col = app.findCollectionByNameOrId('design_settings')

    const logoFileFields = [
      'portal_colab_logo_light',
      'portal_colab_logo_dark',
      'portal_focal_logo_light',
      'portal_focal_logo_dark',
    ]

    for (const fieldName of logoFileFields) {
      if (!col.fields.getByName(fieldName)) {
        col.fields.add(
          new FileField({
            name: fieldName,
            maxSelect: 1,
            maxSize: 2097152, // 2MB
            mimeTypes: ['image/png', 'image/jpeg', 'image/svg+xml', 'image/webp'],
          }),
        )
      }
    }

    app.save(col)
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('design_settings')
      const names = [
        'portal_colab_logo_light',
        'portal_colab_logo_dark',
        'portal_focal_logo_light',
        'portal_focal_logo_dark',
      ]
      for (const n of names) {
        try {
          col.fields.removeByName(n)
        } catch (_) {}
      }
      app.save(col)
    } catch (_) {}
  },
)
