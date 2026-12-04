/// <reference path="../pb_data/types.d.ts" />

// 0577 — Recurso "Quem viu o chamado":
// 1) Garante os campos first_viewed_at / last_viewed_at na coleção
//    ticket_views (a coleção em si já existe desde a migração 0061).
//    first_viewed_at = primeira visualização do usuário no chamado;
//    last_viewed_at = última visualização (atualizada a cada reabertura).
// 2) Índice único (ticket, user): evita registro duplicado do mesmo usuário
//    no mesmo chamado — a reabertura ATUALIZA last_viewed_at em vez de criar
//    nova linha.
// 3) Permissão granular "ticket_viewers" (Quem Viu o Chamado), módulo tickets:
//    semeada em TODOS os perfis com granted=false, ligada APENAS em
//    Administrador e Qualidade (mesmo padrão da migração 0576_ticket_delete).
// Idempotente: reexecutar não duplica campos, índice nem permissões.
migrate(
  (app) => {
    // ---------- 1) Campos first_viewed_at / last_viewed_at ----------
    var col = app.findCollectionByNameOrId('ticket_views')

    var changed = false
    if (!col.fields.getByName('first_viewed_at')) {
      col.fields.add(new DateField({ name: 'first_viewed_at' }))
      changed = true
    }
    if (!col.fields.getByName('last_viewed_at')) {
      col.fields.add(new DateField({ name: 'last_viewed_at' }))
      changed = true
    }

    // ---------- 2) Índice único (ticket, user) ----------
    var hasUniqueIdx = false
    for (var i = 0; i < col.indexes.length; i++) {
      if (col.indexes[i].indexOf('idx_ticket_views_ticket_user') !== -1) {
        hasUniqueIdx = true
        break
      }
    }
    if (!hasUniqueIdx) {
      col.indexes.push(
        'CREATE UNIQUE INDEX idx_ticket_views_ticket_user ON ticket_views (ticket, user)',
      )
      changed = true
    }
    if (changed) {
      app.save(col)
    }

    // Retroativo: preenche first/last_viewed_at de registros antigos que só
    // têm viewed_at (vazio = nada a fazer).
    try {
      app
        .db()
        .newQuery(
          "UPDATE ticket_views SET first_viewed_at = COALESCE(viewed_at, created), last_viewed_at = COALESCE(viewed_at, updated) WHERE first_viewed_at IS NULL OR first_viewed_at = ''",
        )
        .execute()
    } catch (_) {}

    // ---------- 3) Permissão "ticket_viewers" no catálogo ----------
    if (!app.hasTable('profile_permissions') || !app.hasTable('profiles')) return

    var permCol = app.findCollectionByNameOrId('profile_permissions')
    var profiles = app.findRecordsByFilter('profiles', 'id != ""', '', 0, 0)

    for (var p = 0; p < profiles.length; p++) {
      var prof = profiles[p]
      var profileId = prof.id
      var profName = (prof.getString('name') || '').toLowerCase()

      // Apenas os perfis Administrador e Qualidade recebem a permissão.
      var allowed =
        profName.indexOf('admin') !== -1 ||
        profName === 'qualidade' ||
        profName.indexOf('qualidade') !== -1

      var existing = app.findRecordsByFilter(
        'profile_permissions',
        'profile = "' + profileId + '" && module_key = "tickets" && item_key = "ticket_viewers"',
        '',
        1,
        0,
      )
      if (existing.length > 0) {
        var ex = existing[0]
        if (ex.getBool('granted') !== allowed) {
          ex.set('granted', allowed)
          ex.set('level', allowed ? 'edit' : 'view')
          app.save(ex)
        }
        continue
      }

      var rec = new Record(permCol)
      rec.set('profile', profileId)
      rec.set('module_key', 'tickets')
      rec.set('item_key', 'ticket_viewers')
      rec.set('granted', allowed)
      rec.set('level', allowed ? 'edit' : 'view')
      app.save(rec)
    }
  },
  (app) => {
    // Down: remove a permissão semeada e os campos/índice adicionados.
    if (app.hasTable('profile_permissions')) {
      app
        .db()
        .newQuery(
          'DELETE FROM profile_permissions WHERE module_key = "tickets" AND item_key = "ticket_viewers"',
        )
        .execute()
    }
    try {
      var c = app.findCollectionByNameOrId('ticket_views')
      try {
        c.fields.removeByName('first_viewed_at')
      } catch (_) {}
      try {
        c.fields.removeByName('last_viewed_at')
      } catch (_) {}
      var kept = []
      for (var i = 0; i < c.indexes.length; i++) {
        if (c.indexes[i].indexOf('idx_ticket_views_ticket_user') === -1) kept.push(c.indexes[i])
      }
      c.indexes = kept
      app.save(c)
    } catch (_) {}
  },
)
