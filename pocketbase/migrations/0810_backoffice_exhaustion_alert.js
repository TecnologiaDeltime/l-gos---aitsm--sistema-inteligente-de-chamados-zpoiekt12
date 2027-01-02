/// <reference path="../pb_data/types.d.ts" />

// ============================================================================
// 0810 — Alerta "Backoffice excedeu as horas do Nível 1"
// ----------------------------------------------------------------------------
// 1) Semeia em email_alert_settings a chave backoffice_exhaustion_level1,
//    NASCENDO DESLIGADA (convenção do projeto; gestão liga na Central de
//    Alertas). Categoria "contracts" — mesmo padrão da migração 0690.
// 2) Regra permanente do projeto (funcionalidade nova = item novo no catálogo
//    de permissões): semeia settings_backoffice_exhaustion_alert no módulo
//    "settings", concedida aos perfis administrativos (padrão da 0692).
// Idempotente: reexecutar não duplica nem religa em quem não deve ter.
// ============================================================================

migrate(
  (app) => {
    // ---- 1) Alerta na Central de Alertas ----
    const alertKey = 'backoffice_exhaustion_level1'
    let existing = null
    try {
      existing = app.findFirstRecordByFilter(
        'email_alert_settings',
        'alert_key = "' + alertKey + '"',
      )
    } catch (_) {
      existing = null
    }
    if (!existing) {
      const subject =
        'Lógos AITSM — Backoffice excedeu as horas do Nível 1 — {{empresa}} / Contrato {{contrato}}'
      const col = app.findCollectionByNameOrId('email_alert_settings')
      const rec = new Record(col)
      rec.set('alert_key', alertKey)
      rec.set('name', 'Backoffice excedeu as horas do Nível 1')
      rec.set(
        'description',
        'Disparado quando o consumo acumulado da fila Backoffice de um contrato ultrapassa a franquia de horas do Nível 1 (o Backoffice é subárea do Nível 1), ou quando as horas alocadas ao Backoffice excedem as do Nível 1. Verificação a cada 10 minutos.',
      )
      rec.set('enabled', false)
      rec.set('template_layout', 'modern')
      rec.set('primary_color', '#D97706')
      rec.set('header_title', 'Lógos AITSM')
      rec.set('header_subtitle', 'Central de Alertas • Horas de Contrato')
      rec.set('footer_text', 'Lógos AITSM • Central de Serviços Inteligente')
      rec.set('category', 'contracts')
      rec.set(
        'recipient_types',
        'Administradores e gestores (mesmos destinatários do alerta preventivo de horas)',
      )
      rec.set(
        'variables_hint',
        JSON.stringify([
          { key: 'contrato', desc: 'Número do contrato' },
          { key: 'empresa', desc: 'Nome da empresa' },
          { key: 'backoffice_consumido', desc: 'Horas consumidas pela fila Backoffice (hh:mm:ss)' },
          { key: 'nivel1_limite', desc: 'Franquia de horas do Nível 1 (hh:mm:ss)' },
          { key: 'excesso', desc: 'Horas excedidas pelo Backoffice (hh:mm:ss)' },
          { key: 'data', desc: 'Data e hora do aviso' },
        ]),
      )
      rec.set('subject_template', subject)
      rec.set('default_subject_template', subject)
      rec.set(
        'default_body_template',
        '<p>Olá,</p><p><strong>O consumo de horas da fila Backoffice excedeu as horas do Nível 1.</strong></p>' +
          '<div style="margin: 18px 0; padding: 14px 18px; background-color: #f8fafc; border-left: 3px solid #D97706; border-radius: 6px;">' +
          '<p style="margin: 0 0 6px 0;"><strong>Contrato:</strong> {{contrato}} — {{empresa}}</p>' +
          '<p style="margin: 0 0 6px 0;"><strong>Consumido pelo Backoffice:</strong> {{backoffice_consumido}}</p>' +
          '<p style="margin: 0 0 6px 0;"><strong>Franquia do Nível 1:</strong> {{nivel1_limite}}</p>' +
          '<p style="margin: 0 0 6px 0;"><strong>Excesso:</strong> {{excesso}}</p>' +
          '<p style="margin: 0;"><strong>Data:</strong> {{data}}</p>' +
          '</div>' +
          '<p>O Backoffice é subárea do Nível 1: o consumo da fila debita da franquia de horas do Nível 1. Acesse o sistema para revisar o consumo do contrato.</p>',
      )
      rec.set('body_template', '')
      rec.set('show_button', false)
      rec.set('button_label', '')
      rec.set('button_url_template', '')
      rec.set('is_customized', false)
      app.save(rec)
    }

    // ---- 2) Permissão no catálogo (padrão da 0692) ----
    if (!app.hasTable('profile_permissions') || !app.hasTable('profiles')) return

    const permCol = app.findCollectionByNameOrId('profile_permissions')
    const itemKey = 'settings_backoffice_exhaustion_alert'
    const profiles = app.findRecordsByFilter('profiles', 'id != ""', '', 0, 0)

    for (let p = 0; p < profiles.length; p++) {
      const prof = profiles[p]
      const profileId = prof.id
      const profName = (prof.getString('name') || '').toLowerCase()

      const allowed =
        profName.indexOf('admin') !== -1 ||
        profName.indexOf('gestor') !== -1 ||
        profName.indexOf('qualidade') !== -1

      const existingPerm = app.findRecordsByFilter(
        'profile_permissions',
        'profile = "' + profileId + '" && module_key = "settings" && item_key = "' + itemKey + '"',
        '',
        1,
        0,
      )
      if (existingPerm.length > 0) {
        const ex = existingPerm[0]
        if (ex.getBool('granted') !== allowed) {
          ex.set('granted', allowed)
          ex.set('level', allowed ? 'edit' : 'view')
          app.save(ex)
        }
        continue
      }

      const recPerm = new Record(permCol)
      recPerm.set('profile', profileId)
      recPerm.set('module_key', 'settings')
      recPerm.set('item_key', itemKey)
      recPerm.set('granted', allowed)
      recPerm.set('level', allowed ? 'edit' : 'view')
      app.save(recPerm)
    }
  },
  (app) => {
    // Down: reversão limpa.
    try {
      const seeded = app.findFirstRecordByFilter(
        'email_alert_settings',
        'alert_key = "backoffice_exhaustion_level1"',
      )
      if (seeded) app.delete(seeded)
    } catch (_) {}
    if (app.hasTable('profile_permissions')) {
      app
        .db()
        .newQuery(
          'DELETE FROM profile_permissions WHERE module_key = "settings" AND item_key = "settings_backoffice_exhaustion_alert"',
        )
        .execute()
    }
  },
)
