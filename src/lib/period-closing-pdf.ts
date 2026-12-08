/**
 * GERADOR DE PDF — Relatório Individual de Fechamento de Período (ABNT).
 *
 * Reutiliza o motor ABNT paginado do relatório mensal
 * (monthly-client-pdf-writer: margens NBR 14724, quebra medida de verdade,
 * justificação por parágrafo com align:'justify', paginação por blocos
 * indivisíveis, descarte de páginas vazias) por meio da função
 * exportAbntBlocksPdf. Este módulo só compõe os BLOCOS do relatório
 * individual do operador e chama o motor comum.
 *
 * Também concentra os helpers compartilhados pelas telas do Fechamento de
 * Período (página de gestão e Portal Colaborador): formatação de variação em
 * horas + percentual e geração da análise automática de desempenho.
 */

import { loadScript } from '@/lib/monthly-client-pdf-writer'
import type { Block } from '@/lib/monthly-client-pdf-blocks'
import type { CoverLine } from '@/lib/monthly-client-pdf-brand'

export interface IndividualPeriodReportPdfInput {
  operatorName: string
  operatorEmail: string
  periodStart: string
  periodEnd: string
  generatedAt: string
  totals: {
    workedHours: number
    ticketLogHours: number
    projectHours: number
    projectCount: number
    ticketsAttended: number
  }
  comparison: {
    workedHoursDelta: number
    ticketLogHoursDelta: number
    projectHoursDelta: number
    projectCountDelta: number
    ticketsAttendedDelta: number
    previous?: {
      workedHours: number
      ticketLogHours: number
      projectHours: number
      projectCount: number
      ticketsAttended: number
    } | null
    hasPrevious?: boolean
  }
  quality: {
    correctedHours: number
    deletedHours: number
  }
  performance: string
  approvedBy?: string
  approvedAt?: string
}

/* ------------------------------------------------------------------ */
/* Formatação                                                          */
/* ------------------------------------------------------------------ */

export const fmtDateBR = (iso?: string): string => {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return String(iso)
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' })
}

