// 0734_chat_autodate_fields.js — Correção do erro 400 na listagem do chat.
// Causa: 0730 criou chat_conversations/chat_messages SEM os campos autodate
// created/updated. Sem 'created', qualquer listagem com sort=-created falha
// (400) — inclusive dentro do próprio hook (findRecordsByFilter com sort
// 'created' em chat_messages), derrubando a resposta da IA depois de gravada.
// Mesmo problema no operator_work_cycle_pauses (0503). Idempotente: só grava
// quando o campo está ausente.
// Padrão JSVM: parâmetro `app` (NÃO usar $app aqui).

migrate(
  (app) => {
    const ensureAutodate = (name) => {
      let coll
      try {
        coll = app.findCollectionByNameOrId(name)
      } catch (_) {
        return
      }
      const fields = coll.fields || []
      const has = (n) => fields.some((f) => f.name === n)
      if (!has('created')) {
        const f = new Field({
          name: 'created',
          type: 'autodate',
          onCreate: true,
          onUpdate: false,
        })
        coll.fields.add(f)
      }
      if (!has('updated')) {
        const f = new Field({
          name: 'updated',
          type: 'autodate',
          onCreate: true,
          onUpdate: true,
        })
        coll.fields.add(f)
      }
      if (!has('created') || !has('updated')) {
        app.save(coll)
        console.log('0734: campos created/updated adicionados em ' + name)
      }
    }
    ensureAutodate('chat_conversations')
    ensureAutodate('chat_messages')
    ensureAutodate('operator_work_cycle_pauses')
  },
  (app) => {},
)
