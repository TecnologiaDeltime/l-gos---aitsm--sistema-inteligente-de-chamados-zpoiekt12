/**
 * GERADOR DE PDF — Relatório Individual de Fechamento de Período (ABNT).
 *
 * Reutiliza o motor ABNT paginado do relatório mensal
 * (monthly-client-pdf-writer: margens NBR 14724, quebra medida de verdade,
 * justificação por parágrafo com align:'justify', paginação por blocos
 * indivisíveis, descarte de páginas vazias) por meio da função
 * exportAbntBlocksPdf. Este módulo só compõe os BLOCOS do relatório
 * individual do operador e chama o motor comum.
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
  }
  comparison: {
    workedHoursDelta: number
    ticketLogHoursDelta: number
    projectHoursDelta: number
    projectCountDelta: number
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

const fmtDelta = (d: number): string => {
  if (!d || Math.abs(d) < 0.005) return 'estável (0,00 h)'
  const sign = d > 0 ? '+' : '−'
  return `${sign} ${fmtHours(Math.abs(d))} vs. período anterior`
}

/* ------------------------------------------------------------------ */
/* Composição dos blocos ABNT                                          */
/* ------------------------------------------------------------------ */

export function buildIndividualReportBlocks(input: IndividualPeriodReportPdfInput): Block[] {
  const { totals, comparison, quality } = input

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
        `horas em projetos, o quantitativo de projetos, a análise comparativa com o período ` +
        `anterior e as correções realizadas pela qualidade.`,
    },
    { type: 'h2', text: '1 TOTAIS DO PERÍODO' },
    {
      type: 'table',
      caption: 'Tabela 1 — Totais de horas e projetos do operador no período',
      headers: ['Indicador', 'Valor'],
      rows: [
        ['Total de horas trabalhadas', fmtHours(totals.workedHours)],
        ['Total de horas de log de chamado', fmtHours(totals.ticketLogHours)],
        ['Total de horas em projetos', fmtHours(totals.projectHours)],
        ['Total de projetos', String(totals.projectCount)],
      ],
      source: 'Fonte: elaborado pelo sistema LÓGOS AITSM (Fechamento de Período).',
    },
    { type: 'h2', text: '2 ANÁLISE COMPARATIVA COM O PERÍODO ANTERIOR' },
    {
      type: 'table',
      caption: 'Tabela 2 — Variação em relação ao período anterior',
      headers: ['Indicador', 'Variação'],
      rows: [
        ['Horas trabalhadas', fmtDelta(comparison.workedHoursDelta)],
        ['Horas de log de chamado', fmtDelta(comparison.ticketLogHoursDelta)],
        ['Horas em projetos', fmtDelta(comparison.projectHoursDelta)],
        [
          'Projetos',
          !comparison.projectCountDelta
            ? 'estável'
            : `${comparison.projectCountDelta > 0 ? '+' : '−'} ${Math.abs(comparison.projectCountDelta)} projeto(s)`,
        ],
      ],
      source: 'Fonte: elaborado pelo sistema LÓGOS AITSM (comparativo automático entre períodos).',
    },
    {
      type: 'para',
      text:
        'A análise comparativa considera o período fechado imediatamente anterior ao atual. ' +
        'Variações positivas indicam aumento de carga operacional ou de apontamentos; variações ' +
        'negativas indicam redução. Os valores refletem os lançamentos válidos após as correções ' +
        'da qualidade.',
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