const fmtDateTimeBR = (iso?: string): string => {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return String(iso)
  return d.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export const fmtHours = (h: number): string =>
  `${(h || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} h`

/** Aceita tanto chaves snake_case (backend) quanto camelCase (PDF). */
export type PrevShape = {
  worked_hours?: number
  workedHours?: number
  log_hours?: number
  ticketLogHours?: number
  project_hours?: number
  projectHours?: number
  project_count?: number
  projectCount?: number
  tickets_attended?: number
  ticketsAttended?: number
  [key: string]: number | undefined
}

const pick = (o: PrevShape, snake: string, camel: string): number => o[snake] ?? o[camel] ?? 0

/**
 * Indica se o período anterior tem algum dado utilizável para comparação
 * (evita exibir percentuais contra uma base zerada).
 */
export const hasPreviousPeriod = (prev?: PrevShape | null): boolean => {
  if (!prev) return false
  return (
    pick(prev, 'worked_hours', 'workedHours') > 0.005 ||
    pick(prev, 'log_hours', 'ticketLogHours') > 0.005 ||
    pick(prev, 'project_hours', 'projectHours') > 0.005 ||
    (pick(prev, 'project_count', 'projectCount') || 0) > 0 ||
    (pick(prev, 'tickets_attended', 'ticketsAttended') || 0) > 0
  )
}

/** Percentual de variação sobre a base do período anterior ('—' sem base). */
export const fmtPercentDelta = (delta: number, base: number): string => {
  if (!base || Math.abs(base) < 0.005) return '—'
  const p = (delta / Math.abs(base)) * 100
  const sign = p > 0 ? '+' : '−'
  return `${sign}${Math.abs(p).toLocaleString('pt-BR', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  })}%`
}

/**
 * Variação legível em horas ou contagem, com percentual entre parênteses.
 * kind 'h' → "＋ 12,75 h (+7,6%)"; 'proj'/'ticket' → "+ 3 chamado(s) (+15,0%)".
 * Sem período anterior → "— (sem período anterior)". Protegido contra
 * divisão por zero (base zerada mostra "—" no lugar do percentual).
 */
export const fmtVariation = (
  delta: number,
  previous: number,
  hasPrev: boolean,
  kind: 'h' | 'proj' | 'ticket',
): string => {
  if (!hasPrev) return '— (sem período anterior)'
  const eps = kind === 'h' ? 0.005 : 0.5
  if (Math.abs(delta || 0) < eps) return 'estável'
  const sign = delta > 0 ? '+' : '−'
  const absVal = Math.abs(delta)
  const val =
    kind === 'h' ? fmtHours(absVal) : `${absVal} ${kind === 'proj' ? 'projeto(s)' : 'chamado(s)'}`
  const pct = fmtPercentDelta(delta, previous)
  return `${sign} ${val} (${pct})`
}

/* ------------------------------------------------------------------ */
/* Análise automática do sistema                                       */
/* ------------------------------------------------------------------ */

export interface AutomaticAnalysisInput {
  operatorName: string
  periodStart: string
  periodEnd: string
  totals: {
    workedHours: number
    ticketLogHours: number
    projectHours: number
    projectCount: number
    ticketsAttended: number
  }
  previous?: PrevShape | null
  hasPrevious: boolean
  quality: {
    correctedHours: number
    deletedHours: number
  }
}

/**
 * Análise de desempenho gerada automaticamente a partir dos números do
 * período: totais, comparação com o período anterior (com variação
 * percentual), volume de chamados atendidos e ajustes da qualidade.
 * Tom neutro, em português — não substitui o texto livre da qualidade.
 */
export function buildAutomaticAnalysis(input: AutomaticAnalysisInput): string {
  const t = input.totals
  const sentences: string[] = []

  sentences.push(
    `No período de ${fmtDateBR(input.periodStart)} a ${fmtDateBR(input.periodEnd)}, ` +
      `${input.operatorName} registrou ${fmtHours(t.workedHours)} de horas trabalhadas, ` +
      `${fmtHours(t.ticketLogHours)} de log de chamado e ${fmtHours(t.projectHours)} em ` +
      `${t.projectCount} projeto(s), além de atender ${t.ticketsAttended} chamado(s) no período.`,
  )

  const prev = input.previous
  if (input.hasPrevious && prev) {
    const prevWorked = pick(prev, 'worked_hours', 'workedHours')
    const dWorked = t.workedHours - prevWorked
    if (Math.abs(dWorked) < 0.005) {
      sentences.push(
        'Em relação ao período anterior, o total de horas trabalhadas permaneceu estável.',
      )
    } else if (prevWorked > 0.005) {
      const pct = Math.abs(
        Number(fmtPercentDelta(dWorked, prevWorked).replace('%', '').replace(',', '.')),
      )
      const adj =
        pct >= 20
          ? dWorked > 0
            ? 'crescimento expressivo'
            : 'redução expressiva'
          : dWorked > 0
            ? 'aumento'
            : 'redução'
      sentences.push(
        `Em relação ao período anterior, as horas trabalhadas apresentaram ${adj} de ` +
          `${fmtHours(Math.abs(dWorked))} (${fmtPercentDelta(dWorked, prevWorked)}).`,
      )
    } else {
      sentences.push(
        `Em relação ao período anterior, as horas trabalhadas aumentaram em ` +
          `${fmtHours(Math.abs(dWorked))}; o período anterior não registra horas para o ` +
          `cálculo do percentual.`,
      )
    }

    const prevAttended = pick(prev, 'tickets_attended', 'ticketsAttended')
    const dAttended = t.ticketsAttended - prevAttended
    if (prevAttended > 0 && Math.abs(dAttended) < 0.5) {
      sentences.push(
        `O volume de chamados atendidos manteve-se em ${t.ticketsAttended} chamado(s).`,
      )
    } else if (prevAttended > 0) {
      sentences.push(
        `O volume de chamados atendidos passou de ${prevAttended} para ${t.ticketsAttended} ` +
          `chamado(s) (${fmtPercentDelta(dAttended, prevAttended)}).`,
      )
    } else if (t.ticketsAttended > 0) {
      sentences.push(
        `Foram atendidos ${t.ticketsAttended} chamado(s) no período, sem chamados atendidos ` +
          `registrados no período anterior.`,
      )
    }
  } else {
    sentences.push('Não há dados do período anterior para comparação automática.')
  }

  const q = input.quality
  if (q.correctedHours > 0.005 || q.deletedHours > 0.005) {
    const parts: string[] = []
    if (q.correctedHours > 0.005) parts.push(`${fmtHours(q.correctedHours)} corrigidas`)
    if (q.deletedHours > 0.005) parts.push(`${fmtHours(q.deletedHours)} excluídas`)
    sentences.push(
      `A qualidade ajustou horas do operador no período: ${parts.join(' e ')}. ` +
        `Esses ajustes já estão refletidos nos totais apresentados.`,
    )
  } else {
    sentences.push('Não houve correções nem exclusões de horas pela qualidade no período.')
  }

  sentences.push(
    'Esta análise foi gerada automaticamente pelo sistema a partir dos números do período ' +
      'e não substitui a avaliação da qualidade.',
  )

  return sentences.join(' ')
}

/* ------------------------------------------------------------------ */
/* Composição dos blocos ABNT                                          */
/* ------------------------------------------------------------------ */

export function buildIndividualReportBlocks(input: IndividualPeriodReportPdfInput): Block[] {
  const { totals, comparison, quality } = input
  const prev = comparison.previous
  const hasPrev = comparison.hasPrevious ?? hasPreviousPeriod(prev)

  const coverLines: CoverLine[] = [
    { kind: 'header', text: 'LÓGOS AITSM — Sistema Inteligente de Chamados' },
    { kind: 'title', text: 'Relatório Individual do Período' },
    {
      kind: 'subtitle',
      text: `${fmtDateBR(input.periodStart)} a ${fmtDateBR(input.periodEnd)}`,
    },
    { kind: 'sub', text: `Operador: ${input.operatorName}` },
    { kind: 'footer', text: 'Documento gerado eletronicamente pelo LÓGOS AITSM' },
  ]

  const blocks: Block[] = [
    { type: 'cover', lines: coverLines },
    {
      type: 'para',
      text:
        `Este relatório consolida a atividade do operador ${input.operatorName} ` +
        `(${input.operatorEmail || 'e-mail não informado'}) no período de ${fmtDateBR(input.periodStart)} ` +
        `a ${fmtDateBR(input.periodEnd)}. O documento segue as normas ABNT de formatação e ` +
        `apresenta o total de horas trabalhadas, o total de horas de log de chamado, o total de ` +
        `horas em projetos, o quantitativo de projetos, os chamados atendidos no período, a ` +
        `análise comparativa com o período anterior e as correções realizadas pela qualidade.`,
    },
    { type: 'h2', text: '1 TOTAIS DO PERÍODO' },
    {
      type: 'table',
      caption: 'Tabela 1 — Totais de horas, projetos e chamados do operador no período',
      headers: ['Indicador', 'Valor'],
      rows: [
        ['Total de horas trabalhadas', fmtHours(totals.workedHours)],
        ['Total de horas de log de chamado', fmtHours(totals.ticketLogHours)],
        ['Total de horas em projetos', fmtHours(totals.projectHours)],
        ['Total de projetos', String(totals.projectCount)],
        ['Chamados atendidos no período', String(totals.ticketsAttended)],
      ],
      source: 'Fonte: elaborado pelo sistema LÓGOS AITSM (Fechamento de Período).',
    },
    { type: 'h2', text: '2 ANÁLISE COMPARATIVA COM O PERÍODO ANTERIOR' },
    {
      type: 'table',
      caption: 'Tabela 2 — Variação (horas e percentual) em relação ao período anterior',
      headers: ['Indicador', 'Variação'],
      rows: [
        [
          'Horas trabalhadas',
          fmtVariation(comparison.workedHoursDelta, prev?.workedHours ?? 0, hasPrev, 'h'),
        ],
        [
          'Horas de log de chamado',
          fmtVariation(comparison.ticketLogHoursDelta, prev?.ticketLogHours ?? 0, hasPrev, 'h'),
        ],
        [
          'Horas em projetos',
          fmtVariation(comparison.projectHoursDelta, prev?.projectHours ?? 0, hasPrev, 'h'),
        ],
        [
          'Projetos',
          fmtVariation(comparison.projectCountDelta, prev?.projectCount ?? 0, hasPrev, 'proj'),
        ],
        [
          'Chamados atendidos',
          fmtVariation(
            comparison.ticketsAttendedDelta,
            prev?.ticketsAttended ?? 0,
            hasPrev,
            'ticket',
          ),
        ],
      ],
      source:
        'Fonte: elaborado pelo sistema LÓGOS AITSM (comparativo automático entre períodos). ' +
        '"—" no percentual indica ausência de base no período anterior.',
    },
    {
      type: 'para',
      text:
        'A análise comparativa considera o período fechado imediatamente anterior ao atual. ' +
        'Variações positivas indicam aumento de carga operacional ou de apontamentos; variações ' +
        'negativas indicam redução. O percentual é calculado sobre a base do período anterior; ' +
        'quando essa base não existe, ele é exibido como "—". Os valores refletem os ' +
        'lançamentos válidos após as correções da qualidade.',
    },
    { type: 'h2', text: '3 CORREÇÕES DA QUALIDADE' },
    {
      type: 'table',
      caption: 'Tabela 3 — Ajustes aplicados pela qualidade no período',
      headers: ['Indicador', 'Valor'],
      rows: [
        ['Horas corrigidas pela qualidade', fmtHours(quality.correctedHours)],
        ['Horas excluídas pela qualidade', fmtHours(quality.deletedHours)],
      ],
      source: 'Fonte: elaborado pelo sistema LÓGOS AITSM (auditoria da qualidade).',
    },
    {
      type: 'para',
      text:
        `A qualidade corrigiu ${fmtHours(quality.correctedHours)} e excluiu ` +
        `${fmtHours(quality.deletedHours)} de horas do operador no período. Esses ajustes já estão ` +
        `refletidos nos totais apresentados nas seções anteriores.`,
    },
    { type: 'h2', text: '4 ANÁLISE DE DESEMPENHO' },
    { type: 'h3', text: '4.1 Análise automática do sistema' },
    {
      type: 'para',
      text: buildAutomaticAnalysis({
        operatorName: input.operatorName,
        periodStart: input.periodStart,
        periodEnd: input.periodEnd,
        totals,
        previous: prev,
        hasPrevious: hasPrev,
        quality,
      }),
    },
    { type: 'h3', text: '4.2 Observações da qualidade' },
    {
      type: 'para',
      text:
        input.performance ||
        'Sem observações de desempenho registradas pela qualidade para este período.',
    },
    { type: 'h2', text: '5 VALIDAÇÃO' },
    {
      type: 'para',
      text:
        `Relatório gerado eletronicamente pelo LÓGOS AITSM em ${fmtDateTimeBR(input.generatedAt)}` +
        (input.approvedBy
          ? `, com aceite da qualidade registrado por ${input.approvedBy}` +
            (input.approvedAt ? ` em ${fmtDateTimeBR(input.approvedAt)}` : '') +
            '.'
          : '.'),
    },
  ]

  return blocks
}

/* ------------------------------------------------------------------ */
/* Render — motor ABNT comum (mesmo pipeline do relatório mensal)      */
/* ------------------------------------------------------------------ */

export async function exportIndividualPeriodReportPdf(
  input: IndividualPeriodReportPdfInput,
): Promise<string> {
  const { exportAbntBlocksPdf } = await import('@/lib/monthly-client-pdf-writer')
  return exportAbntBlocksPdf(buildIndividualReportBlocks(input), {
    title: `Relatório Individual de Período — ${input.operatorName}`,
    subject: 'Fechamento de Período (ABNT)',
    headerLabel: 'RELATÓRIO INDIVIDUAL DE FECHAMENTO DE PERÍODO',
    fileStem: 'relatorio-periodo',
    fileParts: [input.operatorName, input.periodStart.slice(0, 10), input.periodEnd.slice(0, 10)],
  })
}

// loadScript reexportado apenas para manter o padrão de carregamento do jsPDF
// em um único lugar (motor comum); não é usado diretamente aqui.
export { loadScript }
