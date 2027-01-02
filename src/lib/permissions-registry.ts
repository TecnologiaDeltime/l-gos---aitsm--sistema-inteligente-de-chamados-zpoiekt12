/**
 * SISTEMA CENTRAL DE PERMISSÕES & REGISTRO AUTOMÁTICO DE FUNCIONALIDADES
 *
 * Como funciona a regra permanente:
 * 1. Qualquer tela, rota ou item de menu adicionado ao sistema é automaticamente
 *    registrado no catálogo de permissões (Perfis de Acesso).
 * 2. Ao adicionar um item nos menus do `Layout.tsx`, a função `autoRegisterMenuItems()`
 *    detecta itens novos e os insere na matriz de permissões com concedido por padrão.
 * 3. Alternativamente, qualquer componente ou módulo pode chamar `registerFeature({ ... })`
 *    para registrar uma funcionalidade, aba ou sub-recurso específico.
 * 4. Na aba "Perfis de Acesso", qualquer funcionalidade pode ter seu acesso concedido
 *    ou retirado individualmente.
 * 5. Se retirado, o item de menu é ocultado e a rota direta é bloqueada via `ProtectedRoute`.
 */

import { ModuleKey, GranularModuleDefinition, GranularPermissionItem } from '@/types/profiles'

export interface FeatureDefinition {
  moduleKey: ModuleKey | string
  itemKey: string
  label: string
  description?: string
  path?: string
  category?: 'Atendimento' | 'Operações & Gestão' | 'Relatórios & Qualidade' | 'Administração'
  defaultGranted?: boolean
}

