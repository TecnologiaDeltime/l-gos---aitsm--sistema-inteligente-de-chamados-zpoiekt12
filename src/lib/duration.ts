// Helper functions for duration formatting and parsing
export function formatMinutes(minutes: number | string | undefined | null): string {
  const totalSeconds = Math.round((Number(minutes) || 0) * 60)
  const h = Math.floor(totalSeconds / 3600)
  const m = Math.floor((totalSeconds % 3600) / 60)
  const s = totalSeconds % 60
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

/**
 * Espelho de parseHHMMToMinutes: converte MINUTOS (convenção do banco) para a
 * string "HH:MM" usada pelo HHMMInput. Ex.: 270 -> "04:30", 0 -> "" (vazio).
 */
export function minutesToHHMM(minutes: number | string | undefined | null): string {
  const m = Math.max(0, Math.round(Number(minutes) || 0))
  if (m === 0) return ''
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
}

/**
 * Formata um SLA em MINUTOS (convenção do sistema — nunca converter no banco)
 * como HORAS+MINUTOS legíveis: 240 -> "4h", 270 -> "4h30", 45 -> "45 min".
 * Retorna '—' quando o valor é inválido ou zero (sem SLA definido).
 * Usado nos catálogos de mudança (padrão/normal), na ficha e no relatório/PDF.
 */
export function formatSlaMinutes(minutes: number | string | undefined | null): string {
  const m = Math.round(Number(minutes) || 0)
  if (m <= 0) return '—'
  const h = Math.floor(m / 60)
  const rest = m % 60
  if (h === 0) return `${m} min`
  return rest > 0 ? `${h}h${String(rest).padStart(2, '0')}` : `${h}h`
}

/**
 * Formata um intervalo (em MILISSEGUNDOS) de forma humana e legível à
 * distância, com unidades abreviadas: "2h 15m", "3d 4h". Descarta as unidades
 * maiores zeradas; abaixo de 1 minuto mostra "0m". Retorna '—' quando o valor
 * é inválido ou negativo.
 */
export function formatElapsedHuman(milliseconds: number | null | undefined): string {
  if (
    milliseconds === null ||
    milliseconds === undefined ||
    !Number.isFinite(milliseconds) ||
    milliseconds < 0
  ) {
    return '—'
  }
  const totalMinutes = Math.floor(milliseconds / 60000)
  const d = Math.floor(totalMinutes / 1440)
  const h = Math.floor((totalMinutes % 1440) / 60)
  const m = totalMinutes % 60
  const parts: string[] = []
  if (d > 0) parts.push(`${d}d`)
  if (h > 0) parts.push(`${h}h`)
  if (m > 0 || parts.length === 0) parts.push(`${m}m`)
  return parts.join(' ')
}

export function formatHours(hours: number | string | undefined | null): string {
  return formatMinutes((Number(hours) || 0) * 60)
}

/**
 * Formata um valor em HORAS fracionadas (number) no formato HH:MM:SS.
 * Alias semântico para formatHours, usado onde o dado de origem é "horas"
 * (ex.: média histórica do Agente de Consumo, totais do relatório mensal).
 */
export function formatHoursToHHMMSS(hours: number | string | undefined | null): string {
  return formatHours(hours)
}

/**
 * Formata um total de SEGUNDOS no formato HH:MM:SS.
 * Usado para exibição de saldos calculados a partir de segundos.
 */
export function formatSeconds(totalSeconds: number | undefined | null): string {
  const t = Math.max(0, Math.round(Number(totalSeconds) || 0))
  const h = Math.floor(t / 3600)
  const m = Math.floor((t % 3600) / 60)
  const s = t % 60
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

/**
 * Converte um valor no formato HH:MM:SS (ou HH:MM, ou número de horas) para
 * total de SEGUNDOS. Retorna null quando vazio ou inválido.
 *
 * Aceita também valores numéricos (interpretados como horas) para manter
 * compatibilidade com dados legados.
 */
export function parseDurationToSeconds(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined) return null
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return null
    return Math.round(value * 3600)
  }
  const v = String(value).trim()
  if (v === '') return null

  const parts = v.split(':')
  if (parts.length === 3) {
    const h = parseInt(parts[0], 10)
    const m = parseInt(parts[1], 10)
    const s = parseInt(parts[2], 10)
    if (Number.isNaN(h) || Number.isNaN(m) || Number.isNaN(s)) return null
    if (h < 0 || m < 0 || m > 59 || s < 0 || s > 59) return null
    return h * 3600 + m * 60 + s
  }
  if (parts.length === 2) {
    // Formato MM:SS — treat as minutos:segundos
    const m = parseInt(parts[0], 10)
    const s = parseInt(parts[1], 10)
    if (Number.isNaN(m) || Number.isNaN(s)) return null
    if (m < 0 || s < 0 || s > 59) return null
    return m * 60 + s
  }
  // Valor numérico puro → interpretado como horas (compatibilidade).
  const n = Number(v)
  if (Number.isFinite(n)) return Math.round(n * 3600)
  return null
}

/**
 * Converte um valor no formato HH:MM:SS (ou compatível) para HORAS fracionadas
 * (number). É o espelho de `formatHours`. Usado para persistir no banco, que
 * armazena horas (fracionadas) como number.
 */
export function parseDurationToHours(value: string | number | null | undefined): number | null {
  const seconds = parseDurationToSeconds(value)
  return seconds === null ? null : seconds / 3600
}

/**
 * Converte um valor no formato HH:MM:SS (ou compatível) para MINUTOS.
 * Usado onde o banco persiste minutos (ex.: sla_response_minutes das atividades).
 * Retorna null quando vazio ou inválido.
 */
