// A0_moonpc_ingest.js — Ingestão do agente MoonPC (inventário de PCs open-source em C#).
//
// O agente instalado em cada máquina faz POST HTTP application/x-www-form-urlencoded
// para /backend/v1/moonpc/ingest com os campos:
//   mac_address, pc_name, processor, workgroup, so, antivirus, memory_total,
//   memory_used, hd_size_total, hd_size_free, connection_ip, logged_user, boot,
//   activation_code, moonpc_version
// e lê a resposta do servidor como TEXTO separado por ";".
//
// Comportamento:
//   1. Casa a máquina por MAC address (prioridade) ou pc_name com o aparelho do
//      inventário (inventory_devices.pc_mac_address / pc_name, comparação
//      normalizada — lowercase, sem ":" "-").
//   2. Achou → atualiza as leituras de recursos do aparelho + pc_last_seen.
//   3. NÃO achou → CADASTRA AUTOMATICAMENTE o computador no inventário
//      (device_type 'computador') com os dados coletados já preenchendo os
//      campos pc_* e pc_last_seen, para que as leituras seguintes casem
//      normalmente com o aparelho criado (sem duplicação). A leitura que gerou
//      o cadastro também vai para moonpc_readings com identified=true ligada
//      ao aparelho (auditoria); se o cadastro falhar, cai no comportamento
//      antigo (leitura órfã identified=false) — nunca derruba a rota.
//      Leituras CASADAS não geram linha nova no histórico (o aparelho já guarda
//      a leitura mais recente; evita crescimento ilimitado com agente periódico).
//   4. Resposta SEMPRE texto simples "true;OK" (200) — inclusive em erro. O agente
//      interpreta a resposta como comandos remotos; por enquanto só devolvemos o
//      neutro, nunca nada que instrua a máquina. Nenhum detalhe de erro vaza.
//
// Segurança: rota pública (o agente não tem login). Campos são truncados, números
// são parseados de forma tolerante e campos desconhecidos são ignorados — um POST
// malformado nunca derruba a rota (try/catch em volta de tudo).
//
// Regras do projeto: lógica inline nos callbacks (JSVM, escopo próprio); slug sem
// dígitos, prefixo A0_; logs para diagnóstico no stream de hooks.