// Catálogo base de módulos do sistema
const BASE_SYSTEM_MODULES: GranularModuleDefinition[] = [
  // Atendimento
  {
    key: 'dashboard',
    label: 'Dashboard',
    description: 'Painéis operacionais, gerenciais e de acompanhamento de chamados',
    category: 'Atendimento',
    items: [
      {
        key: 'meu_painel',
        label: 'Painel do Operador',
        description: 'Painel individual do operador com chamados, horas e indicadores',
        path: '/operator-dashboard',
      },
      {
        key: 'dashboard_gerencial',
        label: 'Dashboard Gerencial',
        description: 'Painel executivo com KPIs estratégicos',
        path: '/dashboard-gerencial',
      },
      {
        key: 'painel_tickets',
        label: 'Painel de Tickets',
        description: 'Visão consolidada da fila de atendimento',
        path: '/dashboard',
      },
      {
        key: 'modo_tv',
        label: 'Modo TV (Painel Monitor)',
        description:
          'Exibição em tela cheia com rotação automática de dashboards operacionais e gerenciais',
        path: '/tv',
      },
      {
        key: 'apresentacao_executiva',
        label: 'Apresentação Executiva',
        description:
          'Apresentação de slides com a direção do sistema LÓGOS AITSM — módulos, automações, IA e números',
        path: '/apresentacao',
      },
      {
        key: 'agents_dashboard_view',
        label: 'Painel de Agentes',
        description:
          'Visão dos agentes e automações: situação ligado/desligado, última ação, percentual de atuação e acurácia',
        path: '/dashboard/agentes',
      },
    ],
  },
  {
    key: 'tickets',
    label: 'Chamados / Tickets',
    description: 'Gestão completa do ciclo de vida de tickets e atendimentos',
    category: 'Atendimento',
    items: [
      {
        key: 'tickets_fila',
        label: 'Fila de Tickets',
        description: 'Listagem e visualização de chamados abertos e em andamento',
        path: '/tickets',
      },
      {
        key: 'tickets_novo',
        label: 'Abrir Chamado',
        description: 'Formulário de abertura de novos chamados',
        path: '/chamados/novo',
      },
      {
        key: 'tickets_interno',
        label: 'Chamados Internos',
        description:
          'Abertura e gestão de chamados internos entre setores da empresa sem vínculo obrigatório com clientes externos',
        path: '/chamados/novo',
      },
      {
        key: 'tickets_portal_meu_chamado',
        label: 'Atalho Meu chamado (Portal)',
        description:
          'Atalho no formulário de abertura de chamados do Portal do Cliente que preenche automaticamente setor, contato e equipamento com os dados do usuário logado',
      },
      {
        key: 'tickets_scheduled',
        label: 'Tickets Programados',
        description: 'Chamados recorrentes agendados automaticamente',
        path: '/tickets/scheduled',
      },
      {
        key: 'tickets_retained',
        label: 'Chamados Retidos',
        description: 'Triagem de e-mails em quarentena ou pendentes de liberação',
        path: '/tickets/retained',
      },
      {
        key: 'tickets_catalogo',
        label: 'Catálogo de Atividades',
        description: 'Catálogo de serviços e atividades padronizadas com SLAs',
        path: '/catalogo',
      },
      {
        key: 'tickets_catalogo_delete',
        label: 'Excluir Atividades do Catálogo',
        description:
          'Permite ao administrador excluir atividades e subatividades do catálogo com confirmação',
        path: '/catalogo',
      },
      {
        key: 'tickets_equipe_responsavel',
        label: 'Equipe Responsável por Atividade',
        description:
          'Definição e direcionamento de equipe/fila responsável vinculada ao catálogo de atividades e abertura de chamados',
        path: '/catalogo',
      },
      {
        key: 'tickets_aprovacoes',
        label: 'Aprovações de Chamados',
        description: 'Fila de pendências e deliberações de aprovação',
        path: '/tickets/approvals',
      },
      {
        key: 'tickets_approval_flow',
        label: 'Regras de Aprovação por Atividade',
        description:
          'Configuração de regras de aprovação por empresa e atividade do catálogo, com aprovador ponto focal do cliente ou interno TI',
        path: '/tickets/approvals',
      },
      {
        key: 'tickets_ai_reply',
        label: 'Resposta com IA em Chamados',
        description:
          'Uso do Agente Nativo de IA para gerar rascunhos de resposta e interações em chamados',
        path: '/tickets',
      },
      {
        key: 'tickets_manual_approval_send',
        label: 'Envio Manual para Aprovação',
        description:
          'Permite ao operador enviar manualmente o chamado para o fluxo de aprovação após a triagem, criando a pendência e notificando os aprovadores',
        path: '/tickets',
      },
      {
        key: 'tickets_approval_history',
        label: 'Histórico de Aprovações no Chamado',
        description:
          'Visualização do histórico de aprovações na ficha do chamado, com aprovador, decisão, motivo e datas (rastreabilidade do fluxo de aprovação)',
        path: '/tickets',
      },
      {
        key: 'tickets_approval_portal_history',
        label: 'Histórico de Aprovações no Portal',
        description:
          'Aba de aprovações do Portal do Cliente: pendências a decidir e histórico de decisões (aprovadas, reprovadas e canceladas) dos chamados do cliente',
        path: '/portal',
      },
      {
        key: 'tickets_ai_text_review',
        label: 'Correção de Texto por IA (Logs e Resolução)',
        description:
          'Revisão ortográfica e gramatical por IA do texto da log de acompanhamento e da resolução do chamado: sugere a versão corrigida para o operador aceitar ou descartar — sem substituir o texto sozinho',
        path: '/tickets',
      },
      {
        key: 'tickets_ai_tags',
        label: 'Sugestão de Tags por IA em Chamados',
        description:
          'Uso da IA para sugerir tags e palavras-chave relevantes na visualização interna do chamado',
        path: '/tickets',
      },
      {
        key: 'tickets_categoria_edit',
        label: 'Editar Categoria e Subcategoria no Chamado',
        description:
          'Permite ao operador visualizar e alterar diretamente a Categoria e Subcategoria na ficha do chamado interno',
        path: '/tickets',
      },
      {
        key: 'tickets_triage_history',
        label: 'Histórico de Triagem IA do Chamado',
        description:
          'Visualização do histórico e justificativas das análises de categorização por inteligência artificial',
        path: '/tickets',
      },
      {
        key: 'tickets_child_ai_feedback',
        label: 'Feedback de IA em Chamados Filhos',
        description:
          'Sugestão automática de categoria e subcategoria por IA no diálogo de abertura de chamados filhos',
        path: '/tickets',
      },
      {
        key: 'tickets_capture',
        label: 'Capturar Chamado',
        description:
          'Permite capturar o chamado na fila de atendimento: finaliza o SLA de Resposta e registra quem capturou e quando — vale inclusive para chamados direcionados pelo Agente de IA',
        path: '/tickets',
      },
      {
        key: 'ticket_delete',
        label: 'Excluir Chamado',
        description:
          'Permite excluir permanentemente um chamado da fila de tickets (e sua visão de detalhe), com confirmação, backup prévio dos dados e registro no Log de Auditoria — perfil Administrador e Qualidade',
        path: '/tickets',
      },
      {
        key: 'ticket_viewers',
        label: 'Quem Viu o Chamado',
        description:
          'Exibe a seção "Quem viu" na ficha do chamado com avatar, nome, primeira e última visualização de cada pessoa que já abriu o chamado — perfil Administrador e Qualidade',
        path: '/tickets',
      },
      {
        key: 'tickets_sla_historico',
        label: 'Histórico Visual do SLA',
        description:
          'Exibe a linha do tempo do SLA na ficha do chamado: criação dos prazos, captura, recálculos por expediente, pausas (manual e fora do expediente) e violações — perfil Administrador e Qualidade',
        path: '/tickets',
      },
      {
        key: 'tickets_work_cycle_pause',
        label: 'Pausa do Ciclo de Trabalho',
        description:
          'Pausar e retomar o ciclo de trabalho do operador no chamado com motivo próprio (Almoço, Reunião interna, Treinamento etc.), para contabilização de horas — sem interferir no SLA (que só é pausado pelo botão Pausar SLA)',
        path: '/tickets',
      },
      {
        key: 'admin_accompaniment_hours_edit',
        label: 'Editar/Excluir Horas de Acompanhamento',
        description:
          'Permite alterar ou excluir horas lançadas como logs de acompanhamento (origem ≠ Cronômetro), estornando ou ajustando a franquia do cliente e registrando a correção no histórico do chamado',
        path: '/tickets',
      },
      {
        key: 'campos_customizados_gerenciar',
        label: 'Gerenciar Campos Customizados da Ficha',
        description:
          'Criar, editar, ordenar e ativar/desativar campos personalizados (texto, número, data, seleção, sim/não) exibidos na ficha do chamado, incluindo suas regras de validação (obrigatório, mínimo/máximo de caracteres ou de valor); o preenchimento dos valores na ficha acompanha a edição do chamado',
        path: '/settings',
      },
    ],
  },
  {
    key: 'chat',
    label: 'Chat Interno',
    description: 'Comunicação em tempo real 1:1 entre operadores e equipes internas',
    category: 'Atendimento',
    items: [
      {
        key: 'chat_operadores',
        label: 'Chat de Operadores',
        description:
          'Troca de mensagens diretas e histórico entre operadores internos, com busca na conversa, anexos (áudio/foto/vídeo), gravação de áudio e menção de chamado/mudança/problema',
        path: '/chat',
      },
      {
        key: 'chat_historico',
        label: 'Histórico de Chat por Operador',
        description:
          'Consulta de leitura do histórico de conversas e mensagens por operador, com filtros de operador e período',
        path: '/chat/historico',
      },
    ],
  },
  {
    key: 'atendimento',
    label: 'Atendimento Omnichannel',
    description: 'Interface de chat, handoff e triagem com IA para canais digitais',
    category: 'Atendimento',
    items: [
      {
        key: 'atendimento_omnichannel',
        label: 'Console de Atendimento (/atendimento)',
        description: 'Atendimento simultâneo de conversas WhatsApp, Webchat e E-mail',
        path: '/atendimento',
      },
      {
        key: 'chat_attendance_view',
        label: 'Central de Atendimento via Chat',
        description:
          'Acessar a central de conversas de chat dos portais (visualizar conversas, chamados vinculados e status)',
        path: '/chat-central',
      },
      {
        key: 'chat_attendance_operate',
        label: 'Operar Chat da Central de Atendimento',
        description:
          'Assumir conversas transferidas pela IA, responder como operador e encerrar atendimentos',
        path: '/chat-central',
      },
    ],
  },
  {
    key: 'notifications',
    label: 'Notificações',
    description: 'Alertas em tempo real de chamados, prazos e menções',
    category: 'Atendimento',
    items: [
      {
        key: 'notifications_central',
        label: 'Central de Notificações',
        description: 'Visualização e gestão do histórico de notificações',
        path: '/notifications',
      },
    ],
  },

  // Operações & Gestão
  {
    key: 'clients',
    label: 'Clientes & Contratos',
    description: 'Empresas clientes, contratos de suporte, horas e franquias',
    category: 'Operações & Gestão',
    items: [
      {
        key: 'clients_cadastro',
        label: 'Cadastro de Clientes',
        description: 'Lista, criação e edição de empresas e filiais',
        path: '/clients',
      },
      {
        key: 'clients_import',
        label: 'Importação de Colaboradores',
        description: 'Importação em massa de colaboradores e contatos via planilha',
        path: '/clients',
      },
      {
        key: 'clients_collaborator_portal',
        label: 'Portal do Colaborador',
        description:
          'CRUD dos acessos ao Portal do Colaborador no cadastro do cliente (criar, editar, ativar/desativar e excluir colaboradores)',
        path: '/clients',
      },
      {
        key: 'clients_contrato',
        label: 'Gestão de Contratos',
        description: 'Contratos vigentes, franquias de horas e regras',
        path: '/contracts',
      },
      {
        key: 'clients_status_toggle',
        label: 'Ativar/Inativar Clientes e Contratos',
        description:
          'Permite alternar o status Ativo/Inativo de clientes e contratos. Cliente inativo deixa de aparecer nas listas de seleção e no Comparativo de Horas; contrato inativado tem suas horas contratadas retiradas do total a consumir',
        path: '/clients',
      },
      {
        key: 'clients_delete',
        label: 'Excluir Clientes',
        description:
          'Permite excluir definitivamente um cliente e todos os seus registros vinculados. Antes da exclusão, o sistema baixa automaticamente uma planilha XLSX com chamados, equipamentos e horas por mês',
        path: '/clients',
      },
      {
        key: 'contracts_delete',
        label: 'Excluir Contratos',
        description:
          'Permite excluir definitivamente um contrato. Bloqueado quando o contrato tem chamados ou períodos de horas vinculados — nesses casos, inative o contrato',
        path: '/contracts',
      },
      {
        key: 'clients_horas',
        label: 'Horas Clientes',
        description: 'Histórico e conciliação de horas consumidas',
        path: '/horas-clientes',
      },
      {
        key: 'clients_consumo',
        label: 'Consumo de Contratos',
        description: 'Painel de consumo percentual e alertas de franquia',
        path: '/contracts/consumption',
      },
      {
        key: 'clients_dashboard',
        label: 'Dashboard de Contratos',
        description: 'Visão agregada de faturamento e horas contratadas',
        path: '/contracts/dashboard',
      },
    ],
  },
  {
    key: 'cmdb',
    label: 'CMDB (Ativos & Configuração)',
    description: 'Equipamentos, topologia de rede e itens de configuração',
    category: 'Operações & Gestão',
    items: [
      {
        key: 'cmdb_assets',
        label: 'Ativos de TI',
        description: 'Inventário de hardware, estações e servidores',
        path: '/cmdb/assets',
      },
      {
        key: 'cmdb_items',
        label: 'Itens de Configuração',
        description: 'Relações lógicas, serviços e itens de infraestrutura',
        path: '/cmdb/configuration-items',
      },
      {
        key: 'cmdb_maintenance_history',
        label: 'Histórico de Manutenção de Ativos',
        description:
          'Consulta aos atendimentos técnicos e chamados vinculados aos ativos e itens de configuração',
        path: '/portal?tab=assets',
      },
      {
        key: 'cmdb_import',
        label: 'Importação de Ativos',
        description: 'Carga em lote de ativos via planilhas e inventário',
        path: '/cmdb/import',
      },
      {
        key: 'cmdb_types',
        label: 'Tipos de Ativo',
        description: 'Configuração de tipos e atributos customizados',
        path: '/cmdb/types',
      },
    ],
  },
  {
    key: 'vault',
    label: 'Cofre de Senhas',
    description: 'Armazenamento criptografado de credenciais de clientes e equipamentos',
    category: 'Operações & Gestão',
    items: [
      {
        key: 'vault_cofre',
        label: 'Acesso ao Cofre',
        description: 'Consulta, cópia e gestão de credenciais seguras',
        path: '/vault',
      },
    ],
  },
  {
    key: 'changes',
    label: 'Gestão de Mudanças (RDM)',
    description: 'Requisições de mudança, comitê CAB e planejamento de risco',
    category: 'Operações & Gestão',
    items: [
      {
        key: 'changes_dashboard',
        label: 'Dashboard de Mudanças',
        description: 'Visão geral de RDMs planejadas, em execução e concluídas',
        path: '/changes',
      },
      {
        key: 'changes_list',
        label: 'Lista de Mudanças',
        description: 'Listagem e detalhamento de todas as RDMs',
        path: '/changes/list',
      },
      {
        key: 'changes_my',
        label: 'Minhas Mudanças',
        description: 'Mudanças atribuídas ou solicitadas pelo usuário',
        path: '/changes/my',
      },
      {
        key: 'changes_pending',
        label: 'Mudanças Pendentes de Aprovação',
        description: 'Fila de avaliação para membros do comitê',
        path: '/changes/pending',
      },
      {
        key: 'changes_calendar',
        label: 'Calendário de Mudanças',
        description: 'Janelas de manutenção e conflitos de cronograma',
        path: '/changes/calendar',
      },
      {
        key: 'changes_committee',
        label: 'Comitê de Mudanças (CAB)',
        description: 'Configuração dos comitês e regras de votação',
        path: '/changes/committee',
      },
      {
        key: 'changes_committee_vote',
        label: 'Votar em Comitê Interno',
        description:
          'Permite registrar voto (aprovar/recusar) como membro do comitê interno de mudanças da empresa',
        path: '/changes/pending',
      },
      {
        key: 'changes_types',
        label: 'Tipos de Mudança',
        description: 'Classificação de risco e regras de aprovação',
        path: '/changes/types',
      },
      {
        key: 'changes_templates',
        label: 'Modelos de Mudança Padrão',
        description:
          'Procedimentos e checklists pré-aprovados, com SLA de execução (em minutos) e atividade de referência REF_XX de cada item do catálogo',
        path: '/changes/templates',
      },
      {
        key: 'changes_normal_templates',
        label: 'Catálogo de Mudança Normal',
        description:
          'Catálogo de mudanças normal — itens que seguem o fluxo regular de avaliação — com SLA, atividade de referência REF_XX, procedimentos e defaults',
        path: '/changes/normal-templates',
      },
      {
        key: 'changes_reports',
        label: 'Relatórios de Mudança',
        description: 'Taxa de sucesso e histórico de rollbacks',
        path: '/changes/reports',
      },
      {
        key: 'changes_settings',
        label: 'Configurações de Mudança',
        description: 'Prazos de votação e regras de escalonamento',
        path: '/changes/settings',
      },
    ],
  },
  {
    key: 'problems',
    label: 'Gestão de Problemas',
    description: 'Investigação de causas-raiz, erros conhecidos e planos definitivos',
    category: 'Operações & Gestão',
    items: [
      {
        key: 'problems_dashboard',
        label: 'Dashboard de Problemas',
        description: 'Visão executiva de problemas abertos e reincidentes',
        path: '/problems',
      },
      {
        key: 'problems_list',
        label: 'Lista de Problemas',
        description: 'Listagem completa de registros de problemas',
        path: '/problems/list',
      },
      {
        key: 'problems_new',
        label: 'Novo Problema',
        description: 'Abertura e registro de novo problema',
        path: '/problems/new',
      },
      {
        key: 'problems_my',
        label: 'Meus Problemas',
        description: 'Problemas sob responsabilidade do usuário',
        path: '/problems/my',
      },
      {
        key: 'problems_investigation',
        label: 'Problemas em Investigação',
        description: 'Casos com hipóteses e análises ativas',
        path: '/problems/investigation',
      },
      {
        key: 'problems_effectiveness',
        label: 'Análise de Efetividade',
        description: 'Avaliação pós-implantação de soluções',
        path: '/problems/effectiveness',
      },
      {
        key: 'problems_pending',
        label: 'Problemas Pendentes',
        description: 'Aguardando validação ou decisão técnica',
        path: '/problems/pending',
      },
      {
        key: 'problems_closed',
        label: 'Problemas Encerrados',
        description: 'Histórico de problemas finalizados',
        path: '/problems/closed',
      },
      {
        key: 'problems_known_errors',
        label: 'Base de Erros Conhecidos (KEDB)',
        description: 'Soluções de contorno catalogadas para a operação',
        path: '/problems/known-errors',
      },
      {
        key: 'problems_reports',
        label: 'Relatórios de Problemas',
        description: 'Indicadores de causa-raiz e tempo de resolução',
        path: '/problems/reports',
      },
      {
        key: 'problems_settings',
        label: 'Configurações de Problemas',
        description: 'Prazos de efetividade e parâmetros',
        path: '/problems/settings',
      },
    ],
  },
  {
    key: 'visits',
    label: 'Agendas & Visitas Técnicas',
    description: 'Roteirização, agendamento de técnicos em campo e ordens de serviço',
    category: 'Operações & Gestão',
    items: [
      {
        key: 'visits_satisfaction',
        label: 'Pesquisa de Satisfação',
        description: 'Resultados de NPS e avaliação de visitas',
        path: '/satisfaction',
      },
      {
        key: 'visits_n2_dashboard',
        label: 'Gestão de Visitas N2 - Dashboard',
        description: 'Controle gerencial de atendimentos N2 presenciais',
        path: '/visitas-n2/dashboard',
      },
      {
        key: 'visits_n2_calendar',
        label: 'Gestão de Visitas N2 - Calendário',
        description: 'Grade visual de visitas técnicas agendadas',
        path: '/visitas-n2/calendar',
      },
      {
        key: 'visits_n2_list',
        label: 'Gestão de Visitas N2 - Lista',
        description: 'Tabela completa de visitas N2',
        path: '/visitas-n2/list',
      },
      {
        key: 'visits_n2_new',
        label: 'Gestão de Visitas N2 - Nova Visita',
        description: 'Agendamento de ordem de serviço presencial',
        path: '/visitas-n2/new',
      },
      {
        key: 'visits_n2_my',
        label: 'Gestão de Visitas N2 - Minhas Visitas',
        description: 'Visitas atribuídas ao técnico logado',
        path: '/visitas-n2/my',
      },
      {
        key: 'visits_n2_expenses',
        label: 'Gestão de Visitas N2 - Despesas',
        description: 'Lançamento de reembolsos, combustível e pedágios',
        path: '/visitas-n2/expenses',
      },
      {
        key: 'visits_n2_service_orders',
        label: 'Gestão de Visitas N2 - Ordens de Serviço',
        description: 'Documentos e PDFs de conclusão de visita',
        path: '/visitas-n2/service-orders',
      },
      {
        key: 'visits_n2_signatures',
        label: 'Gestão de Visitas N2 - Assinaturas',
        description: 'Assinaturas digitais de clientes na entrega',
        path: '/visitas-n2/signatures',
      },
      {
        key: 'visits_n2_checklists',
        label: 'Gestão de Visitas N2 - Checklists',
        description: 'Roteiros de checagem técnica obrigatória',
        path: '/visitas-n2/checklists',
      },
      {
        key: 'visits_n2_recurring',
        label: 'Gestão de Visitas N2 - Visitas Recorrentes',
        description: 'Visitas preventivas com periodicidade automática',
        path: '/visitas-n2/recurring',
      },
      {
        key: 'visits_n2_availability',
        label: 'Gestão de Visitas N2 - Disponibilidade',
        description: 'Escalas de plantão e folgas de técnicos',
        path: '/visitas-n2/availability',
      },
      {
        key: 'visits_n2_km_rates',
        label: 'Gestão de Visitas N2 - Taxas de KM',
        description: 'Valores de quilometragem por veículo e contrato',
        path: '/visitas-n2/km-rates',
      },
      {
        key: 'visits_n2_reports',
        label: 'Gestão de Visitas N2 - Relatórios',
        description: 'Relatórios de visitas, horas e custos de campo',
        path: '/visitas-n2/reports',
      },
    ],
  },
  {
    key: 'knowledge',
    label: 'Base de Conhecimento',
    description: 'Artigos técnicos, procedimentos de suporte, geração e cura com IA',
    category: 'Operações & Gestão',
    items: [
      {
        key: 'knowledge_base',
        label: 'Artigos da Base de Conhecimento',
        description: 'Consulta, criação e edição de artigos técnicos',
        path: '/knowledge-base',
      },
      {
        key: 'knowledge_drafts',
        label: 'Geração de Artigos por IA (Rascunhos)',
        description:
          'Geração e revisão de rascunhos criados por IA a partir de notas de encerramento de técnicos seniores',
        path: '/knowledge-base?tab=drafts',
      },
      {
        key: 'knowledge_curation',
        label: 'Cura e Atualização de Artigos (IA)',
        description:
          'Monitoramento algorítmico e sugestões de IA para artigos desatualizados, incompletos ou ineficazes',
        path: '/knowledge-base?tab=curation',
      },
      {
        key: 'knowledge_sources',
        label: 'Fontes de Aprendizado da KB (IA)',
        description:
          'Upload de PDFs e fontes aprendidas no fechamento de chamados que alimentam as sugestões cirúrgicas da IA',
        path: '/knowledge-base?tab=sources',
      },
    ],
  },
  {
    key: 'projects',
    label: 'Gestão de Projetos',
    description:
      'Projetos em Cascata, Ágil/Scrum e Lean com delegação de atividades, horas e chamados integrados',
    category: 'Operações & Gestão',
    items: [
      {
        key: 'projects_list',
        label: 'Painel e Lista de Projetos',
        description: 'Visualização geral dos projetos em andamento, concluídos e arquivados',
        path: '/projetos',
        defaultGranted: true,
        defaultLevel: 'view',
      },
      {
        key: 'projects_create',
        label: 'Criar e Editar Projetos',
        description: 'Cadastro de novos projetos, definição de metodologia, datas e equipe',
        path: '/projetos/novo',
        defaultGranted: true,
        defaultLevel: 'edit',
      },
      {
        key: 'projects_manage',
        label: 'Gestão de Atividades, Sprints e Horas',
        description:
          'Criação de sprints, tarefas, geração de chamados e lançamento de horas do projeto',
        path: '/projetos/:id',
        defaultGranted: true,
        defaultLevel: 'configure',
      },
      {
        key: 'projects_deadlines_notifications',
        label: 'Notificações de Prazo de Projetos',
        description:
          'Recebe avisos no sino de prazo próximo, vencendo hoje e vencido de projetos e atividades (configuração do agente em Configurações)',
        path: '/settings?tab=project-deadlines',
        defaultGranted: true,
        defaultLevel: 'configure',
      },
    ],
  },

  {
    key: 'suggestions',
    label: 'Sugestões',
    description:
      'Área colaborativa onde operadores enviam sugestões, acompanham a avaliação da gestão e a janela de implantação',
    category: 'Operações & Gestão',
    items: [
      {
        key: 'suggestions_gerenciar',
        label: 'Gerenciar Sugestões',
        description:
          'Fila de gestão em modo de chamado: responder ao autor, aceitar/negar com motivo e vincular janela de mudança programada',
        path: '/suggestions',
      },
      {
        key: 'suggestions_enviar',
        label: 'Enviar e Visualizar Sugestões',
        description: 'Enviar sugestões, ver o feed da equipe e acompanhar o status das próprias',
        path: '/suggestions',
        defaultGranted: true,
        defaultLevel: 'edit',
      },
    ],
  },

  {
    key: 'laudos',
    label: 'Laudos Fotográficos',
    description:
      'Laudo fotográfico de visitas preventivas: checklist por ambiente do cliente, fotos antes/depois e assinatura de quem acompanhou',
    category: 'Operações & Gestão',
    items: [
      {
        key: 'laudos_gerenciar',
        label: 'Gerenciar Laudos e Checklists',
        description:
          'Criar e editar templates de checklist por cliente/ambiente, ver todos os laudos e finalizar com assinatura',
        path: '/laudos',
      },
      {
        key: 'laudos_enviar',
        label: 'Executar Laudos Fotográficos',
        description:
          'Criar laudo de visita preventiva, executar checklist por ambiente, anexar fotos antes/depois e coletar assinatura',
        path: '/laudos',
        defaultGranted: true,
        defaultLevel: 'edit',
      },
    ],
  },

  {
    key: 'inventory',
    label: 'Inventário de Aparelhos',
    description:
      'Aparelhos de celular e câmera utilizados pela equipe de campo na execução de laudos fotográficos',
    category: 'Operações & Gestão',
    items: [
      {
        key: 'inventario_gerenciar',
        label: 'Gerenciar Inventário de Aparelhos',
        description:
          'Cadastrar, editar e desativar aparelhos de celular e câmera do inventário de campo',
        path: '/inventario',
      },
      {
        key: 'inventario_consultar',
        label: 'Consultar Inventário de Aparelhos',
        description:
          'Visualizar a lista de aparelhos de celular e câmera do inventário de campo (sem gerenciar)',
        path: '/inventario',
        defaultGranted: true,
        defaultLevel: 'view',
      },
    ],
  },

  {
    key: 'portais',
    label: 'Portais',
    description: 'Portal do Colaborador e visualização de portais por administradores',
    category: 'Administração',
    items: [
      {
        key: 'portal_preview_view',
        label: 'Ver Portal do Colaborador como o Colaborador',
        description:
          'Visualizar o Portal do Colaborador de um colaborador específico em modo leitura, sem as credenciais dele (a partir da lista de acessos do portal, no cadastro do cliente)',
        path: '/clients',
        defaultGranted: true,
      },
    ],
  },

  {
    key: 'help',
    label: 'Ajuda',
    description: 'Central de Ajuda com manual de utilização por módulo e busca',
    category: 'Operações & Gestão',
    items: [
      {
        key: 'help_central',
        label: 'Central de Ajuda',
        description:
          'Manual de utilização do sistema por módulo (chamados, laudos, sugestões, horas, SLA) com busca',
        path: '/ajuda',
        defaultGranted: true,
        defaultLevel: 'view',
      },
    ],
  },

  // Relatórios & Qualidade
  {
    key: 'reports',
    label: 'Relatórios',
    description: 'Relatórios gerenciais, extrações, auditorias e SLAs individuais',
    category: 'Relatórios & Qualidade',
    items: [
      {
        key: 'rep_implemented_features',
        label: 'Funcionalidades Implantadas',
        description: 'Inventário executivo de entregas e recursos do sistema',
        path: '/reports/implemented-features',
      },
      {
        key: 'rep_alert_audit',
        label: 'Auditoria de Alertas',
        description: 'Engajamento de operadores com alertas e SLAs',
        path: '/reports/alert-audit',
      },
      {
        key: 'rep_recurrent_activities',
        label: 'Atividades Recorrentes',
        description: 'Volume histórico por subatividade e demanda',
        path: '/recurrent-activities',
      },
      {
        key: 'rep_monthly_client',
        label: 'Relatório Mensal do Cliente',
        description: 'Relatório gerencial consolidado ABNT para clientes',
        path: '/reports/monthly-client',
      },
      {
        key: 'rep_client_extraction',
        label: 'Extração de Clientes',
        description: 'Extração flexível de colunas cadastrais e contratos',
        path: '/reports/clients',
      },
      {
        key: 'rep_operator_hours',
        label: 'Relatório de Horas por Operador',
        description:
          'Horas trabalhadas (play/pause) e acompanhamento (logs) por operador e período',
        path: '/reports/operator-hours',
      },
      {
        key: 'rep_tickets',
        label: 'Relatório de Chamados',
        description:
          'Chamados linha a linha com Ticket, Cliente, Filial, Setor, Datas, Atividade, Status, Horas de Acompanhamento, Ativo, Operador e Solução',
        path: '/reports/tickets',
      },
      {
        key: 'rep_approvals_report',
        label: 'Relatório de Aprovações',
        description:
          'Chamados aprovados e reprovados com data da decisão, motivo, solicitante, aprovador e empresa — filtros por período e empresa, exportação XLSX e PDF',
        path: '/reports/approvals',
      },
      {
        key: 'rep_ticket_interactions',
        label: 'Relatório de Interações nos Chamados',
        description:
          'Logs de acompanhamento linha a linha com tempo lançado em cada interação para auditoria e controle',
        path: '/reports/ticket-interactions',
      },
      {
        key: 'rep_worked_hours',
        label: 'Relatório de Interações Horas Trabalhadas',
        description:
          'Tempo de trabalho efetivo apurado via play/pause do cronômetro por chamado linha a linha',
        path: '/reports/worked-hours',
      },
      {
        key: 'rep_assets',
        label: 'Relatório de Ativos',
        description:
          'Inventário completo e detalhado de ativos/CMDB com filtros de Empresa, Filial e Setor e todos os campos cadastrais',
        path: '/reports/assets',
      },
      {
        key: 'rep_asset_automation_logs',
        label: 'Auditoria de Automações de Ativos',
        description:
          'Histórico e auditoria de ações de exclusão de usuários e equipamentos, mudanças automáticas de status e cancelamentos',
        path: '/reports/asset-automations',
      },
      {
        key: 'rep_zabbix_report',
        label: 'Relatório de Chamados Zabbix',
        description:
          'Apuração dos chamados abertos pela integração Zabbix (source = Zabbix): totais, prioridade, fila/categoria, hosts mais afetados, top triggers e taxa de dedupe/abertura automática',
        path: '/reports/zabbix',
      },
      {
        key: 'rep_changes_report',
        label: 'Relatório de Mudanças',
        description:
          'Catálogos de mudança padrão e normal com SLA e atividade de referência (REF_XX) de cada item, totais e RDMs registradas no período — exportação PDF ABNT',
        path: '/reports/changes',
      },
      {
        key: 'rep_deleted_hours',
        label: 'Total de Horas Excluídas',
        description:
          'Somatório das horas de trabalho e de log vinculadas a chamados excluídos, com período, por mês e por quem excluiu — não entram nos relatórios de horas vigentes',
        path: '/reports/horas-excluidas',
      },
      {
        key: 'rep_changed_hours',
        label: 'Total de Horas Alteradas',
        description:
          'Medida de retrabalho: horas lançadas que foram editadas depois do lançamento, com valor antigo→novo, quem editou e quando',
        path: '/reports/horas-alteradas',
      },
      {
        key: 'rep_hours_comparison',
        label: 'Comparativo de Horas',
        description:
          'Comparativo por cliente de horas contratadas (contratos) × utilizadas (chamados) nos últimos 12 meses, com saldo mensal e destaque de saldo negativo',
        path: '/reports/comparativo-horas',
      },
      {
        key: 'period_closing_manage',
        label: 'Fechamento de Período — Disparar & Gerenciar',
        description:
          'Dispara o fechamento de um período (data de corte), consulta o relatório consolidado por operador e reabre períodos ainda não aceitos pela qualidade',
        path: '/reports/fechamento-periodo',
      },
      {
        key: 'period_closing_approve',
        label: 'Fechamento de Período — Aceite da Qualidade',
        description:
          'Analisa e dá (ou retira) o aceite por operador no fechamento de período; após o aceite do período, o relatório final é publicado no Portal Colaborador',
        path: '/reports/fechamento-periodo',
      },
      {
        key: 'period_closing_report',
        label: 'Fechamento de Período — Consultar Relatório',
        description:
          'Consulta o relatório consolidado do fechamento de período por operador (horas trabalhadas, horas de log, horas em projetos, comparativo com o período anterior e correções da qualidade)',
        path: '/reports/fechamento-periodo',
      },
    ],
  },

  // Administração
  {
    key: 'admin',
    label: 'Administração de Usuários e Perfis',
    description: 'Gestão de operadores e matriz de permissões de acesso',
    category: 'Administração',
    items: [
      {
        key: 'admin_operators',
        label: 'Operadores',
        description: 'Gestão da equipe de atendimento, horários e fotos',
        path: '/operators',
      },
      {
        key: 'admin_profiles',
        label: 'Perfis de Acesso',
        description: 'Matriz de permissões granulares por perfil',
        path: '/profiles',
      },
      {
        key: 'admin_operator_allocations',
        label: 'Alocação de Operadores',
        description:
          'Alocação presencial de operadores em clientes (sede/filiais): exclusiva/permanente ou por período com recorrência de dias, semanas e meses',
        path: '/admin/operador-allocation',
      },
      {
        key: 'admin_supervisor_teams',
        label: 'Equipes de Supervisores',
        description:
          'Gerenciar quais supervisores (gestores) acompanham quais equipes: vínculo supervisor ↔ fila usado nas notificações de alocação de operadores',
        path: '/queues',
      },
      {
        key: 'admin_operator_teams',
        label: 'Equipes dos Operadores',
        description:
          'Vincular um operador a múltiplas equipes (filas): chamados de todas as equipes vinculadas aparecem na fila/captura e podem ser atribuídos a ele',
        path: '/operators',
      },
    ],
  },
  {
    key: 'integracoes',
    label: 'Integrações',
    description: 'Acesso às integrações do sistema com ferramentas externas',
    category: 'Administração',
    items: [
      {
        key: 'integrations_view',
        label: 'Configuração de integração',
        description: 'Acessar a tela de configuração das integrações do sistema',
        path: '/integracoes',
        defaultGranted: true,
      },
      {
        key: 'integrations_nexus_config',
        label: 'Configurar URL do Sistema Nexus',
        description:
          'Editar o endereço do Sistema Nexus usado na tela /integracoes (iframe e nova aba)',
        defaultGranted: false,
      },
      {
        key: 'integrations_visitas_config',
        label: 'Configurar URL da Gestão Visitas Técnicas N2',
        description:
          'Editar o endereço do sistema Gestão Visitas Técnicas N2 usado na tela /integracoes (iframe e nova aba)',
        defaultGranted: false,
      },
    ],
  },
  {
    key: 'settings',
    label: 'Configurações do Sistema',
    description: 'Parâmetros globais, automações, e-mail IMAP, filas e segurança',
    category: 'Administração',
    items: [
      {
        key: 'settings_email',
        label: 'Caixa de E-mail & IMAP',
        description: 'Ingestão automática de tickets e testes SMTP/Graph',
        path: '/settings?tab=email',
      },
      {
        key: 'settings_sla',
        label: 'Configurações de SLA',
        description: 'Tempos de aviso e alertas de resposta/solução',
        path: '/settings/sla',
      },
      {
        key: 'sla_due_alert_config',
        label: 'Alerta de SLA prestes a vencer',
        description:
          'Configurar o alerta de SLA prestes a vencer: ligar/desligar, limiar de antecedência (minutos), canais in-app e e-mail, e intervalo de verificação',
        path: '/settings/sla',
      },
      {
        key: 'settings_automations',
        label: 'Central de Automações',
        description: 'Workflows visuais e regras automáticas de triagem',
        path: '/automations',
      },
      {
        key: 'settings_queues',
        label: 'Filas de Atendimento',
        description: 'Distribuição e filas por nível e especialidade',
        path: '/queues',
      },
      {
        key: 'settings_blocking',
        label: 'Bloqueio de Clientes',
        description: 'Bloqueios contratuais e suspensão de canais',
        path: '/blocking',
      },
      {
        key: 'settings_notifications',
        label: 'Parâmetros de Notificações',
        description: 'Alertas sonoros, voz e frequência',
        path: '/notifications',
      },
      {
        key: 'settings_design',
        label: 'Design & Cores',
        description: 'Personalização visual, logotipo e temas',
        path: '/settings?tab=design',
      },
      {
        key: 'settings_portal',
        label: 'Portal do Cliente (Gestão e Parâmetros)',
        description: 'Configuração visual e regras de acesso do portal público',
        path: '/settings?tab=portal',
      },
      {
        key: 'settings_portal_triage',
        label: 'Triagem Automática por IA (Portal)',
        description:
          'Configurações do agente de IA que lê a descrição do chamado e categoriza/distribui automaticamente para a equipe do catálogo',
        path: '/settings?tab=portal_triage',
      },
      {
        key: 'settings_client_notif',
        label: 'Notificações de Clientes',
        description: 'E-mails automáticos de abertura e resolução para solicitantes',
        path: '/settings?tab=client_notif',
      },
      {
        key: 'settings_security',
        label: 'Segurança & Sessão',
        description: 'Tempo de expiração de sessão e bloqueio de força bruta',
        path: '/settings?tab=security',
      },
      {
        key: 'settings_ticket_templates',
        label: 'Modelos de Chamados',
        description: 'Configuração de modelos de chamados padronizados',
        path: '/settings/ticket-templates',
      },
      {
        key: 'settings_aitsm_console',
        label: 'Console AITSM (Protótipo)',
        description: 'Console interativo com agente e protótipo de IA',
        path: '/console-aitsm.html',
      },
      {
        key: 'settings_general',
        label: 'Configurações Gerais',
        description: 'Preferências gerais e perfil do usuário logado',
        path: '/settings',
      },
      {
        key: 'settings_ai_reply',
        label: 'Configurações de IA (Chamados)',
        description:
          'Gestão dos modos do Agente Nativo de IA: sugestão de rascunhos, resposta automática ou ambos',
        path: '/settings?tab=ai_reply',
      },
      {
        key: 'settings_hours_exhaustion_alert',
        label: 'Alerta Preventivo de Estouro de Horas',
        description:
          'Alerta preventivo de consumo de horas por nível do contrato (padrões 80%/95%): notificação in-app e e-mail quando o consumo cruza os limiares configurados — Backoffice soma ao Nível 1; limiares em Configurações > Distribuição Automática e alertas na Central de Alertas',
        path: '/settings?tab=auto_assign',
      },
      {
        key: 'settings_consumption_agent',
        label: 'Agente de Consumo de Clientes',
        description:
          'Monitoramento preditivo do consumo médio de horas dos clientes e notificações automáticas para qualidade e gestores',
        path: '/settings?tab=consumption_agent',
      },
      {
        key: 'settings_auto_assign',
        label: 'Agente de Distribuição Automática',
        description:
          'Configurações e regras do agente inteligente de distribuição de chamados por disponibilidade, menor carga e líder',
        path: '/settings?tab=auto_assign',
      },
      {
        key: 'settings_escalation_timeout',
        label: 'Tempo para Escalonamento Automático',
        description:
          'Configurar em minutos após quanto tempo sem responsável um chamado é escalonado automaticamente (padrão 30 minutos)',
        path: '/settings?tab=auto_assign',
      },
      {
        key: 'settings_backoffice_exhaustion_alert',
        label: 'Alerta Backoffice x Nível 1',
        description:
          'Configurar o alerta disparado quando o consumo ou a alocação de horas da fila Backoffice (subárea do Nível 1) ultrapassa a franquia de horas do Nível 1 do contrato',
        path: '/settings?tab=backoffice_alert',
      },
      {
        key: 'settings_period_closing_time',
        label: 'Horário do Fechamento de Período Automático',
        description:
          'Configurar o horário (em UTC, HH:MM) em que o sistema inicia automaticamente o Fechamento de Período do mês anterior, entre os dias 1 e 3 de cada mês (padrão 06:30 UTC = 03:30 em Brasília)',
        path: '/settings?tab=period_closing',
      },
      {
        key: 'settings_prtg_monitoring',
        label: 'Monitoramento & PRTG',
        description:
          'Integração com PRTG Network Monitor para abertura automática de chamados, deduplicação de alertas e auto-resolução',
        path: '/settings?tab=prtg',
      },
      {
        key: 'settings_zabbix_integration',
        label: 'Integração Zabbix',
        description:
          'Integração com Zabbix para abertura automática de chamados via webhook, deduplicação de alertas por host + trigger e acompanhamento de eventos resolved',
        path: '/settings?tab=zabbix',
      },
      {
        key: 'settings_company_profile',
        label: 'Empresa Operadora (SLA por Expediente)',
        description:
          'Cadastro da empresa que usa o Lógos AITSM (razão social, CNPJ, contato, endereço, horário de funcionamento e feriados) usado na contabilidade do SLA',
        path: '/settings?tab=operator_company',
      },
      {
        key: 'settings_team_ticket_notify',
        label: 'Notificação por Equipe no Chamado',
        description:
          'Configurar o alerta que notifica os operadores da equipe/fila do chamado (multi-equipe) quando um chamado é aberto direcionado à equipe ou reatribuído para outra — sino e e-mail, gerido na Central de Alertas',
        path: '/settings?tab=email_alerts',
      },
      {
        key: 'settings_email_alerts',
        label: 'Central de Alertas por E-mail',
        description:
          'Gerenciar ativação individual de alertas por e-mail, anti-duplicidade e editor de templates com a marca Lógos AITSM',
        path: '/settings?tab=email_alerts',
      },
      {
        key: 'settings_email_alert_templates',
        label: 'Templates Dinâmicos de Alerta',
        description:
          'Personalizar assunto, corpo e variáveis dinâmicas por tipo de alerta com preview ao vivo e layouts Lógos AITSM',
        path: '/settings?tab=email_alerts#templates',
      },
      {
        key: 'settings_whatsapp_notifications',
        label: 'Notificações por WhatsApp',
        description:
          'Gerenciar o canal de notificações por WhatsApp: ativar/desativar o canal, escolher eventos notificáveis (criação, captura, SLA, pausa, aprovação) e editar os templates das mensagens',
        path: '/settings?tab=whatsapp_notifications',
        defaultGranted: false,
      },
      {
        key: 'global_search_view',
        label: 'Busca Global (Ctrl+K)',
        description:
          'Usar a busca global no cabeçalho do sistema (Ctrl+K) para localizar chamados, clientes, ativos, contratos, operadores, artigos da KB, problemas e mudanças',
      },
      {
        key: 'settings_audit_log',
        label: 'Log de Auditoria',
        description:
          'Visualizar o log de tudo que acontece no sistema (operador, automação, agente ou sistema) e configurar o que é registrado e a retenção',
        path: '/settings?tab=audit_log',
        defaultGranted: false,
      },
    ],
  },
]

