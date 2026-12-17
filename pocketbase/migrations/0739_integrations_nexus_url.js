/// <reference path="../pb_data/types.d.ts" />

// ============================================================================
// 0739 — Integração Nexus: campo integrations_nexus_url em system_settings.
//
// Semear o valor padrão (fallback) https://nexus.deltime.com.br no registro
// global (key = "global") — padrão das migrações 0683 (campo em
// system_settings) e 0695 (seed idempotente no registro global, sem
// sobrescrever valores já preenchidos).
//
// ATENÇÃO JSVM: para localizar o registro em system_settings usar
// app.findFirstRecordByFilter(coleção, filtro) com SÓ 2 argumentos —
// a assinatura com argumentos extras falha em silêncio (corrigido na 0695).
// JSVM: parâmetro `app` (NÃO usar $app aqui).
// ============================================================================

migrate(
  (app) => {
    // ---- 1. Campo integrations_nexus_url (text) na coleção system_settings ----
    var col = null
    try {
      col = app.findCollectionByNameOrId('system_settings')
    } catch (_) {
      col = null
    }
    if (col && !col.fields.getByName('integrations_nexus_url')) {
      col.fields.add(new TextField({ name: 'integrations_nexus_url' }))
      app.save(col)
    }

    // ---- 2. Seed do valor padrão no registro global (idempotente) ----
    var globalRec = null
    try {
      globalRec = app.findFirstRecordByFilter('system_settings', 'key = "global"')
    } catch (e) {
      console.log('0739: registro global de system_settings não encontrado:', e)
      globalRec = null
    }

    if (!globalRec) {
      // Sem registro global: cria um só com o valor padrão da integração.
      var settingsCol = app.findCollectionByNameOrId('system_settings')
      globalRec = new Record(settingsCol)
      globalRec.set('key', 'global')
      globalRec.set('integrations_nexus_url', 'https://nexus.deltime.com.br')
      app.save(globalRec)
      console.log('0739: registro global criado com integrations_nexus_url padrão')
      return
    }

    if (!(globalRec.getString('integrations_nexus_url') || '').trim()) {
      globalRec.set('integrations_nexus_url', 'https://nexus.deltime.com.br')
      app.save(globalRec)
      console.log(
        '0739: integrations_nexus_url semeado no registro global (padrão https://nexus.deltime.com.br)',
      )
    } else {
      console.log('0739: integrations_nexus_url já presente — nada a fazer')
    }
  },
  (app) => {
    // Down: remove o seed (não toca no campo, que pode ter sido reconfigurado).
    try {
      var rec = app.findFirstRecordByFilter('system_settings', 'key = "global"')
      if (
        rec &&
        (rec.getString('integrations_nexus_url') || '') === 'https://nexus.deltime.com.br'
      ) {
        rec.set('integrations_nexus_url', '')
        app.save(rec)
      }
    } catch (_) {}
  },
)
