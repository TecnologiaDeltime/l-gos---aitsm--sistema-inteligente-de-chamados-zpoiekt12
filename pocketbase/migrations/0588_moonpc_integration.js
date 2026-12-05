// Migração 0588: Integração MoonPC (agente open-source de inventário de PCs).
// 1. Novos campos em inventory_devices — leituras de recursos reportadas pelo
//    agente MoonPC instalado na máquina (POST form-urlencoded):
//      pc_mac_address   — MAC da máquina (chave de casamento primária)
//      pc_name          — nome do computador (chave de casamento secundária)
//      pc_processor     — processador
//      pc_workgroup     — grupo de trabalho/domínio
//      pc_so            — sistema operacional
//      pc_antivirus     — antivírus detectado
//      pc_memory_total  — memória total (MB)
//      pc_memory_used   — memória usada (MB)
//      pc_hd_size_total — disco total (GB)
//      pc_hd_size_free  — disco livre (GB)
//      pc_connection_ip — IP de conexão reportado
//      pc_logged_user   — usuário logado na sessão
//      pc_boot          — horário de boot da máquina
//      pc_agent_version — versão do agente MoonPC
//      pc_last_seen     — data/hora da última comunicação do agente
//    NUNCA apagamos os campos: máquina que para de reportar fica com o valor
//    antigo + pc_last_seen antigo, e a UI mostra "visto por último" relativo.
// 2. Coleção moonpc_readings — histórico bruto de leituras. Uso PRINCIPAL:
//    leituras ÓRFÃS (sem correspondência por MAC/nome no inventário). O agente
//    NUNCA cria aparelho automaticamente — a leitura fica registrada aqui como
//    "não identificada" para auditoria, sem poluir o inventário.
//
// Padrão do projeto (v0.0.433): todo o corpo DENTRO do callback do migrate —
// o parâmetro do callback é o app; nada de globais fora dele.

migrate(
  (db) => {
    var usersCol = db.findCollectionByNameOrId('users')

    // ------------------------------------------------- campos em inventory_devices
    var devCol = db.findCollectionByNameOrId('inventory_devices')
    var devFields = devCol.fields
    var hasField = function (name) {
      for (var i = 0; i < devFields.length; i++) {
        if (devFields[i].name === name) return true
      }
      return false
    }

    var TEXT_FIELDS = [
      ['pc_mac_address', 120],
      ['pc_name', 120],
      ['pc_processor', 255],
      ['pc_workgroup', 120],
      ['pc_so', 255],
      ['pc_antivirus', 255],
      ['pc_connection_ip', 64],
      ['pc_logged_user', 120],
      ['pc_boot', 120],
      ['pc_agent_version', 40],
    ]
    var NUMBER_FIELDS = ['pc_memory_total', 'pc_memory_used', 'pc_hd_size_total', 'pc_hd_size_free']
    var allNames = TEXT_FIELDS.map(function (t) {
      return t[0]
    }).concat(NUMBER_FIELDS)
    allNames.push('pc_last_seen')

    var added = []
    for (var f = 0; f < allNames.length; f++) {
      var fname = allNames[f]
      if (hasField(fname)) continue
      if (NUMBER_FIELDS.indexOf(fname) !== -1) {
        added.push(new Field({ name: fname, type: 'number', onlyInt: false }))
      } else if (fname === 'pc_last_seen') {
        added.push(new Field({ name: fname, type: 'date' }))
      } else {
        var max = 255
        for (var t = 0; t < TEXT_FIELDS.length; t++) {
          if (TEXT_FIELDS[t][0] === fname) max = TEXT_FIELDS[t][1]
        }
        added.push(new Field({ name: fname, type: 'text', maxSize: max }))
      }
    }
    var changed = added.length > 0
    if (changed) {
      for (var s = 0; s < added.length; s++) {
        devCol.fields.add(added[s])
      }
      db.save(devCol)
    }

    // ------------------------------------------------- coleção moonpc_readings
    var needsReadings = true
    try {
      db.findCollectionByNameOrId('moonpc_readings')
      needsReadings = false
    } catch (_) {}

    if (needsReadings) {
      var readCol = new Collection({
        name: 'moonpc_readings',
        type: 'base',
        // Nenhum cliente acessa direto — tudo via hook A0_moonpc_ingest.js.
        // Leituras casadas ficam no aparelho; esta coleção guarda o histórico
        // bruto e as leituras órfãs ("não identificada").
        listRule: null,
        viewRule: null,
        createRule: null,
        updateRule: null,
        deleteRule: null,
        fields: [
          {
            name: 'device',
            type: 'relation',
            required: false,
            collectionId: devCol.id,
            minSelect: 0,
            maxSelect: 1,
            cascadeDelete: true,
          },
          { name: 'mac_address', type: 'text', required: false, maxSize: 120 },
          { name: 'pc_name', type: 'text', required: false, maxSize: 120 },
          { name: 'processor', type: 'text', required: false, maxSize: 255 },
          { name: 'workgroup', type: 'text', required: false, maxSize: 120 },
          { name: 'so', type: 'text', required: false, maxSize: 255 },
          { name: 'antivirus', type: 'text', required: false, maxSize: 255 },
          { name: 'memory_total', type: 'number', onlyInt: false },
          { name: 'memory_used', type: 'number', onlyInt: false },
          { name: 'hd_size_total', type: 'number', onlyInt: false },
          { name: 'hd_size_free', type: 'number', onlyInt: false },
          { name: 'connection_ip', type: 'text', required: false, maxSize: 64 },
          { name: 'logged_user', type: 'text', required: false, maxSize: 120 },
          { name: 'boot', type: 'text', required: false, maxSize: 120 },
          { name: 'agent_version', type: 'text', required: false, maxSize: 40 },
          { name: 'identified', type: 'bool' },
          { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        ],
        indexes: [
          'CREATE INDEX idx_moonpc_readings_device ON moonpc_readings (device)',
          'CREATE INDEX idx_moonpc_readings_mac ON moonpc_readings (mac_address)',
          'CREATE INDEX idx_moonpc_readings_pcname ON moonpc_readings (pc_name)',
          'CREATE INDEX idx_moonpc_readings_created ON moonpc_readings (created)',
        ],
      })
      db.save(readCol)
    }
  },
  (db) => {
    try {
      var col = db.findCollectionByNameOrId('moonpc_readings')
      if (col) db.delete(col)
    } catch (_) {}
    try {
      var devCol = db.findCollectionByNameOrId('inventory_devices')
      var devFields = devCol.fields
      var keep = []
      var pcPrefix = /^pc_/
      for (var i = 0; i < devFields.length; i++) {
        if (!pcPrefix.test(devFields[i].name)) keep.push(devFields[i])
      }
      devCol.set('fields', keep)
      db.save(devCol)
    } catch (_) {}
  },
)
