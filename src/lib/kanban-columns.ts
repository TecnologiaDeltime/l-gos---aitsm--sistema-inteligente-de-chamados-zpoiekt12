import { KANBAN_COLUMNS } from '@/lib/kanban-constants'

/**
 * Status que COMPARTILHAM a coluna "Pendente Captura" no Kanban: chamado
 * criado sem responsável nasce "Novo" e o hook de auto-atribuição o move para
 * "Aguardando Atribuição" em milissegundos — sem o alias, o card sumiria da
 * coluna padrão na hora (bug do chamado que "não aparecia como novo",
 * corrigido na 0.0.706 — NÃO regredir).
 */
export const KANBAN_COLUMN_ALIASES: Record<string, string[]> = {
  // A coluna "Pendente Captura" substituiu a antiga "Novo" (0.0.713): recebe o
  // chamado recém-criado ('Novo' — o hook de auto-atribuição define 'Aguardando
  // Atribuição' sem candidato ou 'Atribuído' com candidato em milissegundos)
  // e ainda mostra TODO chamado atribuído ao operador logado e não capturado.
  'Pendente Captura': ['Novo', 'Aguardando Atribuição', 'Atribuído'],
}

/**
 * Status reais que alimentam uma coluna do Kanban. O alias SÓ se aplica
 * quando a coluna do status real NÃO está visível — se o operador exibir
 * 'Aguardando Atribuição' ou 'Atribuído' pelo seletor, o card fica na
 * coluna do status real e não é duplicado.
 */
export function getColumnSourceStatuses(column: string, visibleColumns: string[]): string[] {
  const statuses = [column]
  const aliases = KANBAN_COLUMN_ALIASES[column]
  if (aliases) {
    for (const alias of aliases) {
      if (alias !== column && !visibleColumns.includes(alias)) statuses.push(alias)
    }
  }
  return statuses
}

const STORAGE_KEY = 'kanban_visible_columns'
const LEGACY_KEY = 'kanban_hidden_columns'

/**
 * Colunas exibidas POR PADRÃO no Kanban da fila: somente os status do
 * atendimento ativo. Os demais (Encerrado, Cancelado etc.) continuam
 * disponíveis no seletor de colunas, para o operador exibir quando quiser.
 * "Pausado" é uma coluna DERIVADA do SLA (sla_paused = true) — não existe no
 * select de status do chamado.
 */
export const DEFAULT_KANBAN_STATUSES = [
  'Pendente Captura',
  'Em Atendimento',
  'Pausado',
  'Aguardando Aprovação',
  'Resolvido',
]

const ALL_COLUMNS = KANBAN_COLUMNS as readonly string[]

function sanitize(list: unknown): string[] {
  if (!Array.isArray(list)) return []
  const valid = list.filter((s): s is string => typeof s === 'string' && ALL_COLUMNS.includes(s))
  // Migração da preferência antiga: quem tinha a coluna "Novo" marcada passa a
  // ver "Pendente Captura" (que a substituiu no padrão do quadro).
  const migrated = valid.map((s) => (s === 'Novo' ? 'Pendente Captura' : s))
  // ordem canônica do domínio + sem duplicatas
  return ALL_COLUMNS.filter((s) => migrated.includes(s))
}

/** Colunas visíveis do Kanban (preferência do operador persistida). */
export function getVisibleColumns(): string[] {
  try {
    const stored = localStorage.getItem(STORAGE_KEY)
    if (stored) {
      const visible = sanitize(JSON.parse(stored))
      if (visible.length > 0) return visible
    }
    // Migração da preferência antiga (lista de colunas OCULTAS): quem já tinha
    // escolha gravada a mantém; sem preferência nenhuma, aplica o padrão novo.
    const legacy = localStorage.getItem(LEGACY_KEY)
    if (legacy) {
      const hidden = sanitize(JSON.parse(legacy))
      const visible = ALL_COLUMNS.filter((s) => !hidden.includes(s))
      if (visible.length > 0) {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(visible))
        return visible
      }
    }
  } catch {
    /* preferência corrompida: cai para o padrão */
  }
  return [...DEFAULT_KANBAN_STATUSES]
}

export function setVisibleColumns(columns: string[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(columns))
  } catch {
    /* armazenamento indisponível: preferência fica só na sessão */
  }
}

// Compatibilidade com a API antiga (semântica de colunas ocultas).
export function getHiddenColumns(): string[] {
  const visible = getVisibleColumns()
  return ALL_COLUMNS.filter((s) => !visible.includes(s))
}

export function setHiddenColumns(columns: string[]): void {
  setVisibleColumns(ALL_COLUMNS.filter((s) => !columns.includes(s)))
}
