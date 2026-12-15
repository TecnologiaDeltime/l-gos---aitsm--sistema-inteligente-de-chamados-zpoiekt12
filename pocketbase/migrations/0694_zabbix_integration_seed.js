/**
 * 0694 — Zabbix: convergência da integração (idempotente, padrão 0576/0578).
 *
 * A 0693 foi aplicada, porém o registro global (key = "global") não recebeu o
 * seed do token nem de zabbix_dedup_hours. Esta migração converge qualquer
 * instância: garante o select 'Zabbix' em tickets.source, os campos zabbix_* em
 * system_settings, a coleção zabbix_ingest_log, o seed do token
 * ($security.randomString(32)) e da janela de dedupe (24h) e a permissão
 * settings_zabbix_integration para todos os perfis.
 */
migrate(
  (app) => {
    // 1. Garantir 'Zabbix' no select source de tickets (idempotente)
    try {
      const tickets = app.findCollectionByNameOrId('tickets')
      const sourceField = tickets.fields.getByName('source')
      if (sourceField) {
        const currentValues = sourceField.values || []
        if (currentValues.indexOf('Zabbix') === -1) {
          currentValues.push('Zabbix')
          sourceField.values = currentValues
          app.save(tickets)
        }
      }
    } catch (e) {
      console.log('0694: Erro ao garantir source Zabbix em tickets:', e)
    }

    // 2. Garantir campos zabbix_* em system_settings (idempotente)
    try {
      const sysCol = app.findCollectionByNameOrId('system_settings')
      if (sysCol) {
        let colChanged = false
        if (!sysCol.fields.getByName('zabbix_enabled')) {
          sysCol.fields.add(new BoolField({ name: 'zabbix_enabled' }))
          colChanged = true
        }
        if (!sysCol.fields.getByName('zabbix_webhook_token')) {
          sysCol.fields.add(new TextField({ name: 'zabbix_webhook_token' }))
          colChanged = true
        }
        if (!sysCol.fields.getByName('zabbix_default_priority')) {
          sysCol.fields.add(
            new SelectField({
              name: 'zabbix_default_priority',
              values: ['Crítica', 'Alta', 'Média', 'Baixa'],
              maxSelect: 1,
            }),
          )
          colChanged = true
        }
        if (!sysCol.fields.getByName('zabbix_default_queue')) {
          const queuesColId = app.findCollectionByNameOrId('queues').id
          sysCol.fields.add(
            new RelationField({
              name: 'zabbix_default_queue',
              collectionId: queuesColId,
              maxSelect: 1,
            }),
          )
          colChanged = true
        }
        if (!sysCol.fields.getByName('zabbix_default_category')) {
          const catColId = app.findCollectionByNameOrId('tkt_categories').id
          sysCol.fields.add(
            new RelationField({
              name: 'zabbix_default_category',
              collectionId: catColId,
              maxSelect: 1,
            }),
          )
          colChanged = true
        }
        if (!sysCol.fields.getByName('zabbix_default_company')) {
          const compColId = app.findCollectionByNameOrId('companies').id
          sysCol.fields.add(
            new RelationField({
              name: 'zabbix_default_company',
              collectionId: compColId,
              maxSelect: 1,
            }),
          )
          colChanged = true
        }
        if (!sysCol.fields.getByName('zabbix_dedup_hours')) {
          sysCol.fields.add(new NumberField({ name: 'zabbix_dedup_hours', min: 1, max: 720 }))
          colChanged = true
        }
        if (colChanged) {
          app.save(sysCol)
        }
      }
    } catch (e) {
      console.log('0694: Erro ao garantir campos zabbix_* em system_settings:', e)
    }

    // 3. Garantir coleção de log de ingestão (idempotente)
    try {
      let logCol = null
      try {
        logCol = app.findCollectionByNameOrId('zabbix_ingest_log')
      } catch (_) {}

      if (!logCol) {
        logCol = new Collection({
          name: 'zabbix_ingest_log',
          type: 'base',
          fields: [
            new TextField({ name: 'event_id' }),
            new TextField({ name: 'host' }),
            new TextField({ name: 'host_ip' }),
            new TextField({ name: 'trigger_name' }),
            new NumberField({ name: 'severity' }),
            new TextField({ name: 'event_value' }),
            new TextField({ name: 'result' }),
            new TextField({ name: 'detail' }),
            new TextField({ name: 'ticket_id' }),
            new TextField({ name: 'ticket_number' }),
            new TextField({ name: 'source_ip' }),
            new AutodateField({ name: 'created', onCreate: true }),
          ],
          indexes: [
            'CREATE INDEX idx_zabbix_log_created ON zabbix_ingest_log (created)',
            'CREATE INDEX idx_zabbix_log_event ON zabbix_ingest_log (event_id)',
          ],
        })
        app.save(logCol)
      }
    } catch (e) {
      console.log('0694: Erro ao garantir coleção zabbix_ingest_log:', e)
    }

    // 4. Seed do registro global: token (32 caracteres) + janela de dedupe 24h
    try {
      let globalRec = null
      try {
        globalRec = app.findFirstRecordByFilter('system_settings', 'key = "global"', '', 0, 0)
      } catch (_) {}

      if (!globalRec) {
        const sysCol = app.findCollectionByNameOrId('system_settings')
        globalRec = new Record(sysCol)
        globalRec.set('key', 'global')
      }

      let shouldSave = false
      if (!(globalRec.getString('zabbix_webhook_token') || '').trim()) {
        globalRec.set('zabbix_webhook_token', $security.randomString(32))
        shouldSave = true
      }
      if (globalRec.getInt('zabbix_dedup_hours') === 0) {
        globalRec.set('zabbix_dedup_hours', 24)
        shouldSave = true
      }
      if (shouldSave) {
        app.save(globalRec)
      }
    } catch (e) {
      console.log('0694: Erro ao semear token/dedup Zabbix no registro global:', e)
    }

    // 5. Permissão settings_zabbix_integration em profile_permissions (idempotente)
    try {
      if (app.hasTable('profile_permissions') && app.hasTable('profiles')) {
        const profiles = app.findRecordsByFilter('profiles', 'id != ""', '', 0, 0)
        const permCol = app.findCollectionByNameOrId('profile_permissions')

        const moduleKey = 'settings'
        const itemKey = 'settings_zabbix_integration'

        for (let i = 0; i < profiles.length; i++) {
          const prof = profiles[i]
          const profileId = prof.id
          const profName = (prof.getString('name') || '').toLowerCase()

          let assignedLevel = 'view'
          let granted = false

          if (profName.includes('admin') || profName.includes('gestor')) {
            assignedLevel = 'configure'
            granted = true
          } else if (profName.includes('qualidade') || profName.includes('coordenador')) {
            assignedLevel = 'edit'
            granted = true
          } else if (profName.includes('helpdesk') || profName.includes('suporte')) {
            assignedLevel = 'view'
            granted = true
          }

          const existing = app.findRecordsByFilter(
            'profile_permissions',
            'profile = "' +
              profileId +
              '" && module_key = "' +
              moduleKey +
              '" && item_key = "' +
              itemKey +
              '"',
            '',
            1,
            0,
          )

          if (existing.length === 0) {
            const rec = new Record(permCol)
            rec.set('profile', profileId)
            rec.set('module_key', moduleKey)
            rec.set('item_key', itemKey)
            rec.set('granted', granted)
            rec.set('level', assignedLevel)
            app.save(rec)
          } else if (!existing[0].getBool('granted') && granted) {
            existing[0].set('granted', true)
            existing[0].set('level', assignedLevel)
            app.save(existing[0])
          }
        }
      }
    } catch (e) {
      console.log('0694: Erro ao semear permissão settings_zabbix_integration:', e)
    }
  },
  (app) => {
    // Down: apenas remove as permissões semeadas; campos/coleção permanecem
    // para não perder histórico de ingestão.
    try {
      if (app.hasTable('profile_permissions')) {
        app
          .db()
          .newQuery(
            'DELETE FROM profile_permissions WHERE module_key = "settings" AND item_key = "settings_zabbix_integration"',
          )
          .execute()
      }
    } catch (_) {}
  },
)