// Chaves do item de visualização de portais (módulo 'portais' /
// portal_preview_view) — consumidas pelo botão "Ver portal" do
// CollaboratorPortalSection e reexportadas por src/types/profiles.ts.
export const PORTAL_PREVIEW_MODULE_KEY = 'portais'
export const PORTAL_PREVIEW_ITEM_KEY = 'portal_preview_view'

// Array mutável compartilhado em tempo de execução
export const GRANULAR_SYSTEM_MODULES: GranularModuleDefinition[] = JSON.parse(
  JSON.stringify(BASE_SYSTEM_MODULES),
)

/**
 * Registra ou atualiza uma funcionalidade no catálogo de permissões dinamicamente.
 * Pode ser chamado em tempo de execução por qualquer página, aba ou subcomponente.
 */
export function registerFeature(feature: FeatureDefinition): void {
  const modKey = feature.moduleKey as ModuleKey
  let mod = GRANULAR_SYSTEM_MODULES.find((m) => m.key === modKey)

  if (!mod) {
    mod = {
      key: modKey,
      label: (feature.category || 'Módulo') + ` - ${modKey}`,
      description: `Módulo do sistema: ${modKey}`,
      category: feature.category || 'Administração',
      items: [],
    }
    GRANULAR_SYSTEM_MODULES.push(mod)
  }

  const existingItemIndex = mod.items.findIndex(
    (i) => i.key === feature.itemKey || (feature.path && i.path === feature.path),
  )

  const itemPayload: GranularPermissionItem = {
    key: feature.itemKey,
    label: feature.label,
    description: feature.description || `Acesso à funcionalidade ${feature.label}`,
    path: feature.path,
    defaultGranted: feature.defaultGranted ?? true,
  }

  if (existingItemIndex >= 0) {
    mod.items[existingItemIndex] = {
      ...mod.items[existingItemIndex],
      ...itemPayload,
    }
  } else {
    mod.items.push(itemPayload)
  }
}

