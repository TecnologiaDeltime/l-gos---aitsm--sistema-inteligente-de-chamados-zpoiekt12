// 0735_chat_autodate_fields_fix.js — Correção REAL do erro 400 na listagem do
// chat. A 0734 (aplicada) usava `new Field({...})` + `coll.fields.add(f)`, que
// falha em silêncio no JSVM: as coleções chat_conversations/chat_messages/
// operator_work_cycle_pauses continuaram SEM created/updated — por isso
// sort=-created responde 400 e findRecordsByFilter(..., 'created', ...) dentro
// do hook derruba a resposta da IA depois de gravada. Aqui usa o padrão
// comprovado das migrações 0731/0732: classes tipadas (AutodateField) +
// removeByName no down. Idempotente: só grava quando o campo está ausente.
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
      const has = (n) => {
        try {
          return !!coll.fields.getByName(n)
        } catch (_) {
          return false
        }
      }
      let changed = false
      if (!has('created')) {
        coll.fields.add(new AutodateField({ name: 'created', onCreate: true, onUpdate: false }))
        changed = true
      }
      if (!has('updated')) {
        coll.fields.add(new AutodateField({ name: 'updated', onCreate: true, onUpdate: true }))
        changed = true
      }
      if (changed) {
        app.save(coll)
        console.log('0735: campos created/updated adicionados em ' + name)
      }
    }
    ensureAutodate('chat_conversations')
    ensureAutodate('chat_messages')
    ensureAutodate('operator_work_cycle_pauses')
  },
  (app) => {
    // Down: só remove se foi esta migração que adicionou (não toca se já existia).
    const removeIf = (name, field) => {
      let coll
      try {
        coll = app.findCollectionByNameOrId(name)
      } catch (_) {
        return
      }
      try {
        coll.fields.removeByName(field)
        app.save(coll)
      } catch (_) {}
    }
    removeIf('chat_conversations', 'updated')
    removeIf('chat_conversations', 'created')
    removeIf('chat_messages', 'updated')
    removeIf('chat_messages', 'created')
    removeIf('operator_work_cycle_pauses', 'updated')
    removeIf('operator_work_cycle_pauses', 'created')
  },
)
