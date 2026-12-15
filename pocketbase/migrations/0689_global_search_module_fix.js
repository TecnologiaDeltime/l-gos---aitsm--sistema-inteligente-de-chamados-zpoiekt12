/// <reference path="../pb_data/types.d.ts" />
// ============================================================================
// 0689 — Correção da permissão global_search_view: module_key 'sistema' →
// 'settings'. O item do catálogo em src/lib/permissions-registry.ts é
// settings.global_search_view; a 0688 semeou com module_key='sistema', o que
// fazia canView('global_search_view') negar para perfis não-admin.
// Passos:
//   1) UPDATE nas linhas já semeadas (module_key='sistema') → 'settings';
//   2) idempotente: semeia o item em 'settings' para perfis que ainda não o
//      possuem (mesma regra da 0688: granted=true para todos; a busca só
//      retorna dados de módulos que o perfil já pode ler).
// ============================================================================
migrate(
  (app) => {
    if (!app.hasTable('profile_permissions') || !app.hasTable('profiles')) return

    // 1) corrige o module_key das linhas semeadas pela 0688
    try {
      app
        .db()
        .newQuery(
          'UPDATE profile_permissions SET module_key = "settings" WHERE item_key = "global_search_view" AND module_key != "settings"',
        )
        .execute()
    } catch (_) {}

    // 2) idempotente: garante o item em 'settings' para todos os perfis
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

    const moduleKey = 'settings'
    const itemKey = 'global_search_view'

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
      if (existing.length > 0) continue // já semeado no módulo correto

      const rec = new Record(permCol)
      rec.set('profile', prof.id)
      rec.set('module_key', moduleKey)
      rec.set('item_key', itemKey)
      rec.set('granted', true)
      rec.set('level', isPrivileged ? 'edit' : 'view')
      app.save(rec)
    }
  },
  (app) => {
    // Down: remove o item semeado (mesma conduta da 0688)
    try {
      app
        .db()
        .newQuery('DELETE FROM profile_permissions WHERE item_key = "global_search_view"')
        .execute()
    } catch (_) {}
  },
)
