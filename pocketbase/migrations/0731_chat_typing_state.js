// 0731_chat_typing_state.js — indicador de digitação no chat central.
// Campos leves em chat_conversations (estado efêmero, quem digita + quando).
// As rules (create/update null etc.) NÃO são tocadas. Down restaura o estado
// original removendo só os campos adicionados.
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('chat_conversations')
    col.fields.add(new TextField({ name: 'typing_side', max: 16 }))
    col.fields.add(new TextField({ name: 'typing_user_id', max: 64 }))
    col.fields.add(new TextField({ name: 'typing_name', max: 120 }))
    col.fields.add(new DateField({ name: 'typing_at' }))
    app.save(col)
  },
  (app) => {
    const col = app.findCollectionByNameOrId('chat_conversations')
    col.fields.removeByName('typing_side')
    col.fields.removeByName('typing_user_id')
    col.fields.removeByName('typing_name')
    col.fields.removeByName('typing_at')
    app.save(col)
  },
)
