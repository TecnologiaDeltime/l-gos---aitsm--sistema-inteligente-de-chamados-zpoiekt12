/// <reference path="../pb_data/types.d.ts" />

/**
 * Hook de auto-provisionamento e gestão do Portal do Cliente.
 * Lógica 100% inline em cada callback (conformidade JSVM do PocketBase):
 * nenhum helper global é usado.
 */

// Ao cadastrar empresa, garante usuário de acesso ao portal imediatamente
onRecordAfterCreateSuccess((e) => {
  try {
    var companyRec = e.record
    var companyId = companyRec.id
    var companyName = companyRec.getString('name') || 'Cliente'
    var companyEmail = (companyRec.getString('email') || '').trim().toLowerCase()

    function slugify(str) {
      if (!str) return 'cliente'
      return str
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]/g, '')
    }

    // Se não tiver e-mail na empresa, verifica se tem algum contato
    if (!companyEmail) {
      try {
        var contact = $app.findFirstRecordByFilter(
          'client_contacts',
          'company = "' + companyId + '" && email != ""',
        )
        if (contact) {
          companyEmail = (contact.getString('email') || '').trim().toLowerCase()
        }
      } catch (_) {}
    }

    if (!companyEmail) {
      companyEmail = 'portal.' + slugify(companyName) + '@cliente.itsm'
    }

    var hasUser = false
    try {
      var existingUser = $app.findFirstRecordByFilter('users', 'company = "' + companyId + '"')
      if (existingUser) hasUser = true
    } catch (_) {}

    if (!hasUser) {
      try {
        var usersCol = $app.findCollectionByNameOrId('users')
        var newUserRec = new Record(usersCol)
        newUserRec.set('email', companyEmail)
        newUserRec.setPassword($security.randomString(12))
        newUserRec.set('name', companyName + ' (Gestor)')
        newUserRec.set('role', 'cliente_gestor')
        newUserRec.set('company', companyId)
        newUserRec.set('status', 'Ativo')
        newUserRec.set('verified', true)
        $app.save(newUserRec)
        $app
          .logger()
          .info(
            'client_portal_access: criado usuário de portal para ' + companyName,
            'email',
            companyEmail,
          )
      } catch (createErr) {
        $app
          .logger()
          .error('client_portal_access: falha ao criar usuário de portal', 'err', createErr.message)
      }
    }
  } catch (err) {
    $app
      .logger()
      .error('onRecordAfterCreateSuccess companies portal user error', 'err', err.message)
  }
  return e.next()
}, 'companies')

// Rota administrativa para consultar acessos e clientes do portal
routerAdd('GET', '/backend/v1/portal/clients-access', (c) => {
  var auth = c.auth
  if (!auth) {
    return c.json(401, { error: 'Não autorizado' })
  }
  var role = auth.getString('role')
  if (role !== 'admin' && role !== 'gestor') {
    return c.json(403, { error: 'Permissão insuficiente' })
  }

  try {
    var companies = $app.findRecordsByFilter(
      'companies',
      'active = true || active = null',
      'name',
      200,
      0,
    )
    var result = []

    for (var i = 0; i < companies.length; i++) {
      var comp = companies[i]
      var users = []
      var hoursContracted = 0

      // Busca horas contratadas do contrato ativo da empresa se houver
      try {
        var activeContract = $app.findFirstRecordByFilter(
          'contracts',
          'company = "' + comp.id + '" && status = "Ativo"',
        )
        if (activeContract) {
          hoursContracted = activeContract.getInt('monthly_hours') || 0
        }
      } catch (_) {}

      try {
        var compUsers = $app.findRecordsByFilter(
          'users',
          'company = "' +
            comp.id +
            '" && (role = "cliente_gestor" || role = "cliente_solicitante")',
          '-created',
          50,
          0,
        )
        for (var u = 0; u < compUsers.length; u++) {
          var usr = compUsers[u]
          users.push({
            id: usr.id,
            name: usr.getString('name'),
            email: usr.getString('email'),
            role: usr.getString('role'),
            status: usr.getString('status') || 'Ativo',
            created: usr.getString('created'),
          })
        }
      } catch (_) {}

      // Busca contatos / pontos focais
      var focalPoints = []
      try {
        var contacts = $app.findRecordsByFilter(
          'client_contacts',
          'company = "' + comp.id + '"',
          'full_name',
          50,
          0,
        )
        for (var ct = 0; ct < contacts.length; ct++) {
          var contactRec = contacts[ct]
          focalPoints.push({
            id: contactRec.id,
            name: contactRec.getString('full_name'),
            email: contactRec.getString('email'),
            phone: contactRec.getString('phone'),
            role: contactRec.getString('role'),
            isFocalPoint: contactRec.getBool('is_focal_point') || false,
          })
        }
      } catch (_) {}

      result.push({
        company: {
          id: comp.id,
          name:
            comp.getString('trade_name') ||
            comp.getString('legal_name') ||
            comp.getString('code') ||
            'Cliente',
          cnpj: comp.getString('document'),
          email: comp.getString('email'),
          hours_contracted: hoursContracted,
        },
        portalUsers: users,
        contacts: focalPoints,
      })
    }

    return c.json(200, { clients: result })
  } catch (err) {
    return c.json(500, { error: err.message })
  }
})

