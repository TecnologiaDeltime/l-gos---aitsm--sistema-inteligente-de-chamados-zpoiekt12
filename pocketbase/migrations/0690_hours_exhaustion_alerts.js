/// <reference path="../pb_data/types.d.ts" />

// ============================================================================
// 0690 — Alertas preventivos de estouro de horas (Central de Alertas)
// ----------------------------------------------------------------------------
// Semeia três chaves em email_alert_settings, todas NASCENDO DESLIGADAS
// (convenção do projeto: novos alertas nascem off; gestão liga na Central).
//   - hours_exhaustion_warning_80 : consumo cruzou o limiar de atenção
//   - hours_exhaustion_critical   : consumo cruzou o limiar crítico
//   - hours_exhaustion_forecast   : projeção indica saldo zerando antes do fim
// Idempotente: chave já existente não é recriada.
// ============================================================================

migrate(
  (app) => {
    const seeds = [
      {
        alert_key: 'hours_exhaustion_warning_80',
        name: 'Estouro de horas: atenção (limiar de consumo)',
        description:
          'Alerta preventivo quando o consumo de horas de um nível do contrato atinge o limiar de atenção (padrão 80%). Limiares configuráveis em Configurações > Distribuição Automática. Backoffice soma ao Nível 1.',
        subject: 'Atenção: consumo de horas em {{percentual}} — Contrato {{contrato}} — {{nivel}}',
        headline: 'Consumo de horas acima do limiar de atenção',
      },
      {
        alert_key: 'hours_exhaustion_critical',
        name: 'Estouro de horas: crítico (limiar de consumo)',
        description:
          'Alerta preventivo quando o consumo de horas de um nível do contrato atinge o limiar crítico (padrão 95%). Limiares configuráveis em Configurações > Distribuição Automática. Backoffice soma ao Nível 1.',
        subject: 'CRÍTICO: consumo de horas em {{percentual}} — Contrato {{contrato}} — {{nivel}}',
        headline: 'Consumo de horas acima do limiar crítico',
      },
      {
        alert_key: 'hours_exhaustion_forecast',
        name: 'Estouro de horas: projeção de estouro',
        description:
          'Alerta quando a média de consumo do período corrente indica que o saldo de horas de um nível zera antes do fim do contrato.',
        subject: 'Projeção de estouro de horas — Contrato {{contrato}} — {{nivel}}',
        headline: 'Projeção: saldo de horas zera antes do fim do contrato',
      },
    ]

    for (let i = 0; i < seeds.length; i++) {
      const s = seeds[i]
      let existing = null
      try {
        existing = app.findFirstRecordByFilter(
          'email_alert_settings',
          'alert_key = "' + s.alert_key + '"',
        )
      } catch (_) {
        existing = null
      }
      if (existing) continue

      const col = app.findCollectionByNameOrId('email_alert_settings')
      const rec = new Record(col)
      rec.set('alert_key', s.alert_key)
      rec.set('name', s.name)
      rec.set('description', s.description)
      rec.set('enabled', false)
      rec.set('template_layout', 'modern')
      rec.set('primary_color', '#D97706')
      rec.set('header_title', 'Lógos AITSM')
      rec.set('header_subtitle', 'Central de Alertas • Horas de Contrato')
      rec.set('footer_text', 'Lógos AITSM • Central de Serviços Inteligente')
      rec.set('category', 'contracts')
      rec.set(
        'recipient_types',
        'Administradores, gestores e perfis Qualidade e Gestão & Supervisão',
      )
      rec.set(
        'variables_hint',
        JSON.stringify([
          { key: 'contrato', desc: 'Número do contrato' },
          { key: 'empresa', desc: 'Nome da empresa' },
          { key: 'nivel', desc: 'Nível de atendimento (Backoffice soma ao Nível 1)' },
          { key: 'percentual', desc: 'Percentual consumido' },
          { key: 'saldo', desc: 'Saldo restante em horas' },
          { key: 'data', desc: 'Data e hora do aviso' },
        ]),
      )
      rec.set('subject_template', s.subject)
      rec.set('default_subject_template', s.subject)
      rec.set(
        'default_body_template',
        '<p>Olá,</p><p><strong>' +
          s.headline +
          '</strong></p>' +
          '<div style="margin: 18px 0; padding: 14px 18px; background-color: #f8fafc; border-left: 3px solid #D97706; border-radius: 6px;">' +
          '<p style="margin: 0 0 6px 0;"><strong>Contrato:</strong> {{contrato}} — {{empresa}}</p>' +
          '<p style="margin: 0 0 6px 0;"><strong>Nível:</strong> {{nivel}}</p>' +
          '<p style="margin: 0 0 6px 0;"><strong>Consumo:</strong> {{percentual}}</p>' +
          '<p style="margin: 0 0 6px 0;"><strong>Saldo:</strong> {{saldo}}</p>' +
          '<p style="margin: 0;"><strong>Data:</strong> {{data}}</p>' +
          '</div>' +
          '<p>Acesse o sistema para revisar o consumo do contrato.</p>',
      )
      rec.set('body_template', '')
      rec.set('show_button', false)
      rec.set('button_label', '')
      rec.set('button_url_template', '')
      rec.set('is_customized', false)
      app.save(rec)
    }
  },
  (app) => {
    // Down: remove as chaves semeadas (reversão limpa).
    const keys = [
      'hours_exhaustion_warning_80',
      'hours_exhaustion_critical',
      'hours_exhaustion_forecast',
    ]
    for (let i = 0; i < keys.length; i++) {
      try {
        const seeded = app.findFirstRecordByFilter(
          'email_alert_settings',
          'alert_key = "' + keys[i] + '"',
        )
        if (seeded) app.delete(seeded)
      } catch (_) {}
    }
  },
)
