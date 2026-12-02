/// <reference path="../pb_data/types.d.ts" />

// ============================================================================
// A0_audit_log_system — LOG DE AUDITORIA GLOBAL DO LÓGOS AITSM
// ----------------------------------------------------------------------------
// Captura ALTERAÇÕES (create/update/delete) nas coleções principais do sistema
// e ações explícitas de origem (automação/agente/sistema) via registro manual.
//
// Padrão JSVM deste projeto: TODA a lógica é inline nos callbacks (hooks têm
// escopo próprio); nada é publicado em globalThis — cada callback declara as
// funções de que precisa dentro do próprio corpo.
//
// NUNCA grava: senhas, tokens, segredos, e-mails de credenciais. Campos
// sensíveis são substituídos pelo fato ("(valor oculto)") — o que se audita é
// a MUDANÇA, não o segredo.
//
// Anti-loop: gravações em audit_logs / audit_settings não geram log (e o
// logger liga/desliga a gravação em runtime — reentrância protegida).
// ============================================================================

// ---------------------------------------------------------------------------
// Configuração
// ---------------------------------------------------------------------------
var AUDIT_TRACKED = [
  'tickets',
  'clients',
  'companies',
  'contracts',
  'users',
  'profiles',
  'profile_permissions',
  'knowledge_articles',
  'equipments',
  'inventory_devices',
  'tkt_categories',
  'queues',
  'change_committees',
  'vault_credentials',
]

// Campos que nunca vão para o log nem no antes nem no depois
var AUDIT_SENSITIVE_FIELDS = {
  password: true,
  passwordConfirm: true,
  oldPassword:,
  tokenKey: true,
  token: true,
  secret: true,
  client_secret: true,
  api_key: true,
  password_auth: true,
  vault_password: true,
  credential_password: true,
  smtp_password: true,
  imap_password: true,
  graph_client_secret: true,
}

var AUDIT_LABELS = {
  tickets: 'Chamado',
  clients: 'Cliente',
  companies: 'Empresa',
  contracts: 'Contrato',
  users: 'Usuário',
  profiles: 'Perfil de Acesso',
  profile_permissions: 'Permissão de Perfil',
  knowledge_articles: 'Artigo da Base de Conhecimento',
  equipments: 'Equipamento',
  inventory_devices: 'Aparelho do Inventário',
  tkt_categories: 'Categoria de Chamado',
  queues: 'Fila de Atendimento',
  change_committees: 'Comitê de Mudanças',
  vault_credentials: 'Credencial do Cofre',
}

// ---------------------------------------------------------------------------
// onRecordAfterCreateSuccess — captura criações
// ---------------------------------------------------------------------------
onRecordAfterCreateSuccess((e) => {
    var colName = e.record.collection().name
    if (colName === 'audit_logs' || colName === 'audit_settings') {
        e.next()
        return
    }
    if (AUDIT_TRACKED.indexOf(colName) === -1) {
        e.next()
        return
    }

    var config = null
    try {
        config = $app.findFirstRecordByFilter('audit_settings', 'key = "global"')
    } catch (_) {
        config = null
    }
    // Auditoria desligada (ou sem config): não loga
    if (!config || !config.getBool('enabled')) {
        e.next()
        return
    }

    var origin = 'sistema'
    try {
        if ($requestInfo().auth) {
            origin = 'operador'
        }
    } catch (_) {}
    if (AUDIT_IN_PROGRESS[colName + ':' + e.record.getId()] === true) {
        e.next()
        return
    }

    var actionType = 'criacao'
    var changes = []
    var sensitive = AUDIT_SENSITIVE_FIELDS
    e.record.collection().fields.forEach(function (f) {
        var fname = f.name
        if (!fname || fname === 'id' || fname === 'created' || fname === 'updated') return
        var val = e.record.get(fname)
        if (val === undefined || val === null || val === '' ) return
        if (sensitive[fname]) {
            changes.push(fname + ': (valor oculto por segurança)')
            return
        }
        changes.push(fname + ': ' + JSON.stringify(val))
    })

    var actorName = 'Sistema'
    var actorRole = ''
    try {
        if ($requestInfo().auth) {
            actorName = $requestInfo().auth.get('name') || $requestInfo().auth.get('email') || 'Operador'
            actorRole = $requestInfo().auth.get('role') || ''
        }
    } catch (_) {}

    var label = colName
    try {
        label = AUDIT_LABELS[colName] || colName
    } catch (_) {}
    var entityLabel = label + ' ' + e.record.getId()
    try {
        var nameLike = e.record.get('name') || e.record.get('title') || e.record.get('code') || e.record.get('subject') || ''
        if (nameLike) entityLabel = label + ' — ' + nameLike
    } catch (_) {}

    try {
        var logRec = new Record($app.findCollectionByNameOrId('audit_logs'))
        logRec.set('user', origin === 'operador' ? $requestInfo().auth.get('id') : null)
        logRec.set('origin', origin)
        logRec.set('action_type', actionType)
        logRec.set('entity_collection', colName)
        logRec.set('entity_id', e.record.getId())
        logRec.set('entity_label', entityLabel)
        logRec.set('actor_name', actorName)
        redactAndLog(e.record, logRec, 'criacao', 'criado', colName, entityLabel, origin, actorName, actorRole, null)
        $app.save(logRec)
    } catch (err) {
        console.log('audit_logs: falha ao gravar criação em ' + colName + ': ' + err)
    }

    e.next()
}, 'tickets', 'clients', ...)

// ---------------------------------------------------------------------------
// onRecordAfterUpdateSuccess — captura edições (antes/depois)
// ---------------------------------------------------------------------------
onRecordAfterUpdateSuccess((e) => {
    var colName = e.record.collection().name
    if (colName === 'audit_logs' || colName === 'audit_settings') {
        e.next()