// Rota administrativa para criar usuário de portal para um contato ou empresa
routerAdd('POST', '/backend/v1/portal/generate-user', (c) => {
  var auth = c.auth
  if (!auth) {
    return c.json(401, { error: 'Não autorizado' })
  }
  var role = auth.getString('role')
  if (role !== 'admin' && role !== 'gestor') {
    return c.json(403, { error: 'Permissão insuficiente' })
  }

  function slugifyLocal(str) {
    if (!str) return 'cliente'
    return str
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]/g, '')
  }

  var info = c.requestInfo()
  var data = info.body || {}
  var companyId = data.companyId
  var email = (data.email || '').trim().toLowerCase()
  var name = (data.name || '').trim()
  var userRole = data.role === 'cliente_gestor' ? 'cliente_gestor' : 'cliente_solicitante'
  var initialPassword = $security.randomString(12)

  if (!companyId) {
    return c.json(400, { error: 'companyId é obrigatório' })
  }

  var comp = null
  try {
    comp = $app.findRecordById('companies', companyId)
  } catch (err) {
    return c.json(404, { error: 'Empresa não encontrada' })
  }

  if (!email) {
    email = 'portal.' + slugifyLocal(comp.getString('name')) + '@cliente.itsm'
  }
  if (!name) {
    var compDisplayName = comp.getString('trade_name') || comp.getString('legal_name') || 'Cliente'
    name = compDisplayName + (userRole === 'cliente_gestor' ? ' (Ponto Focal)' : ' (Usuário)')
  }

  var savedUserId = ''
  try {
    var existing = null
    try {
      existing = $app.findFirstRecordByFilter('users', 'email = "' + email + '"')
    } catch (_) {}

    if (existing) {
      existing.set('company', companyId)
      existing.set('role', userRole)
      existing.setPassword(initialPassword)
      $app.save(existing)
      savedUserId = existing.id
    } else {
      var usersCollection = $app.findCollectionByNameOrId('users')
      var newUser = new Record(usersCollection)
      newUser.set('email', email)
      newUser.setPassword(initialPassword)
      newUser.set('name', name)
      newUser.set('role', userRole)
      newUser.set('company', companyId)
      newUser.set('status', 'Ativo')
      newUser.set('verified', true)
      $app.save(newUser)
      savedUserId = newUser.id
    }

    // ------------------------------------------------------------------
    // Envio do e-mail com credenciais de primeiro acesso — 100% inline.
    // Falha de envio NÃO aborta a criação do acesso.
    // ------------------------------------------------------------------
    var emailSent = false
    var emailError = null
    if (email && email.indexOf('@') > 0) {
      try {
        var senderAddress = 'noreply@mail.goskip.dev'
        try {
          var s = $app.settings()
          if (s && s.meta && s.meta.senderAddress) {
            senderAddress = s.meta.senderAddress
          }
        } catch (_) {}

        var portalUrl = 'https://logos-itsm.deltime.com.br/cliente'
        var safeName = String(name || 'Usuário')
        var subject = 'Lógos AITSM — Acesso ao Portal do Ponto Focal'
        var html =
          '<div style="font-family: Segoe UI, Arial, sans-serif; max-width: 560px; margin: 0 auto; padding: 24px; color: #1e293b; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 8px;">' +
          '<h2 style="color: #0f172a; margin: 0 0 4px; font-size: 20px;">Bem-vindo ao Lógos AITSM</h2>' +
          '<p style="color: #64748b; margin: 0 0 20px; font-size: 14px;">Suas credenciais de primeiro acesso ao Portal do Ponto Focal foram criadas.</p>' +
          '<p style="font-size: 14px;">Olá <strong>' +
          safeName +
          '</strong>,</p>' +
          '<div style="background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 6px; padding: 16px; margin: 16px 0;">' +
          '<p style="margin: 0 0 8px; font-size: 14px;"><strong>Link do portal:</strong> <a href="' +
          portalUrl +
          '">' +
          portalUrl +
          '</a></p>' +
          '<p style="margin: 0 0 8px; font-size: 14px;"><strong>Login (e-mail):</strong> ' +
          email +
          '</p>' +
          '<p style="margin: 0; font-size: 14px;"><strong>Senha de primeiro acesso:</strong> <code style="background: #e2e8f0; padding: 2px 6px; border-radius: 4px; font-weight: bold; color: #0284c7;">' +
          initialPassword +
          '</code></p>' +
          '</div>' +
          '<div style="background: #eff6ff; border-left: 4px solid #3b82f6; padding: 12px 16px; margin: 16px 0;">' +
          '<p style="margin: 0; font-size: 13px; color: #1e40af;">Por segurança, troque esta senha no seu primeiro acesso.</p>' +
          '</div>' +
          '<p style="font-size: 12px; color: #94a3b8; margin: 20px 0 0;">Este é um e-mail automático do Lógos AITSM. Não responda.</p>' +
          '</div>'
        var textBody =
          'Olá ' +
          safeName +
          ',\n\n' +
          'Suas credenciais de primeiro acesso ao Portal do Ponto Focal:\n\n' +
          'Link do portal: ' +
          portalUrl +
          '\n' +
          'Login (e-mail): ' +
          email +
          '\n' +
          'Senha de primeiro acesso: ' +
          initialPassword +
          '\n\n' +
          'Por segurança, troque esta senha no seu primeiro acesso.\n\n' +
          '— Lógos AITSM (e-mail automático, não responda)'

        var message = new MailerMessage({
          from: { address: senderAddress, name: 'Lógos AITSM' },
          to: [{ address: email }],
          subject: subject,
          html: html,
          text: textBody,
        })
        var client = $app.newMailClient()
        client.send(message)
        emailSent = true
      } catch (mailErr) {
        emailError = mailErr.message || 'Falha no envio do e-mail.'
        $app
          .logger()
          .warn('client_portal_access: falha ao enviar e-mail de primeiro acesso', 'to', email)
      }
    } else {
      emailError = 'Destinatário inválido para envio de e-mail.'
    }

    var successMessage = emailSent
      ? 'Acesso criado com sucesso! A senha de primeiro acesso foi enviada por e-mail.'
      : 'Acesso criado com sucesso, mas o e-mail não pôde ser enviado (' +
        (emailError || 'erro de envio') +
        ').'

    return c.json(200, {
      success: true,
      message: successMessage,
      user: { id: savedUserId, email: email, role: userRole },
      email_sent: emailSent,
      email_error: emailError,
    })
  } catch (err) {
    return c.json(500, { error: err.message })
  }
})

