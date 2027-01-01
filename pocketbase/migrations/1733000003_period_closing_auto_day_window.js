// Migração 1733000003: janela de DIAS DO MÊS do disparo automático do
// Fechamento de Período (v0.0.805).
//
// 1. Campos period_closing_auto_day_start e period_closing_auto_day_end
//    (números inteiros) na coleção system_settings, com os valores padrão
//    1 e 3 semeados no registro global (key="global") — exatamente a janela
//    fixa dias 1–3 que o cron usava antes, preservando o comportamento atual.
// 2. A permissão que protege estes campos é a settings_period_closing_time
//    já semeada pela migração 1733000002 (item do módulo "settings"); nada
//    novo é criado no catálogo — apenas os campos e o seed do padrão.
migrate(
  (app) => {
    // ---- 1. Campos na coleção system_settings ----
    var col = app.findCollectionByNameOrId('system_settings')
    var changed = false
    if (col && !col.fields.getByName('period_closing_auto_day_start')) {
      col.fields.add(
        new NumberField({
          name: 'period_closing_auto_day_start',
          onlyInt: true,
          min: 1,
          max: 28,
        }),
      )
      changed = true
    }
    if (col && !col.fields.getByName('period_closing_auto_day_end')) {
      col.fields.add(
        new NumberField({
          name: 'period_closing_auto_day_end',
          onlyInt: true,
          min: 1,
          max: 28,
        }),
      )
      changed = true
    }
    if (changed) app.save(col)

    // ---- Seed do registro global com o padrão 1–3 ----
    // (findRecordsByFilter na forma segura já usada pelas migrações irmãs)
    if (col) {
      var settings = app.findRecordsByFilter('system_settings', 'key = "global"', '', 1, 0)
      if (settings.length > 0) {
        var rec = settings[0]
        var needsSeed = false
        var rawStart = rec.getInt('period_closing_auto_day_start')
        var rawEnd = rec.getInt('period_closing_auto_day_end')
        if (rawStart < 1 || rawStart > 28) {
          rec.set('period_closing_auto_day_start', 1)
          needsSeed = true
        }
        if (rawEnd < 1 || rawEnd > 28) {
          rec.set('period_closing_auto_day_end', 3)
          needsSeed = true
        }
        if (needsSeed) app.save(rec)
      }
    }
  },
  (app) => {
    try {
      var col = app.findCollectionByNameOrId('system_settings')
      var removed = false
      if (col.fields.getByName('period_closing_auto_day_start')) {
        col.fields.removeByName('period_closing_auto_day_start')
        removed = true
      }
      if (col.fields.getByName('period_closing_auto_day_end')) {
        col.fields.removeByName('period_closing_auto_day_end')
        removed = true
      }
      if (removed) app.save(col)
    } catch (_) {}
  },
)
