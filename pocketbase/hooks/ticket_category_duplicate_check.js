/**
 * Bloqueio de atividades duplicadas no catálogo (tkt_categories).
 *
 * Regras (defesa de dados — não é recurso novo, não exige item de permissão):
 * - Bloqueia CREATE e UPDATE quando já existe OUTRA atividade ATIVA e NÃO
 *   EXCLUÍDA com o mesmo nome (case-insensitive, trim) dentro do mesmo
 *   escopo de agrupamento (parent): atividade principal (parent vazio) ou
 *   subatividade do mesmo pai.
 * - Registros com active=false ou deleted=true NUNCA contam como duplicata —
 *   recadastrar um nome de atividade excluída é permitido.
 * - No UPDATE ignora o próprio registro (editar mantendo o nome funciona).
 *
 * Erro volta como validation error do PocketBase (HTTP 400), que o frontend
 * do catálogo exibe no toast "Atividade duplicada".
 */
onRecordValidate((e) => {
  var rec = e.record
  var nameNorm = (rec.getString('name') || '').trim().toLowerCase()
  if (!nameNorm) return e.next() // obrigatório pelo schema (required)

  var parent = rec.getString('parent') || ''
  var ownId = rec.getString('id') || ''

  // Candidatas: mesmo escopo de agrupamento, apenas ativas e não excluídas.
  var filter = parent
    ? "parent = '" + parent + "' && active = true && deleted != true"
    : "parent = '' && active = true && deleted != true"

  var duplicates
  try {
    duplicates = e.app.findRecordsByFilter('tkt_categories', filter, '', 0, 0)
  } catch (err) {
    console.warn('[CATEGORY_DUP] falha ao buscar duplicatas: ' + err)
    return e.next() // fail-open: nunca bloquear o catálogo por erro interno
  }

  for (var i = 0; i < duplicates.length; i++) {
    var other = duplicates[i]
    if (ownId && other.id === ownId) continue // edição do próprio registro
    var otherName = (other.getString('name') || '').trim().toLowerCase()
    if (otherName === nameNorm) {
      throw new BadRequestError(
        'Já existe uma atividade ativa com o nome "' +
          rec.getString('name').trim() +
          '" no catálogo' +
          (parent ? ' (dentro desta atividade principal).' : '.'),
      )
    }
  }

  return e.next()
}, 'tkt_categories')
