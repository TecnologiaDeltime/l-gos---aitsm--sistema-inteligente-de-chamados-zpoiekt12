export const KANBAN_COLUMNS = [
  'Pendente Captura',
  'Novo',
  'Em Triagem',
  'Aguardando Atribuição',
  'Atribuído',
  'Pendente',
  'Em Atendimento',
  'Aguardando Cliente',
  'Aguardando Aprovação',
  'Aguardando Terceiro',
  'Agendado',
  'Escalonado',
  'Resolvido',
  'Aguardando Validação',
  'Encerrado',
  'Cancelado',
  'Reprovado',
  'Reaberto',
] as const

export const SLA_DOT_COLORS: Record<string, string> = {
  'Dentro do Prazo': 'bg-emerald-500',
  Atenção: 'bg-amber-500',
  Risco: 'bg-orange-500',
  Crítico: 'bg-red-500',
  Violado: 'bg-red-600',
  Pausado: 'bg-amber-400',
}

/**
 * Sistema de cores do Kanban por coluna (pedido do usuário):
 * Novo = Marrom, Em Atendimento = Verde, Aguardando Aprovação = Amarelo,
 * Resolvido = Azul. Os demais status recebem cores coerentes no mesmo padrão.
 *
 * Cada cor tem variante CLARA e ESCURA (o tema escuro do sistema é "Amber
 * Alert", fundo #17181C; o claro é "Marrom & Branco", fundo #FFFFFF). A cor
 * aparece na faixa vertical do card e no fundo sutil — nunca como bloco
 * chapado, para o texto continuar legível nos dois temas.
 */
export interface KanbanStatusColor {
  /** Faixa vertical do card (elemento de destaque). */
  stripe: string
  /** Fundo sutil do card. */
  cardBg: string
  /** Borda do card. */
  cardBorder: string
  /** Bolinha de cor no cabeçalho da coluna. */
  dot: string
}

const color = (
  stripe: string,
  cardBg: string,
  cardBorder: string,
  dot: string,
): KanbanStatusColor => ({ stripe, cardBg, cardBorder, dot })

