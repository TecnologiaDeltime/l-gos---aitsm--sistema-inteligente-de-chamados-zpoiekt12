import { formatSeconds } from '@/lib/duration'
import { computeSlaClock, type BusinessHoursWeek } from '@/lib/business-hours'

interface SlaTicketData {
  sla_paused?: boolean
  sla_response_deadline?: string
  sla_response_at?: string
  sla_response_start?: string
  sla_solution_deadline?: string
  sla_solution_at?: string
  resolution_date?: string
  created?: string
  status?: string
}

const IN_PROGRESS_STATUSES = new Set([
  'Em Atendimento',
  'Aguardando Cliente',
  'Aguardando Aprovação',
  'Aguardando Terceiro',
  'Agendado',
  'Escalonado',
  'Resolvido',
  'Aguardando Validação',
  'Encerrado',
  'Reaberto',
])

function computePercent(deadline: string, created?: string): number {
  const now = Date.now()
  const dl = new Date(deadline).getTime()
  const c = created ? new Date(created).getTime() : now
  const total = dl - c
  const elapsed = now - c
  return total > 0 ? (elapsed / total) * 100 : 100
}

export function computeSlaResponseStatus(ticket: SlaTicketData): string {
  if (!ticket.sla_response_deadline) return 'Não definido'
  const deadline = new Date(ticket.sla_response_deadline).getTime()
  if (isNaN(deadline)) return 'Não definido'

  // Se já foi respondido (sla_response_at ou sla_response_start)
  const respondedAt = ticket.sla_response_at || ticket.sla_response_start
  if (respondedAt) {
    return new Date(respondedAt).getTime() <= deadline ? 'Dentro do Prazo' : 'Violado'
  }

  if (ticket.sla_paused) return 'Pausado'

  if (deadline < Date.now()) return 'Violado'

  const pct = computePercent(ticket.sla_response_deadline, ticket.created)
  if (pct < 50) return 'Dentro do Prazo'
  if (pct < 70) return 'Atenção'
  if (pct < 85) return 'Risco'
  return 'Crítico'
}

export function computeSlaSolutionStatus(ticket: SlaTicketData): string {
  const solutionTime = ticket.sla_solution_at
    ? new Date(ticket.sla_solution_at).getTime()
    : ticket.resolution_date
      ? new Date(ticket.resolution_date).getTime()
      : null

  if (!ticket.sla_solution_deadline) return 'Não definido'
  const deadline = new Date(ticket.sla_solution_deadline).getTime()
  if (isNaN(deadline)) return 'Não definido'

  // Se já foi concluído (sla_solution_at ou resolution_date com status Resolvido/Encerrado)
  if (
    solutionTime !== null &&
    !isNaN(solutionTime) &&
    (ticket.status === 'Resolvido' || ticket.status === 'Encerrado')
  ) {
    return solutionTime <= deadline ? 'Dentro do Prazo' : 'Violado'
  }

  if (ticket.status === 'Resolvido' || ticket.status === 'Encerrado') {
    return 'Dentro do Prazo'
  }

  // Se estiver atualmente pausado
  if (ticket.sla_paused) return 'Pausado'

  if (deadline < Date.now()) return 'Violado'

  const pct = computePercent(ticket.sla_solution_deadline, ticket.created)
  if (pct < 50) return 'Dentro do Prazo'
  if (pct < 70) return 'Atenção'
  if (pct < 85) return 'Risco'
  return 'Crítico'
}

export interface RemainingTimeResult {
  /** Texto principal: tempo útil restante ou "Vencido". */
  text: string | null
  /** true quando "agora" está fora da janela de expediente (relógio parado). */
  outsideWindow: boolean
  /** Texto de retoma ("hoje às 09:00", "em seg 02/12 às 09:00"). */
  resumesAt: string | null
  /** Minutos úteis restantes. */
  remainingMinutes: number
}

/**
 * Tempo restante em tempo ÚTIL: percorre a janela de expediente
 * (company_settings.business_hours, mesma regra do backend) do "agora" até o
 * deadline, contando só minutos dentro da janela. Quando `week` ainda não
 * carregou (null), cai no cálculo em tempo corrido (comportamento antigo).
 */
export function computeRemainingUsefulTime(
  deadline: string | undefined,
  week: BusinessHoursWeek,
  holidays?: { date: string; name: string }[] | null,
  nowMs: number = Date.now(),
): RemainingTimeResult {
  if (!deadline) {
    return { text: null, outsideWindow: false, resumesAt: null, remainingMinutes: 0 }
  }
  // Datetimes do PocketBase podem chegar com ESPAÇO em vez de "T".
  const dl = new Date(String(deadline).replace(' ', 'T')).getTime()
  if (isNaN(dl)) {
    return { text: null, outsideWindow: false, resumesAt: null, remainingMinutes: 0 }
  }

  // Expediente ainda não carregado: fallback em tempo corrido.
  if (!week) {
    const diff = dl - nowMs
    const text =
      diff <= 0
        ? `Vencido há ${formatSeconds(Math.abs(diff) / 1000)}`
        : `${formatSeconds(diff / 1000)} restantes`
    return {
      text,
      outsideWindow: false,
      resumesAt: null,
      remainingMinutes: Math.ceil(diff / 60000),
    }
  }

  const clock = computeSlaClock(deadline, week, holidays, nowMs)

  if (clock.breached) {
    // O tempo útil disponível até o prazo esgotou. Quando agora já passou do
    // prazo em tempo corrido, mostra "vencido há X" do tempo corrido; quando
    // ainda não chegou ao prazo corrido, é vencido em tempo útil apenas.
    const rawDiff = dl - nowMs
    const text =
      rawDiff <= 0
        ? `Vencido há ${formatSeconds(Math.abs(rawDiff) / 1000)}`
        : 'Vencido (tempo útil esgotado)'
    return {
      text,
      outsideWindow: clock.outsideWindow,
      resumesAt: clock.resumesAt,
      remainingMinutes: 0,
    }
  }

  const text = `${formatSeconds(clock.remainingMinutes * 60)} restantes`
  return {
    text,
    outsideWindow: clock.outsideWindow,
    resumesAt: clock.resumesAt,
    remainingMinutes: clock.remainingMinutes,
  }
}

/**
 * Compatibilidade: versão em tempo corrido (usada onde o expediente não está
 * disponível). Mantém a assinatura antiga.
 */
export function formatRemainingTime(deadline?: string): string {
  if (!deadline) return 'Não definido'
  const now = Date.now()
  const dl = new Date(String(deadline).replace(' ', 'T')).getTime()
  if (isNaN(dl)) return 'Não definido'
  const diff = dl - now
  if (diff <= 0) {
    return `Vencido há ${formatSeconds(Math.abs(diff) / 1000)}`
  }
  return `${formatSeconds(diff / 1000)} restantes`
}

export function formatDeadline(deadline?: string): string {
  if (!deadline) return 'Não definido'
  const d = new Date(String(deadline).replace(' ', 'T'))
  if (isNaN(d.getTime())) return 'Não definido'
  return d.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
}
