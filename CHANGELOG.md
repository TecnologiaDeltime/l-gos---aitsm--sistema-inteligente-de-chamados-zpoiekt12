# Changelog & Pontos de Restauração (Rollback)

Registro de versões, tags e pontos de restauração do projeto LUIZ - Sistema ITSM de Chamados.

## [v0.0.764] - 2026-12-17

- **Versão**: 0.0.764 (commit `d0e4ece`)
- **Escopo**: Varredura de consistência de SLA/horas — correções de congelamento de relógios e carimbo de SLA no servidor.
- **Backend**:
  - `on_ticket_resolve_consume_hours.js` no ar: congela todos os relógios no servidor também em status Encerrado (não só Resolvido) e resolução sem captura carimba `sla_response_at` no momento da resolução.
- **Status**: QA limpo (setup, oxlint, tsc e build aprovados); backend deployado.

---

## [restore-point-v0.0.246] - 2026-10-31

- **Tag**: `restore-point-v0.0.246`
- **Commit Base**: `55d7ebf` (Versão 0.0.246)
- **Status**: Ponto de restauração e rollback aprovado pelo usuário.
- **Descrição do Estado**:
  - Design Amber Alert escuro + modo claro Marrom & Branco finalizados;
  - Varredura de cores 0.0.245 / 0.0.246 entregue sem resquícios legados;
  - Mecânica de horas e SLA de primeira resposta em pleno funcionamento;
  - Envio de e-mails transacionais e integração com fluxos de aprovação corrigidos;
  - Respostas automáticas com suporte a variáveis completas configuradas;
  - QA limpo (setup, oxlint, tsc e build dev/prod 100% aprovados).
