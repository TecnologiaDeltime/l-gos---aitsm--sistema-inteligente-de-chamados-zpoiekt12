// 0743 — Vínculo equipamento ↔ contrato: campo relation `contract` (opcional,
// maxSelect 1, sem cascade — excluir contrato NÃO apaga equipamentos).
// Idempotente; equipamentos existentes ficam com contract vazio (null).
migrate(
  (app) => {
    var items = app.findCollectionByNameOrId('equipments')
    var contractsId = app.findCollectionByNameOrId('contracts').id

    if (!items.fields.getByName('contract')) {
      items.fields.add(
        new RelationField({
          name: 'contract',
          collectionId: contractsId,
          required: false,
          maxSelect: 1,
          cascadeDelete: false,
        }),
      )
    }

    items.addIndex('idx_equipments_contract', false, 'contract', '')
    app.save(items)
  },
  (app) => {
    try {
      var items = app.findCollectionByNameOrId('equipments')
      var field = items.fields.getByName('contract')
      if (field) {
        items.fields.remove(field)
      }
      items.removeIndex('idx_equipments_contract')
      app.save(items)
    } catch (_) {}
  },
)
