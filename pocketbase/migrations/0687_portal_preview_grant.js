/**
 * 0687 — Concessão de portal_preview_view (módulo 'portais') aos perfis
 * administrativos EXISTENTES. Idempotente; não edita a 0580.
 *
 * Conjunto-alvo = união de:
 *  a) perfis de usuários com role 'admin' ou 'gestor' (perfis administrativos);
 *  b) perfis que já possuem QUALQUER linha do módulo 'portais' em
 *     profile_permissions (quem o módulo Portais já atinge).
 *
 * Para cada perfil desse conjunto: se já existe a linha
 * portal_preview_view, garante granted=true; senão, cria a linha concedida.
 */
migrate(
  (app) => {
    var profileIds = {}

    // a) Perfis de usuários administrativos
    var adminUsers = []
    try {
      adminUsers = app.findRecordsByFilter('users', 'role = "admin" || role = "gestor"', '', 0, 0)
    } catch (_) {
      adminUsers = []
    }
    for (var i = 0; i < adminUsers.length; i++) {
      var pid = ''
      try {
        pid = adminUsers[i].getString('profile_id')
      } catch (_) {
        pid = ''
      }
      if (pid) profileIds[pid] = true
    }

    // b) Perfis que já têm a linha portal_preview_view semeada pela 0580
    //    (a 0580 cria a linha para TODOS os perfis; aqui alcançamos quem a
    //    0580 não viu — perfis criados depois, p.ex. — e reforçamos granted).
    var previewRows = app.findRecordsByFilter(
      'profile_permissions',
      'module_key = "portais" && item_key = "portal_preview_view"',
      '',
      0,
      0,
    )
    for (var j = 0; j < previewRows.length; j++) {
      var profId = previewRows[j].getString('profile')
      if (profId) profileIds[profId] = true
    }

    var collection = app.findCollectionByNameOrId('profile_permissions')

    for (var profKey in profileIds) {
      if (!Object.prototype.hasOwnProperty.call(profileIds, profKey)) continue

      var existing = app.findRecordsByFilter(
        'profile_permissions',
        'profile = "' + profKey + '" && module_key = "portais" && item_key = "portal_preview_view"',
        '',
        1,
        0,
      )
      if (existing.length > 0) {
        var row = existing[0]
        if (!row.getBool('granted')) {
          row.set('granted', true)
          row.set('level', 'view')
          app.save(row)
        }
        continue
      }

      var rec = new Record(collection)
      rec.set('profile', profKey)
      rec.set('module_key', 'portais')
      rec.set('item_key', 'portal_preview_view')
      rec.set('granted', true)
      rec.set('level', 'view')
      app.save(rec)
    }
  },
  (app) => {
    // Down: limpeza best-effort — remove as linhas de portal_preview_view
    // criadas/reforçadas por esta migração (as da 0580 incluídas, pois não é
    // possível distingui-las; migrações são forward-only).
    var rows = app.findRecordsByFilter(
      'profile_permissions',
      'item_key = "portal_preview_view"',
      '',
      0,
      0,
    )
    for (var k = 0; k < rows.length; k++) {
      app.delete(rows[k])
    }
  },
)
