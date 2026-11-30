// Migração 0563: Comitê Interno de Mudanças (voto por empresa cadastrada).
// 1) Coleção 'change_committee' ganha o campo bool 'is_internal'.
// 2) Nova coleção 'change_committee_votes' (um voto por membro por mudança,
//    garantido por índice único change+voter). O próprio membro cria/troca o
//    voto (Aprovado/Recusado); contagem visível a todos os logados.
// Idempotente: em base vazia (replay) a criação é pulada e a migração é no-op.
migrate(
  (app) => {
    // 1) campo is_internal em change_committee
    try {
      var cc = app.findCollectionByNameOrId('change_committee')
      var found = false
      for (var i = 0; i < cc.fields.length; i++) {
        if (cc.fields[i].name === 'is_internal') found = true
      }
      if (!found) {
        cc.fields.add({
          name: 'is_internal',
          type: 'bool',
        })
        app.save(cc)
      }
    } catch (_) {
      // coleção change_committee não existe (base vazia) — nada a fazer
    }

    // 2) coleção de votos do comitê interno
    var changesCol
    var usersCol
    try {
      changesCol = app.findCollectionByNameOrId('changes')
      usersCol = app.findCollectionByNameOrId('users')
    } catch (_) {
      // Base vazia (replay em cópia/template): nada a fazer.
      return
    }

    var needsCreate = true
    try {
      app.findCollectionByNameOrId('change_committee_votes')
      needsCreate = false
    } catch (_) {}

    if (needsCreate) {
      var collection = new Collection({
        name: 'change_committee_votes',
        type: 'base',
        listRule: "@request.auth.id != ''",
        viewRule: "@request.auth.id != ''",
        createRule:
          "@request.auth.id != '' && @request.body.change != '' && @request.body.voter = @request.auth.id && @request.body.vote ?~ '^(Aprovado|Recusado)$'",
        updateRule: "@request.auth.id != '' && voter = @request.auth.id",
        deleteRule: "@request.auth.id != '' && voter = @request.auth.id",
        fields: [
          {
            name: 'change',
            type: 'relation',
            required: true,
            collectionId: changesCol.id,
            minSelect: 1,
            maxSelect: 1,
            cascadeDelete: true,
          },
          {
            name: 'voter',
            type: 'relation',
            required: true,
            collectionId: usersCol.id,
            minSelect: 1,
            maxSelect: 1,
            cascadeDelete: true,
          },
          {
            name: 'vote',
            type: 'select',
            values: ['Aprovado', 'Recusado'],
            required: true,
          },
          { name: 'comment', type: 'text' },
          { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
          { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
        ],
        indexes: [
          'CREATE INDEX idx_cc_votes_change ON change_committee_votes (change)',
          'CREATE INDEX idx_cc_votes_voter ON change_committee_votes (voter)',
          'CREATE UNIQUE INDEX idx_cc_votes_pair_uniq ON change_committee_votes (change, voter)',
        ],
      })
      app.save(collection)
    }
  },
  (app) => {
    try {
      var col = app.findCollectionByNameOrId('change_committee_votes')
      if (col) app.delete(col)
    } catch (_) {}
    try {
      var cc = app.findCollectionByNameOrId('change_committee')
      for (var i = cc.fields.length - 1; i >= 0; i--) {
        if (cc.fields[i].name === 'is_internal') {
          cc.fields.removeByName('is_internal')
          app.save(cc)
        }
      }
    } catch (_) {}
  },
)
