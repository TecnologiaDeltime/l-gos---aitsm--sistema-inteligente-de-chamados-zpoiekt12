/// <reference path="../pb_data/types.d.ts" />
// ============================================================================
// 0580 — Visualização de Portais (admin/gestor): semeia a permissão
// portal_preview_view (módulo "portais", item já registrado no catálogo do
// frontend) nos perfis do sistema:
//   - perfis admin/gestor => granted = true, level = 'view'
//   - demais perfis       => granted = false (gestão libera pela matriz)
// Idempotente: pula perfis que já possuem o registro.
// ============================================================================
migrate(
  (app) => {
    if (!app.hasTable('profile_permissions') || !app.hasTable('profiles')) return

    let profiles = []
    try {
      profiles = app.findRecordsByFilter('profiles', 'id != ""', '', 0, 0)
    } catch (_) {
      profiles = []
    }

    let permCol = null
    try {
      permCol = app.findCollectionByNameOrId('profile_permissions')
    } catch (_) {
      return
    }

    const moduleKey = 'portais'
    const itemKey = 'portal_preview_view'

    for (let i = 0; i < profiles.length; i++) {
      const prof = profiles[i]
      const profName = (prof.getString('name') || '').toLowerCase()
      const isPrivileged = profName.indexOf('admin') !== -1 || profName.indexOf('gestor') !== -1

      let existing = []
      try {
        existing = app.findRecordsByFilter(
          'profile_permissions',
          'profile = "' +
            prof.id +
            '" && module_key = "' +
            moduleKey +
            '" && item_key = "' +
            itemKey +
            '"',
          '',
          1,
          0,
        )
      } catch (_) {
        existing = []
      }
      if (existing.length > 0) continue // já semeado

      const rec = new Record(permCol)
      rec.set('profile', prof.id)
      rec.set('module_key', moduleKey)
      rec.set('item_key', itemKey)
      rec.set('granted', isPrivileged)
      rec.set('level', 'view')
      app.save(rec)
    }
  },
  (app) => {
    try {
      app
        .db()
        .newQuery(
          'DELETE FROM profile_permissions WHERE module_key = "portais" AND item_key = "portal_preview_view"',
        )
        .execute()
    } catch (_) {}
  },
)
