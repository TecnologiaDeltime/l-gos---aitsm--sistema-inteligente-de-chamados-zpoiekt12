/// <reference path="../pb_data/types.d.ts" />
// ============================================================================
// 0574 — Painel de Agentes (Dashboard): semeia a permissão granular
// dashboard.agents_dashboard_view (item já registrado no catálogo do frontend)
// nos perfis do sistema:
//   - admin / gestor => granted = true, level = 'configure'
//   - demais perfis  => granted = false (item visível na matriz, não concedido;
//     a gestão libera pela tela Perfis de Acesso)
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

    const moduleKey = 'dashboard'
    const itemKey = 'agents_dashboard_view'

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
      rec.set('level', isPrivileged ? 'configure' : 'view')
      app.save(rec)
    }
  },
  (app) => {
    try {
      app
        .db()
        .newQuery(
          'DELETE FROM profile_permissions WHERE module_key = "dashboard" AND item_key = "agents_dashboard_view"',
        )
        .execute()
    } catch (_) {}
  },
)
