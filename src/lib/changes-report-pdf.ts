/**
 * PDF ABNT do Relatório de Mudanças.
 *
 * Mesmo motor do Fechamento de Período e do Relatório Zabbix
 * (exportAbntBlocksPdf em monthly-client-pdf-writer.ts): blocos
 * (cover/h2/para/table) paginados atomicamente, capa da marca e rodapé comum.
 */
import type { Block } from '@/lib/monthly-client-pdf-blocks'
import type { CoverLine } from '@/lib/monthly-client-pdf-brand'
import {
  buildChangesReportSummary,
  fmtDateTimeBR,
  type ChangesReportData,
} from '@/services/change-catalog-report'

const nf = (v: number) => v.toLocaleString('pt-BR')

const fmtDateBR = (d: string) =>
  new Date(d).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' })

const fmtSla = (minutes?: number) => {
  const m = Number(minutes) || 0
  if (m <= 0) return '—'
  if (m < 60) return `${m} min`
  const h = Math.floor(m / 60)
  const rest = m % 60
  return rest > 0 ? `${h}h${String(rest).padStart(2, '0')}` : `${h}h`
}

function templateRows(
  templates: { reference_code?: string; reference_name?: string; sla_minutes?: number }[],
  extra: (t: any) => string[],
  headers: string[],
): string[][] {
  return templates.map((t) => [
    t.reference_code || '—',
    t.reference_name || '—',
    fmtSla(t.sla_minutes),
    ...extra(t),
  ])
}

export function buildChangesReportBlocks(data: ChangesReportData): Block[] {
  const summary = buildChangesReportSummary(data)

  const coverLines: CoverLine[] = [
    { kind: 'header', text: 'LÓGOS AITSM — Sistema Inteligente de Chamados' },
    { kind: 'title', text: 'Relatório de Mudanças' },
    {
      kind: 'subtitle',
      text: `${fmtDateBR(data.period.start)} a ${fmtDateBR(data.period.end)}`,
    },
    { kind: 'footer', text: 'Documento gerado eletronicamente pelo LÓGOS AITSM' },
  ]

  const blocks: Block[] = [
    { type: 'cover', lines: coverLines },
    {
      type: 'para',
      text:
        `Este relatório apresenta os catálogos de mudança cadastrados no sistema — o catálogo ` +
        `de mudanças padrão (procedimentos pré-aprovados) e o catálogo de mudanças normal ` +
        `(mudanças que seguem o fluxo regular de avaliação) — com o SLA de execução de cada ` +
        `item e sua atividade de referência (código REF_XX), além das requisições de mudança ` +
        `(RDMs) registradas no período de ${fmtDateBR(data.period.start)} a ${fmtDateBR(data.period.end)}.`,
    },
    { type: 'h2', text: '1 TOTAIS GERAIS' },
    {
      type: 'table',
      caption: 'Tabela 1 — Totais dos catálogos e das RDMs do período',
      headers: ['Indicador', 'Valor'],
      rows: [
        ['Itens no catálogo padrão', nf(summary.totalStandard)],
        ['Itens ativos no catálogo padrão', nf(summary.activeStandard)],
        ['Itens no catálogo normal', nf(summary.totalNormal)],
        ['Itens ativos no catálogo normal', nf(summary.activeNormal)],
        ['Itens com SLA definido (padrão + normal)', nf(summary.withSla)],
        ['Requisições de mudança (RDMs) no período', nf(summary.totalRequests)],
      ],
      source:
        'Fonte: elaborado pelo sistema LÓGOS AITSM (coleções change_templates, ' +
        'change_normal_templates e changes).',
    },
    { type: 'h2', text: '2 CATÁLOGO DE MUDANÇA PADRÃO' },
  ]

  if (data.standard.length === 0) {
    blocks.push({ type: 'para', text: 'Nenhum item cadastrado no catálogo de mudança padrão.' })
  } else {
    blocks.push({
      type: 'table',
      caption: `Tabela 2 — Itens do catálogo de mudança padrão (${nf(data.standard.length)} registros)`,
      headers: [
        'Referência',
        'Atividade de referência',
        'SLA',
        'Nome',
        'Prioridade',
        'Risco',
        'Situação',
      ],
      rows: templateRows(
        data.standard,
        (t) => [
          t.name || '—',
          t.default_priority || '—',
          t.default_risk_level || '—',
          t.active ? 'Ativo' : 'Inativo',
        ],
        [],
      ),
      source:
        'Fonte: elaborado pelo sistema LÓGOS AITSM (coleção change_templates). ' +
        'SLA em tempo total de execução previsto para a mudança.',
    })
  }

  blocks.push({ type: 'h2', text: '3 CATÁLOGO DE MUDANÇA NORMAL' })
  if (data.normal.length === 0) {
    blocks.push({ type: 'para', text: 'Nenhum item cadastrado no catálogo de mudança normal.' })
  } else {
    blocks.push({
      type: 'table',
      caption: `Tabela 3 — Itens do catálogo de mudança normal (${nf(data.normal.length)} registros)`,
      headers: [
        'Referência',
        'Atividade de referência',
        'SLA',
        'Nome',
        'Prioridade',
        'Risco',
        'Situação',
      ],
      rows: templateRows(
        data.normal,
        (t) => [
          t.name || '—',
          t.default_priority || '—',
          t.default_risk_level || '—',
          t.active ? 'Ativo' : 'Inativo',
        ],
        [],
      ),
      source:
        'Fonte: elaborado pelo sistema LÓGOS AITSM (coleção change_normal_templates). ' +
        'SLA em tempo total de execução previsto para a mudança.',
    })
  }

  blocks.push({ type: 'h2', text: '4 REQUISIÇÕES DE MUDANÇA DO PERÍODO' })
  if (data.changeRequests.length === 0) {
    blocks.push({
      type: 'para',
      text: 'Nenhuma requisição de mudança (RDM) registrada no período selecionado.',
    })
  } else {
    blocks.push({
      type: 'table',
      caption: `Tabela 4 — RDMs registradas no período (${nf(data.changeRequests.length)} registros)`,
      headers: ['Número', 'Título', 'Status', 'Prioridade', 'Risco', 'Solicitante', 'Criada em'],
      rows: data.changeRequests.map((r) => [
        r.change_number || '—',
        r.title || '—',
        r.status || '—',
        r.priority || '—',
        r.risk_level || '—',
        r.requested_by_name || '—',
        fmtDateTimeBR(r.created),
      ]),
      source:
        'Fonte: elaborado pelo sistema LÓGOS AITSM (coleção changes, filtrada pela data de ' +
        'criação dentro do período).',
    })
  }

  return blocks
}

export async function exportChangesReportPdf(data: ChangesReportData): Promise<string> {
  const { exportAbntBlocksPdf } = await import('@/lib/monthly-client-pdf-writer')
  return exportAbntBlocksPdf(buildChangesReportBlocks(data), {
    title: 'Relatório de Mudanças',
    subject: 'Catálogos de mudança (padrão e normal) e RDMs do período (ABNT)',
    headerLabel: 'RELATÓRIO DE MUDANÇAS',
    fileStem: 'relatorio-mudancas',
    fileParts: [
      new Date(data.period.start).toISOString().slice(0, 10),
      new Date(data.period.end).toISOString().slice(0, 10),
    ],
  })
}
