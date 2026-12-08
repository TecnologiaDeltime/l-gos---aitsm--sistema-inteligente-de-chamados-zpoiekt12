/// <reference path="../pb_data/types.d.ts" />

// ============================================================================
// 0671 — Fechamento de Período: coleções + permissões no catálogo.
//
// Cria 'period_closings' (fechamentos) e 'period_closing_approvals' (aceites
// por operador) e concede os itens 'period_closing_manage',
// 'period_closing_approve' e 'period_closing_report' (módulo 'reports',
// catálogo em src/lib/permissions-registry.ts) aos perfis Administrador,
// Qualidade e Gestão & Supervisão. Idempotente.
// ============================================================================

migrate(
  (app) => {
    var closings = null
    try {
      closings = app.findCollectionByNameOrId('period_closings')
    } catch (_) {
      closings = null
    }
    if (!closings) {
      closings = new Collection({
        name: 'period_closings',
        type: 'base',
        // Leitura: qualquer usuário autenticado (o Portal do Colaborador lê o
        // próprio aceite). Escrita: somente hooks/rotas server-side.
        listRule: '',
        viewRule: '',
        createRule: null,
        updateRule: null,
        deleteRule: null,
        fields: [
          { name: 'cutoff_date', type: 'date', required: true },
          { name: 'status', type: 'text', required: true },
          { name: 'period_ym', type: 'text' },
          { name: 'required_operators', type: 'json' },
          { name: 'started_by', type: 'text' },
          { name: 'started_by_name', type: 'text' },
          { name: 'started_at', type: 'date' },
          { name: 'accepted_by', type: 'text' },
          { name: 'accepted_by_name', type: 'text' },
          { name: 'accepted_at', type: 'date' },
          { name: 'reopened_by', type: 'text' },
          { name: 'reopened_by_name', type: 'text' },
          { name: 'reopened_at', type: 'date' },
          { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
          { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
        ],
      })
      app.save(closings)
    }

    var approvals = null
    try {
      approvals = app.findCollectionByNameOrId('period_closing_approvals')
    } catch (_) {
      approvals = null
    }
    if (!approvals) {
      approvals = new Collection({
        name: 'period_closing_approvals',
        type: 'base',
        listRule: '',
        viewRule: '',
        createRule: null,
        updateRule: null,
        deleteRule: null,
        fields: [
          { name: 'closing', type: 'text', required: true },
          { name: 'operator', type: 'text', required: true },
          { name: 'operator_name', type: 'text' },
          { name: 'operator_email', type: 'text' },
          { name: 'approved', type: 'bool' },
          { name: 'approved_by', type: 'text' },
          { name: 'approved_by_name', type: 'text' },
          { name: 'approved_at', type: 'date' },
          { name: 'notes', type: 'text' },
          { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
          { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
        ],
      })
      app.save(approvals)
    }

    // Concessões: Admin + Qualidade + Gestão & Supervisão recebem os 3 itens
    // (disparo do fechamento é manual por Admin + Qualidade; o relatório serve
    // também à Gestão & Supervisão).
    var permCol = app.findCollectionByNameOrId('profile_permissions')
    // Admin: gerencia, aprova e consulta. Qualidade: gerencia, aprova e
    // consulta. Gestão & Supervisão: apenas consulta o relatório.
    var targets = [
      {
        profile: 'Administrador',
        items: ['period_closing_manage', 'period_closing_approve', 'period_closing_report'],
      },
      {
        profile: 'Qualidade',
        items: ['period_closing_manage', 'period_closing_approve', 'period_closing_report'],
      },
      { profile: 'Gestão & Supervisão', items: ['period_closing_report'] },
    ]
    for (var t = 0; t < targets.length; t++) {
      var profiles = app.findRecordsByFilter(
        'profiles',
        'name = "' + targets[t].profile + '"',
        '',
        0,
        0,
      )
      for (var p = 0; p < profiles.length; p++) {
        var itemKeys = targets[t].items
        for (var k = 0; k < itemKeys.length; k++) {
          var exists = null
          try {
            exists = app.findFirstRecordByFilter(
              'profile_permissions',
              'profile = "' +
                profiles[p].id +
                '" && module_key = "reports" && item_key = "' +
                itemKeys[k] +
                '"',
            )
          } catch (_) {
            exists = null
          }
          if (exists) {
            if (!exists.getBool('granted')) {
              exists.set('granted', true)
              exists.set('level', 'edit')
              app.save(exists)
            }
          } else {
            var rec = new Record(permCol)
            rec.set('profile', profiles[p].id)
            rec.set('module_key', 'reports')
            rec.set('item_key', itemKeys[k])
            rec.set('granted', true)
            rec.set('level', 'edit')
            app.save(rec)
          }
        }
      }
    }
  },
  (app) => {
    try {
      var recs = app.findRecordsByFilter(
        'profile_permissions',
        'module_key = "reports" && (item_key = "period_closing_manage" || item_key = "period_closing_approve" || item_key = "period_closing_report")',
        '',
        0,
        0,
      )
      for (var i = 0; i < recs.length; i++) app.delete(recs[i])
    } catch (_) {}
  },
)