/**
 * Converte um caminho (rota/URL) em uma chave de item padronizada única.
 */
function pathToKey(moduleKey: string, path: string, label: string): string {
  const clean = path
    .replace(/[?&=]/g, '_')
    .replace(/[^a-zA-Z0-9_]/g, '')
    .toLowerCase()
    .replace(/^_+|_+$/g, '')
  if (clean) return clean
  const cleanLabel = label
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '_')
  return `${moduleKey}_${cleanLabel}`
}

/**
 * AUTO-REGISTRO DE ITENS DE MENU:
 * Percorre qualquer lista de itens de menu (ex: chamadosSubmenuItems, configuracoesSubmenuItems)
 * e garante que todos os itens estejam registrados no catálogo de permissões com sua rota e chave.
 *
 * Ao adicionar uma nova rota/item no Layout.tsx, essa função a registra automaticamente na matriz!
 */
export function autoRegisterMenuItems(
  moduleKey: ModuleKey | string,
  category: 'Atendimento' | 'Operações & Gestão' | 'Relatórios & Qualidade' | 'Administração',
  items: Array<{
    label: string
    path: string
    description?: string
  }>,
): void {
  if (!items || !Array.isArray(items)) return

  items.forEach((item) => {
    if (!item.path) return

    // Verificar se já existe algum item registrado com este exato path
    let found = false
    for (const m of GRANULAR_SYSTEM_MODULES) {
      if (m.items.some((i) => i.path === item.path)) {
        found = true
        break
      }
    }

    if (!found) {
      const generatedKey = pathToKey(String(moduleKey), item.path, item.label)
      registerFeature({
        moduleKey: moduleKey as ModuleKey,
        itemKey: generatedKey,
        label: item.label,
        description: item.description || `Acesso à tela ${item.label} (${item.path})`,
        path: item.path,
        category,
        defaultGranted: true,
      })
    }
  })
}

/**
 * Retorna todos os módulos e seus itens em tempo real.
 */
export function getGranularSystemModules(): GranularModuleDefinition[] {
  return GRANULAR_SYSTEM_MODULES
}

/**
 * ACESSO POR MÓDULO:
 * Chave de item reservada usada em profile_permissions para ligar/desligar o
 * acesso INTEIRO a um módulo do sistema. Ex.: "tickets.__module" com granted=false
 * esconde o módulo Chamados no menu (desktop e mobile), nega a rota no guard e
 * bloqueia todos os itens granulares daquele módulo.
 * Ausência do registro = módulo liberado (comportamento padrão, não tranca ninguém).
 * Perfis admin ignoram esta camada (acesso total sempre).
 */
export const MODULE_ACCESS_ITEM_KEY = '__module'

export function moduleAccessFullKey(moduleKey: string): string {
  return `${moduleKey}.${MODULE_ACCESS_ITEM_KEY}`
}
