// 0732_chat_read_receipts.js — confirmação de leitura no chat central.
// Campos leves em chat_conversations: quando cada lado leu as mensagens.
// read_operator_at: última leitura do operador; read_visitor_at: do visitante.
// As rules (create/update null etc.) NÃO são tocadas. Down restaura o estado
// original removendo só os campos adicionados.
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('chat_conversations')
    col.fields.add(new DateField({ name: 'read_operator_at' }))
    col.fields.add(new DateField({ name: 'read_visitor_at' }))
    app.save(col)
  },
  (app) => {
    const col = app.findCollectionByNameOrId('chat_conversations')
    col.fields.removeByName('read_operator_at')
    col.fields.removeByName('read_visitor_at')
    app.save(col)
  },
)