// Rota administrativa para resetar senha do usuário do portal
routerAdd('POST', '/backend/v1/portal/reset-password', (c) => {
  var auth = c.auth
  if (!auth) {
    return c.json(401, { error: 'Não autorizado' })
  }
  var role = auth.getString('role')
  if (role !== 'admin' && role !== 'gestor') {
    return c.json(403, { error: 'Permissão insuficiente' })
  }

  var info = c.requestInfo()
  var data = info.body || {}
  var userId = data.userId
  // v0.0.609 — a senha nova é gerada SEMPRE no backend (reenvio de
  // credenciais): o body NUNCA define a senha e a resposta NUNCA a devolve.
  var newPassword = $security.randomString(12)

  if (!userId) {
    return c.json(400, { error: 'userId é obrigatório' })
  }

  try {
    var usr = $app.findRecordById('users', userId)

    // v0.0.610 — endurecimento: o reenvio de credenciais do Portal do Ponto
    // Focal só vale para papéis do portal (a aba exibe apenas esses). Nunca
    // permitir redefinir senha de admin/gestor/operador por esta rota.
    var targetRole = usr.getString('role') || ''
    if (targetRole !== 'cliente_gestor' && targetRole !== 'cliente_solicitante') {
      return c.json(403, {
        error: 'Esta rota só redefine senhas de usuários do Portal do Cliente.',
      })
    }

    usr.setPassword(newPassword)
    $app.save(usr)

    // ------------------------------------------------------------------
    // Envio da nova senha por e-mail — 100% inline.
    // Falha de envio NÃO aborta o reset.
    // ------------------------------------------------------------------
    var emailSent = false
    var emailError = null
    var toEmail = (usr.getString('email') || '').trim().toLowerCase()
    if (toEmail && toEmail.indexOf('@') > 0) {
      try {
        var senderAddress2 = 'noreply@mail.goskip.dev'
        try {
          var s2 = $app.settings()
          if (s2 && s2.meta && s2.meta.senderAddress) {
            senderAddress2 = s2.meta.senderAddress
          }
        } catch (_) {}

        var portalUrl2 = 'https://logos-itsm.deltime.com.br/cliente'
        var safeName2 = String(usr.getString('name') || 'Usuário')
        var subject2 = 'Lógos AITSM — Redefinição de senha do Portal do Ponto Focal'
        var html2 =
          '<div style="font-family: Segoe UI, Arial, sans-serif; max-width: 560px; margin: 0 auto; padding: 24px; color: #1e293b; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 8px;">' +
          '<h2 style="color: #0f172a; margin: 0 0 4px; font-size: 20px;">Senha redefinida</h2>' +
          '<p style="color: #64748b; margin: 0 0 20px; font-size: 14px;">A senha de acesso ao Portal do Ponto Focal foi redefinida.</p>' +
          '<p style="font-size: 14px;">Olá <strong>' +
          safeName2 +
          '</strong>,</p>' +
          '<div style="background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 6px; padding: 16px; margin: 16px 0;">' +
          '<p style="margin: 0 0 8px; font-size: 14px;"><strong>Link do portal:</strong> <a href="' +
          portalUrl2 +
          '">' +
          portalUrl2 +
          '</a></p>' +
          '<p style="margin: 0 0 8px; font-size: 14px;"><strong>Login (e-mail):</strong> ' +
          toEmail +
          '</p>' +
          '<p style="margin: 0; font-size: 14px;"><strong>Nova senha:</strong> <code style="background: #e2e8f0; padding: 2px 6px; border-radius: 4px; font-weight: bold; color: #0284c7;">' +
          newPassword +
          '</code></p>' +
          '</div>' +
          '<div style="background: #eff6ff; border-left: 4px solid #3b82f6; padding: 12px 16px; margin: 16px 0;">' +
          '<p style="margin: 0; font-size: 13px; color: #1e40af;">Por segurança, troque esta senha no próximo acesso.</p>' +
          '</div>' +
          '<p style="font-size: 12px; color: #94a3b8; margin: 20px 0 0;">Este é um e-mail automático do Lógos AITSM. Não responda.</p>' +
          '</div>'
        var textBody2 =
          'Olá ' +
          safeName2 +
          ',\n\n' +
          'A senha de acesso ao Portal do Ponto Focal foi redefinida:\n\n' +
          'Link do portal: ' +
          portalUrl2 +
          '\n' +
          'Login (e-mail): ' +
          toEmail +
          '\n' +
          'Nova senha: ' +
          newPassword +
          '\n\n' +
          'Por segurança, troque esta senha no próximo acesso.\n\n' +
          '— Lógos AITSM (e-mail automático, não responda)'

        var message2 = new MailerMessage({
          from: { address: senderAddress2, name: 'Lógos AITSM' },
          to: [{ address: toEmail }],
          subject: subject2,
          html: html2,
          text: textBody2,
        })
        var client2 = $app.newMailClient()
        client2.send(message2)
        emailSent = true
      } catch (mailErr2) {
        emailError = mailErr2.message || 'Falha no envio do e-mail.'
        $app.logger().warn('client_portal_access: falha ao enviar e-mail de reset', 'to', toEmail)
      }
    } else {
      emailError = 'Usuário sem e-mail válido para envio.'
    }

    return c.json(200, {
      success: true,
      message: emailSent
        ? 'Senha redefinida com sucesso! A nova senha foi enviada por e-mail.'
        : 'Senha redefinida com sucesso, mas o e-mail não pôde ser enviado (' +
          (emailError || 'erro de envio') +
          ').',
      email_sent: emailSent,
      email_error: emailError,
    })
  } catch (err) {
    return c.json(500, { error: err.message })
  }
})
