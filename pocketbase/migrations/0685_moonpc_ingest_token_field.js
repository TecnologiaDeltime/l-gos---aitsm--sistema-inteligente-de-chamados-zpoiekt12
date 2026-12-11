// Migração 0685: token compartilhado da ingestão MoonPC.
//
// Adiciona o campo text moonpc_ingest_token à coleção system_settings.
// O campo nasce VAZIO: o valor é segredo e é preenchido pelo dono do app
// em Configurações. Nenhum valor de token é gravado aqui.
migrate(
  (app) => {
    var col = app.findCollectionByNameOrId('system_settings')
    if (col && !col.fields.getByName('moonpc_ingest_token')) {
      col.fields.add(
        new TextField({
          name: 'moonpc_ingest_token',
        }),
      )
      app.save(col)
    }
  },
  (app) => {
    try {
      var col = app.findCollectionByNameOrId('system_settings')
      col.fields.removeByName('moonpc_ingest_token')
      app.save(col)
    } catch (_) {}
  },
)
