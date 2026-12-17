import {
  computeSlaClock,
  parseDatetime,
  usefulMinutesBetween,
  isWithinBusinessWindow,
  type BusinessHoursWeek,
} from '@/lib/business-hours'
import { formatSeconds } from '@/lib/duration'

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

/**
 * Expediente da empresa (company_settings), carregado via
 * useCompanyBusinessHours e passado para os cálculos de status/percentual.
 * `week` null (ainda carregando) => fallback em tempo corrido.
 */
export interface SlaBusinessHours {
  week: BusinessHoursWeek
  holidays?: { date: string; name: string }[] | null
}

function isResolvedStatus(status?: string): boolean {
  return status === 'Resolvido' || status === 'Encerrado'
}

/**
 * true quando "agora" está fora da janela de expediente (noite, fim de
 * semana, feriado) — o relógio de SLA está PAUSADO, não vencido.
 */
function pausedBySchedule(bh: SlaBusinessHours | undefined, nowMs: number): boolean {
  if (!bh || !bh.week) return false
  return !isWithinBusinessWindow(bh.week, bh.holidays, nowMs)
}

/**
 * Percentual de SLA consumido em TEMPO ÚTIL (janela business_hours): a barra
 * NÃO avança fora do expediente. Sem expediente carregado, cai em tempo
 * corrido (comportamento antigo).
 */
export function usefulSlaPercent(
  deadline: string | undefined,
  createdAt: string | undefined,
  bh?: SlaBusinessHours,
  nowMs: number = Date.now(),
): number {
  const dl = parseDatetime(deadline)
  if (dl === null) return 0
  const start = parseDatetime(createdAt) ?? nowMs
  if (!bh || !bh.week) {
    const total = dl - start
    return total > 0 ? ((nowMs - start) / total) * 100 : 100
  }
  const totalMin = usefulMinutesBetween(start, dl, bh.week, bh.holidays)
  const usedMin = usefulMinutesBetween(start, Math.min(nowMs, dl), bh.week, bh.holidays)
  return totalMin > 0 ? (usedMin / totalMin) * 100 : 0
}

function levelFromPercent(pct: number): string {
  if (pct < 50) return 'Dentro do Prazo'
  if (pct < 70) return 'Atenção'
  if (pct < 85) return 'Risco'
  return 'Crítico'
}

export function computeSlaResponseStatus(
  ticket: SlaTicketData,
  bh?: SlaBusinessHours,
  nowMs: number = Date.now(),
): string {
  if (!ticket.sla_response_deadline) return 'Não definido'
  const deadline = parseDatetime(ticket.sla_response_deadline)
  if (deadline === null) return 'Não definido'

  // Captura ENCERRA o SLA Resposta: somente sla_response_at grava o fim.
  // sla_response_start é apenas a marca de INÍCIO do atendimento — enquanto
  // não houver captura, o SLA resposta continua contando.
  // Chamado Resolvido/Encerrado SEM captura (legado ou resolvido direto): o
  // relógio congela no encerramento (resolution_date) — nunca continua contando.
  const respondedAt =
    parseDatetime(ticket.sla_response_at) ??
    (isResolvedStatus(ticket.status) ? parseDatetime(ticket.resolution_date) : null)
  if (respondedAt !== null) {
    return respondedAt <= deadline ? 'Dentro do Prazo' : 'Violado'
  }

  if (ticket.sla_paused) return 'Pausado'

  // "Vencido" só quando o PRAZO REAL (calculado pelo backend em tempo útil)
  // passou. Estar fora do expediente NÃO é violação: relógio pausado.
  if (deadline <= nowMs) return 'Violado'

  if (pausedBySchedule(bh, nowMs)) return 'Pausado'

  return levelFromPercent(usefulSlaPercent(ticket.sla_response_deadline, ticket.created, bh, nowMs))
}

export function computeSlaSolutionStatus(
  ticket: SlaTicketData,
  bh?: SlaBusinessHours,
  nowMs: number = Date.now(),
): string {
  const solutionTime = ticket.sla_solution_at
    ? parseDatetime(ticket.sla_solution_at)
    : ticket.resolution_date
      ? parseDatetime(ticket.resolution_date)
      : null

  if (!ticket.sla_solution_deadline) return 'Não definido'
  const deadline = parseDatetime(ticket.sla_solution_deadline)
  if (deadline === null) return 'Não definido'

  // Se já foi concluído (sla_solution_at ou resolution_date com status Resolvido/Encerrado)
  if (solutionTime !== null && isResolvedStatus(ticket.status)) {
    return solutionTime <= deadline ? 'Dentro do Prazo' : 'Violado'
  }

  if (isResolvedStatus(ticket.status)) {
    return 'Dentro do Prazo'
  }

  if (ticket.sla_paused) return 'Pausado'

  // "Vencido" só quando o PRAZO REAL passou (fora do expediente = pausado).
  if (deadline <= nowMs) return 'Violado'

  if (pausedBySchedule(bh, nowMs)) return 'Pausado'

  return levelFromPercent(usefulSlaPercent(ticket.sla_solution_deadline, ticket.created, bh, nowMs))
}

export interface RemainingTimeResult {
  /** Texto principal: tempo útil restante ou "Vencido". */
  text: string | null
  /** true quando "agora" está fora da janela de expediente (relógio parado). */
  outsideWindow: boolean
  /** Texto de retoma ("hoje às 09:00", "em seg 07/12 às 09:00"). */
  resumesAt: string | null
  /** Minutos úteis restantes. */
  remainingMinutes: number
}

/**
 * Tempo restante em tempo ÚTIL: percorre a janela de expediente
 * (company_settings.business_hours, mesma regra do backend) do "agora" até o
 * deadline, contando só minutos dentro da janela. Quando `week` ainda não
 * carregou (null), cai no cálculo em tempo corrido (comportamento antigo).
 *
 * "Vencido" só aparece quando o prazo REAL (armazenado) passou — fora da
 * janela o relógio fica pausado e o texto indica quando a contagem retoma.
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
  const dl = parseDatetime(deadline)
  if (dl === null) {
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

  // Prazo REAL expirado (o backend calcula prazos em tempo útil, então
  // "prazo < agora" é violação de verdade).
  if (clock.breached) {
    const rawDiff = dl - nowMs
    return {
      text: `Vencido há ${formatSeconds(Math.abs(rawDiff) / 1000)}`,
      outsideWindow: false,
      resumesAt: null,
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
  const dl = parseDatetime(deadline)
  if (dl === null) return 'Não definido'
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
