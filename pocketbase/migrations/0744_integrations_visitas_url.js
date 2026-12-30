/// <reference path="../pb_data/types.d.ts" />

// ============================================================================
// 0744 — Integração "Gestão Visitas Técnicas N2": campo integrations_visitas_url
// em system_settings.
//
// Espelha 1:1 a integração Nexus (migração 0739): semear o valor no registro
// global (key = "global"). O valor semeado é o endereço informado
// EXPLICITAMENTE pelo usuário — não alterar:
//   https://gestao-visitas-tecnicas-n2-f9660.goskip.app
// Não sobrescreve valor já preenchido (reconfigurável na tela /integracoes).
//
// ATENÇÃO JSVM: para localizar o registro em system_settings usar
// app.findFirstRecordByFilter(coleção, filtro) com SÓ 2 argumentos —
// a assinatura com argumentos extras falha em silêncio (padrão da 0695/0739).
// JSVM: parâmetro `app` (NÃO usar $app aqui).
// ============================================================================

var VISITAS_URL_PADRAO = 'https://gestao-visitas-tecnicas-n2-f9660.goskip.app'

migrate(
  (app) => {
    // ---- 1. Campo integrations_visitas_url (text) na coleção system_settings ----
    var col = null
    try {
      col = app.findCollectionByNameOrId('system_settings')
    } catch (_) {
      col = null
    }
    if (col && !col.fields.getByName('integrations_visitas_url')) {
      col.fields.add(new TextField({ name: 'integrations_visitas_url' }))
      app.save(col)
    }

    // ---- 2. Seed do valor no registro global (idempotente) ----
    var globalRec = null
    try {
      globalRec = app.findFirstRecordByFilter('system_settings', 'key = "global"')
    } catch (e) {
      console.log('0744: registro global de system_settings não encontrado:', e)
      globalRec = null
    }

    if (!globalRec) {
      // Sem registro global: cria um só com o valor padrão da integração.
      var settingsCol = app.findCollectionByNameOrId('system_settings')
      globalRec = new Record(settingsCol)
      globalRec.set('key', 'global')
      globalRec.set('integrations_visitas_url', VISITAS_URL_PADRAO)
      app.save(globalRec)
      console.log('0744: registro global criado com integrations_visitas_url padrão')
      return
    }

    if (!(globalRec.getString('integrations_visitas_url') || '').trim()) {
      globalRec.set('integrations_visitas_url', VISITAS_URL_PADRAO)
      app.save(globalRec)
      console.log('0744: integrations_visitas_url semeado no registro global')
    } else {
      console.log('0744: integrations_visitas_url já presente — nada a fazer')
    }
  },
  (app) => {
    // Down: remove o seed (não toca no campo, que pode ter sido reconfigurado).
    try {
      var rec = app.findFirstRecordByFilter('system_settings', 'key = "global"')
      if (rec && (rec.getString('integrations_visitas_url') || '') === VISITAS_URL_PADRAO) {
        rec.set('integrations_visitas_url', '')
        app.save(rec)
      }
    } catch (_) {}
  },
)
