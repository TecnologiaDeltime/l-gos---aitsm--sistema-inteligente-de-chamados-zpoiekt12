migrate(
  (app) => {
    // Novos campos de logotipo por contexto e tema em design_settings:
    // - menu (barra lateral/principal), topbar (barra superior), login (tela de entrada)
    // Cada contexto ganha uma variante para o Modo Claro e outra para o Modo Escuro.
    // O logotipo de documentos (report_logo) permanece inalterado.
    const col = app.findCollectionByNameOrId('design_settings')

    const logoFileFields = [
      'menu_logo_light',
      'menu_logo_dark',
      'topbar_logo_light',
      'topbar_logo_dark',
      'login_logo_light',
      'login_logo_dark',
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
        'menu_logo_light',
        'menu_logo_dark',
        'topbar_logo_light',
        'topbar_logo_dark',
        'login_logo_light',
        'login_logo_dark',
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
