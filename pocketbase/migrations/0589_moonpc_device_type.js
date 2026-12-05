// Migração 0589: integração MoonPC — permite cadastrar COMPUTADORES no
// inventário. O agente MoonPC roda em PCs Windows; até aqui o campo
// device_type só aceitava 'celular' e 'camera'. O novo valor 'computador'
// permite registrar a máquina que o agente reporta (casamento por MAC/nome
// em A0_moonpc_ingest.js). Idempotente: só adiciona a opção se faltar.

migrate(
  (db) => {
    var col = db.findCollectionByNameOrId('inventory_devices')
    var fields = col.fields
    for (var i = 0; i < fields.length; i++) {
      var f = fields[i]
      if (f.name !== 'device_type') continue
      var values = f.values || []
      var has = false
      for (var v = 0; v < values.length; v++) {
        if (values[v] === 'computador') has = true
      }
      if (!has) {
        values.push('computador')
        f.values = values
        col.fields.add(f)
        db.save(col)
      }
      break
    }
  },
  (db) => {},
)
