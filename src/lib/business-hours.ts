/**
 * Cálculo do "tempo restante" de SLA percorrendo a janela de expediente da
 * empresa (company_settings.business_hours), MESMA regra do backend:
 * fora da janela (noite, fim de semana, feriado) o relógio fica parado.
 *
 * O backend calcula os prazos (sla_response_deadline / sla_solution_deadline)
 * respeitando o expediente; aqui só a EXIBIÇÃO do tempo restante é recalcada
 * para contar apenas minutos úteis — os prazos armazenados não são alterados.
 *
 * Datetimes do PocketBase podem chegar com ESPAÇO em vez de "T"
 * ("2026-12-05 00:18:00.719Z"): parseDatetime tolera isso (sem sufixo = UTC).
 */
import type { CompanyBusinessHour } from '@/services/company-settings'

export type BusinessHoursWeek = Record<string, CompanyBusinessHour> | null | undefined

/** Semana padrão do sistema: seg–sex 09:00–18:00 (igual ao default do backend). */
export const DEFAULT_BUSINESS_HOURS: Record<string, CompanyBusinessHour> = {
  '0': { enabled: false, start: '09:00', end: '18:00' },
  '1': { enabled: true, start: '09:00', end: '18:00' },
  '2': { enabled: true, start: '09:00', end: '18:00' },
  '3': { enabled: true, start: '09:00', end: '18:00' },
  '4': { enabled: true, start: '09:00', end: '18:00' },
  '5': { enabled: true, start: '09:00', end: '18:00' },
  '6': { enabled: false, start: '09:00', end: '18:00' },
}

/** "09:00" -> minutos desde a meia-noite; inválido devolve null. */
function parseHHMM(value: string | undefined): number | null {
  if (!value) return null
  const m = /^(\d{1,2}):(\d{2})$/.exec(value.trim())
  if (!m) return null
  const h = parseInt(m[1], 10)
  const min = parseInt(m[2], 10)
  if (h > 23 || min > 59) return null
  return h * 60 + min
}

/**
 * Parse tolerante de datetime (PocketBase manda "2026-12-05 00:18:00.719Z"
 * com ESPAÇO; sem sufixo de fuso = UTC, igual ao comportamento do backend).
 */
export function parseDatetime(value: string | undefined | null): number | null {
  if (!value) return null
  let s = String(value).trim()
  if (!s) return null
  // normaliza separador de espaço -> "T" (ISO estrito)
  if (s.includes(' ') && !s.includes('T')) s = s.replace(' ', 'T')
  // sem sufixo de fuso -> UTC
  if (!/(?:Z|[+-]\d{2}:?\d{2})$/i.test(s)) s = `${s}Z`
  const ms = new Date(s).getTime()
  return Number.isNaN(ms) ? null : ms
}

/** Janela de expediente (em minutos desde a meia-noite LOCAL) de um dia da semana. */
function windowForDay(week: BusinessHoursWeek, day: number): { start: number; end: number } | null {
  const conf = (week && week[String(day)]) || DEFAULT_BUSINESS_HOURS[String(day)]
  if (!conf || !conf.enabled) return null
  const start = parseHHMM(conf.start)
  const end = parseHHMM(conf.end)
  if (start === null || end === null || end <= start) return null
  return { start, end }
}

export interface SlaClockState {
  /** Minutos úteis restantes até o deadline (arredondados para cima). */
  remainingMinutes: number
  /** true quando "agora" está fora da janela de expediente (relógio parado). */
  outsideWindow: boolean
  /** Texto do momento em que a contagem retoma (ex.: "hoje às 09:00"). */
  resumesAt: string | null
  /** true quando o PRAZO REAL (armazenado) já passou de `nowMs`. */
  breached: boolean
}

/** Minutos desde a meia-noite -> "HH:MM" legível (540 -> "09:00"). */
function formatHHMM(mins: number): string {
  const h = Math.floor(mins / 60) % 24
  const m = mins % 60
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}

function dateKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function startOfDay(ms: number): number {
  const d = new Date(ms)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

/**
 * Percorre a janela de expediente do "agora" até o deadline SOMANDO os minutos
 * úteis (interseção de cada janela diária com [agora, prazo]). Feriados
 * (company_settings.holidays) também param o relógio.
 *
 * `breached` significa que o PRAZO REAL (armazenado, já calculado pelo backend
 * em tempo útil) passou — ou seja, `deadline <= agora`. Estar FORA da janela
 * de expediente NÃO é violação: o relógio está apenas pausado.
 */
export function computeSlaClock(
  deadline: string | undefined,
  week: BusinessHoursWeek,
  holidays?: { date: string; name: string }[] | null,
  nowMs: number = Date.now(),
): SlaClockState {
  const dl = parseDatetime(deadline)
  if (dl === null) {
    return { remainingMinutes: 0, outsideWindow: false, resumesAt: null, breached: false }
  }

  const holidaySet = new Set((holidays || []).map((h) => String(h.date).slice(0, 10)))

  if (dl <= nowMs) {
    return { remainingMinutes: 0, outsideWindow: false, resumesAt: null, breached: true }
  }

  // Soma os segmentos de expediente entre agora e o prazo, dia a dia.
  let usefulMs = 0
  let cursorMs = startOfDay(nowMs)
  for (let i = 0; i < 62; i++) {
    if (cursorMs > dl) break
    const d = new Date(cursorMs)
    const win = windowForDay(week, d.getDay())
    if (win && !holidaySet.has(dateKey(d))) {
      const winStartMs = cursorMs + win.start * 60000
      const winEndMs = cursorMs + win.end * 60000
      // interseção [max(agora, abertura), min(prazo, fechamento))
      const from = Math.max(nowMs, winStartMs)
      const to = Math.min(dl, winEndMs)
      if (to > from) usefulMs += to - from
      if (dl <= winEndMs) break // o prazo cai dentro/antes desta janela: acabou
    }
    // avança 1 dia (via Date, para tolerar mudança de DST)
    d.setDate(d.getDate() + 1)
    cursorMs = d.getTime()
  }

  // Estado "fora da janela": agora não está dentro de uma janela aberta hoje.
  const nowDate = new Date(nowMs)
  const todayStartMs = startOfDay(nowMs)
  const todayWin = windowForDay(week, nowDate.getDay())
  const todayHoliday = holidaySet.has(dateKey(nowDate))
  const inWindowNow = Boolean(
    todayWin &&
    !todayHoliday &&
    nowMs >= todayStartMs + todayWin.start * 60000 &&
    nowMs < todayStartMs + todayWin.end * 60000,
  )
  const outsideWindow = !inWindowNow

  let resumeAtText: string | null = null
  if (outsideWindow) {
    // Encontra a próxima abertura de expediente para o texto "retoma às ...".
    let scanMs = todayStartMs
    for (let i = 0; i < 62; i++) {
      const d = new Date(scanMs)
      const win = windowForDay(week, d.getDay())
      if (win && !holidaySet.has(dateKey(d))) {
        const winStartMs = scanMs + win.start * 60000
        if (winStartMs > nowMs) {
          resumeAtText =
            i === 0
              ? `hoje às ${formatHHMM(win.start)}`
              : i === 1
                ? `amanhã às ${formatHHMM(win.start)}`
                : `em ${d.toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' })} às ${formatHHMM(win.start)}`
          break
        }
      }
      d.setDate(d.getDate() + 1)
      scanMs = d.getTime()
    }
    if (!resumeAtText) resumeAtText = 'no próximo horário de expediente'
  }

  return {
    remainingMinutes: Math.max(0, Math.ceil(usefulMs / 60000)),
    outsideWindow,
    resumesAt: resumeAtText,
    // Prazo real ainda no futuro => NÃO venceu, mesmo fora da janela
    // (fora do expediente o relógio só está pausado).
    breached: false,
  }
}

/**
 * Minutos ÚTEIS entre dois instantes: soma das interseções das janelas diárias
 * com [from, to]. Feriados também não contam. Usado para percentual de SLA por
 * tempo útil (a barra não avança fora do expediente).
 */
export function usefulMinutesBetween(
  fromMs: number,
  toMs: number,
  week: BusinessHoursWeek,
  holidays?: { date: string; name: string }[] | null,
): number {
  if (toMs <= fromMs) return 0
  const holidaySet = new Set((holidays || []).map((h) => String(h.date).slice(0, 10)))
  let usefulMs = 0
  let cursorMs = startOfDay(fromMs)
  for (let i = 0; i < 62; i++) {
    if (cursorMs >= toMs) break
    const d = new Date(cursorMs)
    const win = windowForDay(week, d.getDay())
    if (win && !holidaySet.has(dateKey(d))) {
      const winStartMs = cursorMs + win.start * 60000
      const winEndMs = cursorMs + win.end * 60000
      const from = Math.max(fromMs, winStartMs)
      const to = Math.min(toMs, winEndMs)
      if (to > from) usefulMs += to - from
      if (toMs <= winEndMs) break
    }
    d.setDate(d.getDate() + 1)
    cursorMs = d.getTime()
  }
  return Math.max(0, Math.ceil(usefulMs / 60000))
}

/** true quando `nowMs` está DENTRO da janela de expediente (e não é feriado). */
export function isWithinBusinessWindow(
  week: BusinessHoursWeek,
  holidays: { date: string; name: string }[] | null | undefined,
  nowMs: number = Date.now(),
): boolean {
  const holidaySet = new Set((holidays || []).map((h) => String(h.date).slice(0, 10)))
  const d = new Date(nowMs)
  const dayStart = startOfDay(nowMs)
  const win = windowForDay(week, d.getDay())
  if (!win || holidaySet.has(dateKey(d))) return false
  return nowMs >= dayStart + win.start * 60000 && nowMs < dayStart + win.end * 60000
}

/** Próxima abertura de expediente após `nowMs`, como texto curto em pt-BR. */
export function nextWindowStartText(week: BusinessHoursWeek, nowMs: number = Date.now()): string {
  let cursorMs = startOfDay(nowMs)
  for (let i = 0; i < 8; i++) {
    const d = new Date(cursorMs)
    const win = windowForDay(week, d.getDay())
    if (win) {
      const winStartMs = cursorMs + win.start * 60000
      if (winStartMs > nowMs) {
        const hora = formatHHMM(win.start)
        return i === 0
          ? `hoje às ${hora}`
          : i === 1
            ? `amanhã às ${hora}`
            : `em ${d.toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' })} às ${hora}`
      }
    }
    d.setDate(d.getDate() + 1)
    cursorMs = d.getTime()
  }
  return 'no próximo horário de expediente'
}
