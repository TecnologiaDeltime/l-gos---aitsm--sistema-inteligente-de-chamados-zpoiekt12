/// <reference path="../pb_data/types.d.ts" />

// ============================================================================
// 0584 — Alerta "SLA prestes a vencer" (sla_due_alert_config) na Central de
// Alertas + item de permissão no catálogo.
// ----------------------------------------------------------------------------
// - Semeia a configuração do alerta em email_alert_settings nascendo LIGADO
//   (pedido explícito do usuário: "o alerta novo deve NASCER LIGADO").
// - Registra o item 'sla_due_alert_config' no módulo 'settings' do catálogo de
//   permissões (nível 'configure') para os perfis Administrador e Qualidade;
//   os demais perfis recebem registro explícito granted=false.
// - Idempotente em ambas as partes.
// ============================================================================

migrate(
  (app) => {
    // ---- Parte 1: seed do alerta na Central de Alertas (email_alert_settings)
    let existing = null
    try {
      existing = app.findFirstRecordByFilter('email_alert_settings', 'alert_key = "sla_due_alert"')
    } catch (_) {
      existing = null
    }
    if (!existing) {
      const col = app.findCollectionByNameOrId('email_alert_settings')
      const rec = new Record(col)

      rec.set('alert_key', 'sla_due_alert')
      rec.set('name', 'SLA prestes a vencer')
      rec.set(
        'description',
        'Disparado quando o prazo de SLA (resposta ou solução) de um chamado aberto está a menos de X minutos do vencimento — verificação periódica via cron. Destinatários: operador atribuído (assigned_to) + admin/gestor (e perfis com gestão), exceto o próprio responsável quando ele for o único destinatário. Idempotente: uma notificação por chamado + vencimento. Chamados com SLA pausado não são notificados.',
      )
      rec.set('enabled', true) // NASCE LIGADO (pedido do usuário)
      rec.set('template_layout', 'modern')
      rec.set('primary_color', '#D97706')
      rec.set('header_title', 'Lógos AITSM')
      rec.set('header_subtitle', 'Central de Alertas • SLA')
      rec.set('footer_text', 'Lógos AITSM • Central de Serviços Inteligente')
      rec.set('category', 'tickets')
      rec.set(
        'recipient_types',
        'operador atribuído (assigned_to) + admin/gestor e perfis com gestão de chamados — exceto o próprio responsável quando ele for o único',
      )
      rec.set(
        'variables_hint',
        JSON.stringify([
          { key: 'chamado', desc: 'Número do chamado' },
          { key: 'titulo', desc: 'Título do chamado' },
          { key: 'tipo_sla', desc: 'Resposta ou Solução' },
          { key: 'minutos_restantes', desc: 'Minutos restantes até o vencimento' },
          { key: 'prazo', desc: 'Data/hora do vencimento' },
          { key: 'empresa', desc: 'Empresa operadora' },
          { key: 'cliente', desc: 'Solicitante do chamado' },
          { key: 'prioridade', desc: 'Prioridade do chamado' },
          { key: 'link', desc: 'Link para o chamado' },
        ]),
      )
      rec.set(
        'subject_template',
        '⏰ SLA prestes a vencer: {{chamado}} ({{minutos_restantes}} min)',
      )
      rec.set(
        'default_subject_template',
        '⏰ SLA prestes a vencer: {{chamado}} ({{minutos_restantes}} min)',
      )
      rec.set(
        'default_body_template',
        '<p>Olá,</p>' +
          '<div style="margin: 18px 0; padding: 14px 18px; background-color: #fffbeb; border-left: 3px solid #D97706; border-radius: 6px;">' +
          '<p style="margin: 0 0 6px 0;"><strong>O SLA de {{tipo_sla}} do chamado {{chamado}} vence em {{minutos_restantes}} minutos</strong></p>' +
          '<p style="margin: 0 0 6px 0;"><strong>Título:</strong> {{titulo}}</p>' +
          '<p style="margin: 0 0 6px 0;"><strong>Solicitante:</strong> {{cliente}} — <strong>Empresa:</strong> {{empresa}}</p>' +
          '<p style="margin: 0 0 6px 0;"><strong>Prioridade:</strong> {{prioridade}}</p>' +
          '<p style="margin: 0;"><strong>Prazo:</strong> {{prazo}}</p>' +
          '</div>' +
          '<p>Atue antes do estouro para preservar a conformidade de SLA.</p>',
      )
      rec.set('body_template', '')
      rec.set('show_button', true)
      rec.set('button_label', 'Abrir chamado')
      rec.set('button_url_template', '{{link}}')
      rec.set('is_customized', false)

      app.save(rec)
    }

    // ---- Parte 2: item de permissão 'sla_due_alert_config' no módulo 'settings'
    if (!app.hasTable('profile_permissions') || !app.hasTable('profiles')) {
      return
    }

    var profiles = app.findRecordsByFilter('profiles', 'id != ""', '', 0, 0)
    var permCol = app.findCollectionByNameOrId('profile_permissions')

    for (var i = 0; i < profiles.length; i++) {
      var prof = profiles[i]
      var profId = prof.id
      var name = (prof.getString('name') || '').toLowerCase()
      var isAdminProfile = name.indexOf('admin') !== -1
      var isQualityProfile = name.indexOf('qualidade') !== -1
      var granted = isAdminProfile || isQualityProfile

      var dup = app.findRecordsByFilter(
        'profile_permissions',
        'profile = "' +
          profId +
          '" && module_key = "settings" && item_key = "sla_due_alert_config"',
        '',
        1,
        0,
      )

      if (dup.length === 0) {
        var prec = new Record(permCol)
        prec.set('profile', profId)
        prec.set('module_key', 'settings')
        prec.set('item_key', 'sla_due_alert_config')
        prec.set('granted', granted)
        prec.set('level', granted ? 'configure' : 'view')
        app.save(prec)
      }
    }
  },
  (app) => {
    // Down: remove o seed do alerta e os registros de permissão (reversão limpa).
    try {
      const seeded = app.findFirstRecordByFilter(
        'email_alert_settings',
        'alert_key = "sla_due_alert"',
      )
      if (seeded) app.delete(seeded)
    } catch (_) {}
    if (app.hasTable('profile_permissions')) {
      app
        .db()
        .newQuery(
          'DELETE FROM profile_permissions WHERE module_key = "settings" AND item_key = "sla_due_alert_config"',
        )
        .execute()
    }
  },
)
