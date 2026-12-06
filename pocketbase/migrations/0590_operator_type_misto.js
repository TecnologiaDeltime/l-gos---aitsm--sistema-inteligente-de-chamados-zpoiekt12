// Migração 0590: Tipo de Atendimento Misto para operadores.
// O campo users.type (select) já existe com 'Interno' e 'Externo'; esta
// migração apenas ADICIONA a opção 'Misto' para operadores que atendem
// tanto internamente quanto em campo. Idempotente: só adiciona se faltar.

migrate(
  (db) => {
    var col = db.findCollectionByNameOrId('_pb_users_auth_')
    var fields = col.fields
    for (var i = 0; i < fields.length; i++) {
      var f = fields[i]
      if (f.name !== 'type') continue
      var values = f.values || []
      var has = false
      for (var v = 0; v < values.length; v++) {
        if (values[v] === 'Misto') has = true
      }
      if (!has) {
        values.push('Misto')
        f.values = values
        col.fields.add(f)
        db.save(col)
      }
      break
    }
  },
  (db) => {},
)