routerAdd('POST', '/backend/v1/moonpc/ingest', (e) => {
  var OK = 'true;OK'

  // ---- gate de segredo compartilhado (antes de qualquer processamento) ----
  // Token configurado pelo dono do app em system_settings (key='global', campo
  // moonpc_ingest_token). O agente envia o mesmo valor no campo activation_code.
  // Sem token configurado, ou token ausente/errado → 401, nada é lido nem gravado.
  var gateBody = {}
  try {
    gateBody = e.requestInfo().body || {}
  } catch (_) {
    gateBody = {}
  }
  var providedToken = ''
  try {
    var rawToken = gateBody['activation_code']
    providedToken = rawToken === undefined || rawToken === null ? '' : String(rawToken).trim()
  } catch (_) {
    providedToken = ''
  }
  var expectedToken = ''
  try {
    var gateSettings = $app.findFirstRecordByFilter('system_settings', 'key = "global"', '', 0, 0)
    expectedToken = (gateSettings.getString('moonpc_ingest_token') || '').trim()
  } catch (_) {
    expectedToken = ''
  }
  if (!expectedToken || !providedToken || expectedToken !== providedToken) {
    return e.unauthorizedError('Token de ingestão MoonPC inválido ou ausente.')
  }

  try {
    var body = e.requestInfo().body || {}

    // ---- leitura tolerante dos campos form-urlencoded ----
    var strField = function (name, max) {
      try {
        var v = body[name]
        if (v === undefined || v === null) return ''
        var s = String(v).trim()
        if (!max) max = 255
        if (s.length > max) s = s.slice(0, max)
        return s
      } catch (_) {
        return ''
      }
    }
    var numField = function (name) {
      try {
        var v = body[name]
        if (v === undefined || v === null || String(v).trim() === '') return null
        // tolerante a "8192,00" / "8192.00"
        var n = parseFloat(String(v).replace(',', '.'))
        if (isNaN(n) || !isFinite(n)) return null
        return n
      } catch (_) {
        return null
      }
    }

    var macAddress = strField('mac_address', 120)
    var pcName = strField('pc_name', 120)
    var moonpcVersion = strField('moonpc_version', 40)

    // POST totalmente vazio ou sem nenhum identificador: responde neutro e loga.
    if (!macAddress && !pcName) {
      $app.logger().warn('[A0_moonpc_ingest] POST sem mac_address nem pc_name — ignorado')
      return e.string(200, OK)
    }

    // ---- normalização para casamento (lowercase, sem separadores) ----
    var normMac = function (v) {
      return String(v || '')
        .toLowerCase()
        .replace(/[:\-\. ]/g, '')
    }
    var normName = function (v) {
      return String(v || '')
        .toLowerCase()
        .trim()
    }

    var readings = {
      mac_address: macAddress,
      pc_name: pcName,
      processor: strField('processor', 255),
      workgroup: strField('workgroup', 120),
      so: strField('so', 255),
      antivirus: strField('antivirus', 255),
      memory_total: numField('memory_total'),
      memory_used: numField('memory_used'),
      hd_size_total: numField('hd_size_total'),
      hd_size_free: numField('hd_size_free'),
      connection_ip: strField('connection_ip', 64),
      logged_user: strField('logged_user', 120),
      boot: strField('boot', 120),
      agent_version: moonpcVersion,
    }

    // ---- casamento: MAC tem prioridade; nome é o fallback ----
    var matched = null
    try {
      if (macAddress) {
        var rows = $app.findRecordsByFilter('inventory_devices', 'pc_mac_address != ""', '', 0, 0)
        var want = normMac(macAddress)
        for (var i = 0; i < rows.length; i++) {
          if (normMac(rows[i].getString('pc_mac_address')) === want && want !== '') {
            matched = rows[i]
            break
          }
        }
      }
      if (!matched && pcName) {
        var wantName = normName(pcName)
        if (wantName !== '') {
          var rows2 = $app.findRecordsByFilter('inventory_devices', 'pc_name != ""', '', 0, 0)
          for (var j = 0; j < rows2.length; j++) {
            if (normName(rows2[j].getString('pc_name')) === wantName) {
              matched = rows2[j]
              break
            }
          }
        }
      }
    } catch (mErr) {
      $app.logger().error('[A0_moonpc_ingest] erro no casamento', 'error', mErr.message)
      matched = null
    }

    var now = new Date().toISOString()

    if (matched) {
      // ---- atualiza as leituras no aparelho do inventário ----
      try {
        if (macAddress) matched.set('pc_mac_address', macAddress)
        if (pcName) matched.set('pc_name', pcName)
        matched.set('pc_processor', readings.processor)
        matched.set('pc_workgroup', readings.workgroup)
        matched.set('pc_so', readings.so)
        matched.set('pc_antivirus', readings.antivirus)
        if (readings.memory_total !== null) matched.set('pc_memory_total', readings.memory_total)
        if (readings.memory_used !== null) matched.set('pc_memory_used', readings.memory_used)
        if (readings.hd_size_total !== null) matched.set('pc_hd_size_total', readings.hd_size_total)
        if (readings.hd_size_free !== null) matched.set('pc_hd_size_free', readings.hd_size_free)
        matched.set('pc_connection_ip', readings.connection_ip)
        matched.set('pc_logged_user', readings.logged_user)
        matched.set('pc_boot', readings.boot)
        if (readings.agent_version) matched.set('pc_agent_version', readings.agent_version)
        matched.set('pc_last_seen', now)
        $app.save(matched)
      } catch (sErr) {
        $app.logger().error('[A0_moonpc_ingest] erro ao salvar aparelho', 'error', sErr.message)
      }
    } else {
      // ---- sem correspondência: CADASTRA AUTOMATICAMENTE o computador ----
      // Cria o aparelho no inventário (device_type 'computador') com os dados
      // coletados já nos campos pc_* e pc_last_seen, para que as leituras
      // seguintes casem normalmente (sem duplicação). Se o cadastro falhar,
      // registra a leitura como órfã (identified=false) — nunca derruba a rota.
      var createdDevice = null
      try {
        var devCollection = $app.findCollectionByNameOrId('inventory_devices')
        createdDevice = new Record(devCollection)
        createdDevice.set('device_type', 'computador')
        createdDevice.set('brand', 'MoonPC')
        createdDevice.set('model', pcName || readings.mac_address || 'Máquina não identificada')
        createdDevice.set('status', 'em_uso')
        if (readings.mac_address) createdDevice.set('pc_mac_address', readings.mac_address)
        if (readings.pc_name) createdDevice.set('pc_name', readings.pc_name)
        createdDevice.set('pc_processor', readings.processor)
        createdDevice.set('pc_workgroup', readings.workgroup)
        createdDevice.set('pc_so', readings.so)
        createdDevice.set('pc_antivirus', readings.antivirus)
        if (readings.memory_total !== null)
          createdDevice.set('pc_memory_total', readings.memory_total)
        if (readings.memory_used !== null) createdDevice.set('pc_memory_used', readings.memory_used)
        if (readings.hd_size_total !== null)
          createdDevice.set('pc_hd_size_total', readings.hd_size_total)
        if (readings.hd_size_free !== null)
          createdDevice.set('pc_hd_size_free', readings.hd_size_free)
        createdDevice.set('pc_connection_ip', readings.connection_ip)
        createdDevice.set('pc_logged_user', readings.logged_user)
        createdDevice.set('pc_boot', readings.boot)
        if (readings.agent_version) createdDevice.set('pc_agent_version', readings.agent_version)
        createdDevice.set('pc_last_seen', now)
        $app.save(createdDevice)
        $app
          .logger()
          .info(
            '[A0_moonpc_ingest] máquina não identificada cadastrada automaticamente',
            'device_id',
            createdDevice.id,
            'pc_name',
            readings.pc_name,
          )
      } catch (cErr) {
        createdDevice = null
        $app
          .logger()
          .error(
            '[A0_moonpc_ingest] erro ao cadastrar aparelho automaticamente',
            'error',
            cErr.message,
          )
      }

      try {
        var col = $app.findCollectionByNameOrId('moonpc_readings')
        var rec = new Record(col)
        if (createdDevice) rec.set('device', createdDevice.id)
        rec.set('mac_address', readings.mac_address)
        rec.set('pc_name', readings.pc_name)
        rec.set('processor', readings.processor)
        rec.set('workgroup', readings.workgroup)
        rec.set('so', readings.so)
        rec.set('antivirus', readings.antivirus)
        if (readings.memory_total !== null) rec.set('memory_total', readings.memory_total)
        if (readings.memory_used !== null) rec.set('memory_used', readings.memory_used)
        if (readings.hd_size_total !== null) rec.set('hd_size_total', readings.hd_size_total)
        if (readings.hd_size_free !== null) rec.set('hd_size_free', readings.hd_size_free)
        rec.set('connection_ip', readings.connection_ip)
        rec.set('logged_user', readings.logged_user)
        rec.set('boot', readings.boot)
        rec.set('agent_version', readings.agent_version)
        rec.set('identified', !!createdDevice)
        $app.save(rec)
      } catch (oErr) {
        $app
          .logger()
          .error('[A0_moonpc_ingest] erro ao registrar leitura órfã', 'error', oErr.message)
      }
    }

    return e.string(200, OK)
  } catch (err) {
    // Qualquer falha inesperada: NUNCA derruba a rota nem vaza erro ao agente.
    $app.logger().error('[A0_moonpc_ingest] erro inesperado', 'error', err.message)
    return e.string(200, 'true;OK')
  }
})
