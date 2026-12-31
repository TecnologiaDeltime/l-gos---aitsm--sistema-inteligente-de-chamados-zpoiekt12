migrate(
  (app) => {
    const collection = app.findCollectionByNameOrId('system_settings')

    collection.listRule = '@request.auth.role = "admin"'
    collection.viewRule = '@request.auth.role = "admin"'
    collection.createRule = '@request.auth.role = "admin"'
    collection.updateRule = '@request.auth.role = "admin"'
    collection.deleteRule = '@request.auth.role = "admin"'

    app.save(collection)
  },
  (app) => {
    const collection = app.findCollectionByNameOrId('system_settings')

    collection.listRule = "@request.auth.id != ''"
    collection.viewRule = "@request.auth.id != ''"
    collection.createRule = "@request.auth.id != ''"
    collection.updateRule = "@request.auth.id != ''"
    collection.deleteRule = "@request.auth.id != ''"

    app.save(collection)
  },
)