export function parseDurationToMinutes(value: string | number | null | undefined): number | null {
  const seconds = parseDurationToSeconds(value)
  return seconds === null ? null : seconds / 60
}

/**
 * Máscara para inputs no formato 00:00 (horas:minutos), com dois-pontos
 * travados: o usuário digita só dígitos (máx. 4) e o campo se reconstrói
 * sozinho. Ex.: "0530" -> "05:30"; "45" -> "45" (ao sair, vira "45:00").
 * O ':' nunca é digitável nem removível — digitar/colar ':' é ignorado.
 */
export function maskHHMMInput(raw: string): string {
  const digits = (raw || '').replace(/\D/g, '').slice(0, 4)
  if (!digits) return ''
  if (digits.length <= 2) return digits
  return `${digits.slice(0, 2)}:${digits.slice(2)}`
}

/**
 * Normaliza uma entrada parcial de HH:MM ao perder o foco, com a mesma
 * semântica ensinada na dica do campo de tempo da interação:
 * - 1-2 dígitos = MINUTOS: "5" -> "00:05", "45" -> "00:45", "90" -> "01:30".
 * - 3-4 dígitos = HH:MM (completa à direita): "103" -> "10:30", "1030" -> "10:30".
 * Vazio continua vazio.
 */
export type HHMMShortUnit = 'minutes' | 'hours'

export function normalizeHHMMInput(raw: string, shortUnit: HHMMShortUnit = 'minutes'): string {
  const digits = (raw || '').replace(/\D/g, '').slice(0, 4)
  if (!digits) return ''
  if (digits.length <= 2) {
    if (shortUnit === 'hours') {
      // Catálogos de SLA: "4" -> "04:00", "45" -> "45:00"
      return `${digits.padStart(2, '0')}:00`
    }
    // Tempo de interação/horas: "5" -> "00:05", "90" -> "01:30"
    const m = parseInt(digits, 10)
    return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
  }
  return maskHHMMInput(digits.padEnd(4, '0'))
}

/**
 * Converte um valor "HH:MM" (ou 1–4 dígitos, normalizados como HH:MM) em
 * MINUTOS. Diferente de parseDurationToMinutes, que interpreta "00:45" como
 * MM:SS — aqui "00:45" são 45 MINUTOS (horas:minutos).
 * Retorna null quando vazio; minutos >= 60 caem em null (inválido).
 */
export function parseHHMMToMinutes(
  value: string | null | undefined,
  shortUnit: HHMMShortUnit = 'minutes',
): number | null {
  const normalized = normalizeHHMMInput(value || '', shortUnit)
  if (!normalized) return null
  const [h, m] = normalized.split(':').map((p) => parseInt(p, 10))
  if (Number.isNaN(h) || Number.isNaN(m) || m > 59) return null
  return h * 60 + m
}

/**
 * Máscara leve para inputs de duração no formato 00:00:00: aceita apenas
 * dígitos (até 6) e reconstrói com dois pontos fixos.
 */
export function maskHHMMSSInput(raw: string): string {
  const trimmed = (raw || '').trim()
  if (!trimmed) return ''

  // Se já contém separadores ':' (ex.: usuário colou ou campo já formatado)
  if (trimmed.includes(':')) {
    const parts = trimmed.split(':').map((p) => p.replace(/\D/g, ''))
    if (parts.length === 3) {
      const h = (parts[0] || '0').slice(0, 2).padStart(2, '0')
      const m = (parts[1] || '0').slice(0, 2).padStart(2, '0')
      const s = (parts[2] || '0').slice(0, 2).padStart(2, '0')
      return `${h}:${m}:${s}`
    }
    if (parts.length === 2) {
      const h = (parts[0] || '0').slice(0, 2).padStart(2, '0')
      const m = (parts[1] || '0').slice(0, 2).padStart(2, '0')
      return `${h}:${m}:00`
    }
  }

  const digits = trimmed.replace(/\D/g, '').slice(0, 6)
  if (!digits) return ''

  // Não auto-expande dígitos intermediários com zeros antecipados — preserva fluxo progressivo
  if (digits.length <= 2) return digits
  if (digits.length <= 4) return `${digits.slice(0, 2)}:${digits.slice(2)}`
  return `${digits.slice(0, 2)}:${digits.slice(2, 4)}:${digits.slice(4)}`
}

/**
 * Validador para o formato 00:00:00 (horas:minutos:segundos).
 * Retorna string vazia quando válido, ou a mensagem de erro.
 */
export function validateHHMMSS(value: string, required = false): string {
  const v = (value || '').trim()
  if (!v) return required ? 'Informe o valor no formato 00:00:00.' : ''

  // Aceita formatos progressivos completos ou parciais durante digitação:
  // HH:MM:SS (completo) ou formatos válidos normalizados
  if (/^\d{1,3}:\d{2}:\d{2}$/.test(v)) {
    const [h, m, s] = v.split(':').map(Number)
    if (m > 59 || s > 59) return 'Minutos e segundos inválidos (máximo 59).'
    if (required && h * 3600 + m * 60 + s <= 0) return 'O valor deve ser maior que 00:00:00.'
    return ''
  }

  // Se for valor numérico puro ou formato HH:MM parcial
  if (/^\d{1,3}:\d{1,2}$/.test(v)) {
    const [, m] = v.split(':').map(Number)
    if (m > 59) return 'Minutos inválidos (máximo 59).'
    return ''
  }

  if (/^\d{1,6}$/.test(v)) {
    return ''
  }

  return 'Formato inválido. Use 00:00:00 (horas:minutos:segundos).'
}