export const KANBAN_STATUS_COLORS: Record<string, KanbanStatusColor> = {
  // Âmbar/laranja — Pendente Captura (atribuído ao operador logado, não capturado;
  // distinto do marrom de "Novo" e do laranja-500 de "Aguardando Atribuição")
  'Pendente Captura': color(
    'bg-orange-600 dark:bg-orange-400',
    'bg-orange-50 dark:bg-orange-950/40',
    'border-orange-200 dark:border-orange-800',
    'bg-orange-600 dark:bg-orange-400',
  ),
  // Marrom — Novo (coluna opcional, ligável no seletor)
  Novo: color(
    'bg-amber-800 dark:bg-amber-600',
    'bg-amber-50 dark:bg-amber-950/40',
    'border-amber-200 dark:border-amber-900',
    'bg-amber-800 dark:bg-amber-500',
  ),
  // Verde — Em Atendimento
  'Em Atendimento': color(
    'bg-emerald-600 dark:bg-emerald-400',
    'bg-emerald-50 dark:bg-emerald-950/40',
    'border-emerald-200 dark:border-emerald-800',
    'bg-emerald-600 dark:bg-emerald-400',
  ),
  // Amarelo — Aguardando Aprovação
  'Aguardando Aprovação': color(
    'bg-amber-400 dark:bg-yellow-300',
    'bg-amber-50 dark:bg-yellow-900/20',
    'border-amber-300 dark:border-yellow-500/50',
    'bg-amber-400 dark:bg-yellow-300',
  ),
  // Azul — Resolvido
  Resolvido: color(
    'bg-blue-600 dark:bg-blue-400',
    'bg-blue-50 dark:bg-blue-950/40',
    'border-blue-200 dark:border-blue-800',
    'bg-blue-600 dark:bg-blue-400',
  ),
  // Coluna derivada do SLA — destaque neutro/pausado
  Pausado: color(
    'bg-slate-400 dark:bg-slate-500',
    'bg-slate-50 dark:bg-slate-800/60',
    'border-slate-200 dark:border-slate-700',
    'bg-slate-400 dark:bg-slate-500',
  ),
  // Demais status — coerentes no mesmo padrão
  'Em Triagem': color(
    'bg-violet-500 dark:bg-violet-400',
    'bg-violet-50 dark:bg-violet-950/40',
    'border-violet-200 dark:border-violet-800',
    'bg-violet-500 dark:bg-violet-400',
  ),
  'Aguardando Atribuição': color(
    'bg-orange-500 dark:bg-orange-400',
    'bg-orange-50 dark:bg-orange-950/40',
    'border-orange-200 dark:border-orange-800',
    'bg-orange-500 dark:bg-orange-400',
  ),
  Atribuído: color(
    'bg-cyan-600 dark:bg-cyan-400',
    'bg-cyan-50 dark:bg-cyan-950/40',
    'border-cyan-200 dark:border-cyan-800',
    'bg-cyan-600 dark:bg-cyan-400',
  ),
  Pendente: color(
    'bg-stone-500 dark:bg-stone-400',
    'bg-stone-100 dark:bg-stone-800/60',
    'border-stone-200 dark:border-stone-700',
    'bg-stone-500 dark:bg-stone-400',
  ),
  'Aguardando Cliente': color(
    'bg-sky-600 dark:bg-sky-400',
    'bg-sky-50 dark:bg-sky-950/40',
    'border-sky-200 dark:border-sky-800',
    'bg-sky-600 dark:bg-sky-400',
  ),
  'Aguardando Terceiro': color(
    'bg-indigo-500 dark:bg-indigo-400',
    'bg-indigo-50 dark:bg-indigo-950/40',
    'border-indigo-200 dark:border-indigo-800',
    'bg-indigo-500 dark:bg-indigo-400',
  ),
  Agendado: color(
    'bg-teal-600 dark:bg-teal-400',
    'bg-teal-50 dark:bg-teal-950/40',
    'border-teal-200 dark:border-teal-800',
    'bg-teal-600 dark:bg-teal-400',
  ),
  Escalonado: color(
    'bg-fuchsia-500 dark:bg-fuchsia-400',
    'bg-fuchsia-50 dark:bg-fuchsia-950/40',
    'border-fuchsia-200 dark:border-fuchsia-800',
    'bg-fuchsia-500 dark:bg-fuchsia-400',
  ),
  'Aguardando Validação': color(
    'bg-lime-600 dark:bg-lime-400',
    'bg-lime-50 dark:bg-lime-950/40',
    'border-lime-200 dark:border-lime-800',
    'bg-lime-600 dark:bg-lime-400',
  ),
  Encerrado: color(
    'bg-slate-500 dark:bg-slate-400',
    'bg-slate-50 dark:bg-slate-800/60',
    'border-slate-200 dark:border-slate-700',
    'bg-slate-500 dark:bg-slate-400',
  ),
  Cancelado: color(
    'bg-rose-500 dark:bg-rose-400',
    'bg-rose-50 dark:bg-rose-950/40',
    'border-rose-200 dark:border-rose-800',
    'bg-rose-500 dark:bg-rose-400',
  ),
  Reprovado: color(
    'bg-red-500 dark:bg-red-400',
    'bg-red-50 dark:bg-red-950/40',
    'border-red-200 dark:border-red-800',
    'bg-red-500 dark:bg-red-400',
  ),
  Reaberto: color(
    'bg-purple-500 dark:bg-purple-400',
    'bg-purple-50 dark:bg-purple-950/40',
    'border-purple-200 dark:border-purple-800',
    'bg-purple-500 dark:bg-purple-400',
  ),
}

const FALLBACK_COLOR: KanbanStatusColor = {
  stripe: 'bg-slate-400 dark:bg-slate-500',
  cardBg: 'bg-slate-50 dark:bg-slate-800/60',
  cardBorder: 'border-slate-200 dark:border-slate-700',
  dot: 'bg-slate-400 dark:bg-slate-500',
}

export function getKanbanStatusColor(status: string): KanbanStatusColor {
  return KANBAN_STATUS_COLORS[status] || FALLBACK_COLOR
}
