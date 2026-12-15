/// <reference path="../pb_data/types.d.ts" />

// ============================================================================
// 0697 — Catálogos de Mudança: SLA + atividade de referência.
// 1) change_templates (Catálogo de Mudança Padrão) ganha:
//    - sla_minutes (number, em MINUTOS — convenção do sistema, nunca converter)
//    - reference_code (text, ex.: "REF_01")
//    - reference_name (text, ex.: "Links de Internet")
// 2) nova coleção change_normal_templates (Catálogo de Mudança Normal),
//    espelho da padrão incluindo os campos novos.
// Idempotente: reexecutar não duplica campos nem coleção.
// ============================================================================
migrate(
  (app) => {
    function hasField(col, name) {
      try {
        return col.fields.getByName(name) != null
      } catch (e) {
        return false
      }
    }

    // 1) Campos novos no catálogo padrão
    var std = app.findCollectionByNameOrId('change_templates')
    if (!hasField(std, 'sla_minutes')) {
      std.fields.add(new NumberField({ name: 'sla_minutes', onlyInt: true, min: 0 }))
    }
    if (!hasField(std, 'reference_code')) {
      std.fields.add(new TextField({ name: 'reference_code' }))
    }
    if (!hasField(std, 'reference_name')) {
      std.fields.add(new TextField({ name: 'reference_name' }))
    }
    app.save(std)

    // 2) Catálogo de Mudança Normal (espelho da padrão)
    if (!app.hasTable('change_normal_templates')) {
      var changeTypesCol = app.findCollectionByNameOrId('change_types')
      var col = new Collection({
        name: 'change_normal_templates',
        type: 'base',
        fields: [
          { name: 'name', type: 'text', required: true },
          {
            name: 'change_type',
            type: 'relation',
            collectionId: changeTypesCol.id,
            maxSelect: 1,
          },
          { name: 'description', type: 'text' },
          { name: 'procedure', type: 'text' },
          { name: 'checklist', type: 'json' },
          {
            name: 'default_priority',
            type: 'select',
            maxSelect: 1,
            values: ['Crítica', 'Alta', 'Média', 'Baixa'],
          },
          {
            name: 'default_impact',
            type: 'select',
            maxSelect: 1,
            values: ['Alto', 'Médio', 'Baixo'],
          },
          {
            name: 'default_urgency',
            type: 'select',
            maxSelect: 1,
            values: ['Alta', 'Média', 'Baixa'],
          },
          {
            name: 'default_risk_level',
            type: 'select',
            maxSelect: 1,
            values: ['Baixo', 'Médio', 'Alto', 'Crítico'],
          },
          { name: 'rollback_procedure', type: 'text' },
          { name: 'validation_criteria', type: 'text' },
          { name: 'sla_minutes', type: 'number', onlyInt: true, min: 0 },
          { name: 'reference_code', type: 'text' },
          { name: 'reference_name', type: 'text' },
          { name: 'active', type: 'bool' },
          { name: 'created', type: 'autodate', onCreate: true },
          { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
        ],
        listRule: '@request.auth.id != ""',
        viewRule: '@request.auth.id != ""',
        createRule: '@request.auth.id != ""',
        updateRule: '@request.auth.id != ""',
        deleteRule: '@request.auth.id != ""',
        indexes: [
          'CREATE INDEX idx_change_normal_templates_type ON change_normal_templates (change_type)',
          'CREATE INDEX idx_change_normal_templates_active ON change_normal_templates (active)',
        ],
      })
      app.save(col)
    }
  },
  (app) => {
    if (app.hasTable('change_normal_templates')) {
      try {
        app.delete(app.findCollectionByNameOrId('change_normal_templates'))
      } catch (e) {}
    }
    if (app.hasTable('change_templates')) {
      try {
        var std = app.findCollectionByNameOrId('change_templates')
        var names = ['sla_minutes', 'reference_code', 'reference_name']
        for (var i = 0; i < names.length; i++) {
          try {
            var f = std.fields.getByName(names[i])
            if (f) std.fields.removeByName(names[i])
          } catch (e) {}
        }
        app.save(std)
      } catch (e) {}
    }
  },
)
