// 0737_ai_text_review_permission.js — Permissão 'tickets_ai_text_review'
// (Correção de Texto por IA — Logs e Resolução) semeada nos perfis.
// Regra permanente do projeto: recurso novo precisa de item no catálogo.
// Todos os perfis recebem a linha (granted=false, rastreável na matriz);
// ligam a permissão: Administrador, Qualidade, Gestor, Helpdesk, Field (quem
// escreve log/resolução no dia a dia). Idempotente.
// Padrão JSVM de migração: parâmetro `app` (NÃO usar $app aqui).

migrate(
  (app) => {
    if (!app.hasTable('profile_permissions') || !app.hasTable('profiles')) return

    var permCol = app.findCollectionByNameOrId('profile_permissions')
    var itemKey = 'tickets_ai_text_review'
    var profiles = app.findRecordsByFilter('profiles', 'id != ""', '', 0, 0)

    for (var i = 0; i < profiles.length; i++) {
      var prof = profiles[i]
      var profileId = prof.id
      var profName = (prof.getString('name') || '').toLowerCase()
      var isSystem = !!prof.getBool('is_system')

      var allowed =
        profName.indexOf('admin') !== -1 ||
        profName.indexOf('gestor') !== -1 ||
        profName.indexOf('qualidade') !== -1 ||
        profName.indexOf('helpdesk') !== -1 ||
        profName.indexOf('field') !== -1 ||
        isSystem

      var existing = app.findRecordsByFilter(
        'profile_permissions',
        'profile = "' + profileId + '" && module_key = "tickets" && item_key = "' + itemKey + '"',
        '',
        1,
        0,
      )
      if (existing.length > 0) {
        var ex = existing[0]
        if (ex.getBool('granted') !== allowed) {
          ex.set('granted', allowed)
          app.save(ex)
        }
        continue
      }

      var rec = new Record(permCol)
      rec.set('profile', profileId)
      rec.set('module_key', 'tickets')
      rec.set('item_key', itemKey)
      rec.set('granted', allowed)
      rec.set('level', allowed ? 'edit' : 'view')
      app.save(rec)
    }
  },
  (app) => {
    if (app.hasTable('profile_permissions')) {
      app
        .db()
        .newQuery('DELETE FROM profile_permissions WHERE item_key = "tickets_ai_text_review"')
        .execute()
    }
  },
)
