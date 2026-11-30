// Migração 0564 (corretiva): campo bool 'is_internal' em 'change_committee',
// marca o comitê como COMITÊ INTERNO (vota nas mudanças da empresa cadastrada).
// Usa o construtor tipado BoolField (fields.add com objeto simples não é aceito
// na JSVM). Idempotente: em base vazia (replay) é no-op.
migrate(
  (app) => {
    try {
      var cc = app.findCollectionByNameOrId('change_committee')
      var found = false
      for (var i = 0; i < cc.fields.length; i++) {
        if (cc.fields[i].name === 'is_internal') found = true
      }
      if (!found) {
        cc.fields.add(new BoolField({ name: 'is_internal' }))
        app.save(cc)
      }
    } catch (_) {
      // coleção change_committee não existe (base vazia) — nada a fazer
    }
  },
  (app) => {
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
