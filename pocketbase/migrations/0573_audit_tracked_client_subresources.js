/// <reference path="../pb_data/types.d.ts" />
// 0573 — Log de Auditoria: inclui os sub-recursos do cadastro de cliente nas
// coleções monitoradas (audit_settings.global), pois o client-side
// createCompanyAuditLog deixou de gravar (createRule nula desde a 0570) e o hook
// A0_audit_log_system só cobre as coleções da lista semeada pela 0569.
migrate(
  (app) => {
    const EXTRA = ['company_departments', 'company_units', 'client_contacts']
    let settingsCol = null
    try {
      settingsCol = app.findCollectionByNameOrId('audit_settings')
    } catch (_) {
      settingsCol = null
    }
    let rec = null
    try {
      rec = app.findFirstRecordByFilter('audit_settings', "key = 'global'")
    } catch (_) {
      rec = null
    }
    if (!rec || !settingsCol) return

    let tracked = []
    try {
      const raw = rec.getString('tracked_collections')
      if (raw) tracked = JSON.parse(raw)
    } catch (_) {
      tracked = []
    }
    if (Object.prototype.toString.call(tracked) !== '[object Array]') tracked = []

    let changed = false
    for (let i = 0; i < EXTRA.length; i++) {
      const name = EXTRA[i]
      let exists = false
      try {
        app.findCollectionByNameOrId(name)
        exists = true
      } catch (_) {
        exists = false
      }
      if (!exists) continue
      let found = false
      for (let t = 0; t < tracked.length; t++) {
        if (tracked[t] && tracked[t].collection === name) {
          found = true
          if (tracked[t].enabled === false) {
            tracked[t].enabled = true
            changed = true
          }
          break
        }
      }
      if (!found) {
        tracked.push({ collection: name, enabled: true })
        changed = true
      }
    }
    if (!changed) return
    rec.set('tracked_collections', JSON.stringify(tracked))
    app.save(rec)
  },
  (app) => {
    // Down: remove os três do monitoramento (não toca em mais nada)
    const REMOVE = ['company_departments', 'company_units', 'client_contacts']
    let rec = null
    try {
      rec = app.findFirstRecordByFilter('audit_settings', "key = 'global'")
    } catch (_) {
      rec = null
    }
    if (!rec) return
    let tracked = []
    try {
      tracked = JSON.parse(rec.getString('tracked_collections') || '[]')
    } catch (_) {
      tracked = []
    }
    const filtered = []
    for (let i = 0; i < tracked.length; i++) {
      const t = tracked[i]
      if (!t || REMOVE.indexOf(t.collection) === -1) filtered.push(t)
    }
    if (filtered.length === tracked.length) return
    rec.set('tracked_collections', JSON.stringify(filtered))
    app.save(rec)
  },
)
