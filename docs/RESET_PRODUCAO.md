# Reset de Produção — Limpeza de Chamados (LÓGOS AITSM)

## Propósito

Antes da virada do sistema para produção, esta rotina apaga **TODOS os chamados** e
**TODOS os registros vinculados a eles** (dados de teste/desenvolvimento), mantendo intactos
os cadastros e configurações do sistema:

**O QUE É APAGADO** (direta ou indiretamente, sempre filhos antes dos pais):

- `tickets` — os chamados em si, de qualquer status;
- Interações, anexos, histórico, views, pausas de SLA, apontamentos de horas
  (`ticket_interactions`, `ticket_attachments`, `ticket_history`, `ticket_views`,
  `sla_pauses`, `time_entries`);
- Aprovações, notificações, pesquisas de satisfação, tarefas e execuções de workflow
  (com seus logs), chamados retidos, histórico de triagem do portal;
- Visitas técnicas e todos os seus dependentes (checklists e itens, ordens de serviço,
  assinaturas de cliente, apontamentos de tempo, deslocamentos, despesas, reembolsos);
- Conversas de atendimento (mensagens e dossiês das conversas vinculadas a chamados);
- Chamados vinculados a problemas, auditoria de alertas, pesquisas de colaborador,
  fontes KB, apontamentos de projeto, rascunhos de knowledge, e-mails processados/logs,
  tentativas bloqueadas, pausas de ciclo do operador, valores de campos personalizados.

**O QUE É PRESERVADO** (apenas desvinculado do chamado, nunca apagado):

- Clientes, unidades, filiais, setores, contatos;
- Contratos, pacotes de horas, períodos;
- Operadores, usuários, colaboradores, perfis e permissões;
- Catálogo de atividades (`tkt_categories`), filas, filas de nível;
- Configurações gerais (company_settings, design, e-mail, SLA, alertas, auditoria);
- Knowledge Base, laudos (templates), projetos, agendamentos de chamados
  (`scheduled_tickets`), tarefas de projeto (`project_tasks`), templates de visitas
  recorrentes (`recurring_visit_templates`), localização de técnicos
  (`technician_locations`), mudanças (`changes`) — estes últimos têm apenas o vínculo
  com o chamado removido;
- Todo o restante do audit log.

## Como acionar

- **Rota:** `POST /backend/v1/admin/tickets-reset`
- **Autenticação:** token de um usuário com papel **admin** (header
  `Authorization: <token>`). Qualquer outro papel recebe **403**; sem token, **401**.
- **Corpo obrigatório:** `{"confirm": "LIMPAR-CHAMADOS"}` — qualquer outro valor recebe
  **400** e **nada é executado**.
- **Execução:** a operação é **síncrona e irreversível** (exceto pelo backup). Enquanto
  roda, faz backup de cada coleção antes de apagar seus registros.

## Backup automático (rede de segurança)

**Antes de excluir qualquer coisa**, o hook exporta todas as coleções afetadas para a
coleção `production_reset_backups` (criada pela migração `0571`), em blocos de até
100 registros de origem por linha de backup:

- `batch_id` — identificador da execução (`reset-<datahora>`);
- `collection` — coleção de origem;
- `chunk_index` / `chunk_total` / `record_count` — posição do bloco;
- `payload` — JSON com os registros (campos de arquivo são omitidos; textos longos
  truncados em 20.000 caracteres);
- `created_by` / `created_by_name` — quem executou o reset.

Se o backup de uma coleção falhar, a exclusão **continua** (a falha é registrada no log
do servidor), e o resumo da resposta marca a coleção com `-1` em `backup`.

**Para restaurar um registro:** localize a linha em `production_reset_backups`
(`batch_id` + `collection` + `chunk_index`), extraia o `payload` (array JSON) e recrie os
registros pela API/SDK — o `_id` original vem preservado em cada item para referência de
vínculos.

## Exemplo (curl)

```bash
# Substitua <TOKEN> pelo token de autenticação de um usuário admin
# e a URL pela VITE_POCKETBASE_URL do projeto.

curl -X POST "https://sistema-itsm-de-chamados-b1534.shrd03-1.internal.goskip.dev/backend/v1/admin/tickets-reset" \
  -H "Authorization: <TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{"confirm": "LIMPAR-CHAMADOS"}'
```

Resposta de sucesso (exemplo):

```json
{
  "success": true,
  "batch_id": "reset-2026-12-03T12-00-00-000Z",
  "backup_collection": "production_reset_backups",
  "backup": { "tickets": 123, "ticket_interactions": 456 },
  "deleted": { "tickets": 123, "ticket_interactions": 456 },
  "total_deleted": 579
}
```

Erros:

| Status | Causa                                      |
| ------ | ------------------------------------------ |
| 401    | Sem token de autenticação                  |
| 403    | Papel diferente de admin                   |
| 400    | Corpo sem `{"confirm": "LIMPAR-CHAMADOS"}` |

## Registro de auditoria

Ao concluir, o hook grava uma entrada em `audit_logs` com `action = reset_chamados_producao`,
autor, e-mail, IP, user-agent e o resumo completo (apagados por coleção + backup por
coleção) em `new_values`. Falha ao gravar o log nunca aborta a operação.

## Seguranças embutidas

1. Dupla checagem: papel admin no servidor **e** confirmação literal no corpo.
2. Backup pré-exclusão em blocos de 100 na coleção `production_reset_backups`.
3. Exclusão em cascata manual, filhos antes dos pais (evita registros órfãos).
4. Registros que não são chamados (mudanças, agendamentos, tarefas de projeto, templates
   de visitas recorrentes, localização de técnicos) são **desvinculados**, não apagados.
5. Coleções ou campos de relação inexistentes são ignorados (resiliente a ajustes de
   schema futuros).
6. Nenhuma exclusão é executada pelo deploy — o hook só roda quando o admin aciona a rota
   explicitamente.
