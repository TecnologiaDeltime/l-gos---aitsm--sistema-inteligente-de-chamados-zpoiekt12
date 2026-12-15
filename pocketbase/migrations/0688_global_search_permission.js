/// <reference path="../pb_data/types.d.ts" />
// ============================================================================
// 0688 — Permissão global_search_view (módulo "sistema"): recurso novo —
// Busca Global no cabeçalho (Ctrl+K). Semear a linha em profile_permissions
// para TODOS os perfis:
//   - perfis admin/gestor => granted = true, level = 'view'
//   - demais perfis       => granted = true também (a busca só retorna dados
//     dos módulos que o perfil já pode ler; é um atalho de navegação, não uma
//     fonte nova de dados). A gestão pode retirar pela matriz de permissões.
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

    const moduleKey = 'sistema'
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
      if (existing.length > 0) continue // já semeado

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
    try {
      app
        .db()
        .newQuery(
          'DELETE FROM profile_permissions WHERE module_key = "sistema" AND item_key = "global_search_view"',
        )
        .execute()
    } catch (_) {}
  },
)
