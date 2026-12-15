/**
 * PDF ABNT do Relatório de Chamados Zabbix.
 *
 * Mesmo motor do Fechamento de Período (exportAbntBlocksPdf em
 * monthly-client-pdf-writer.ts): blocos (cover/h2/para/table) paginados
 * atomicamente, capa da marca e rodapé comum.
 */
import type { Block } from '@/lib/monthly-client-pdf-blocks'
import type { CoverLine } from '@/lib/monthly-client-pdf-brand'
import type { ZabbixReportData } from '@/services/zabbix-report'

const nf = (v: number) => v.toLocaleString('pt-BR')

const fmtDateBR = (d: Date | string) =>
  new Date(d).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' })

const fmtDateTimeBR = (d: string) =>
  new Date(d).toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })

export function buildZabbixReportBlocks(data: ZabbixReportData): Block[] {
  const { summary } = data

  const coverLines: CoverLine[] = [
    { kind: 'header', text: 'LÓGOS AITSM — Sistema Inteligente de Chamados' },
    { kind: 'title', text: 'Relatório de Chamados Zabbix' },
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
        `Este relatório apura os chamados abertos automaticamente pela integração Zabbix ` +
        `(chamados com origem "Zabbix") no período de ${fmtDateBR(data.period.start)} a ` +
        `${fmtDateBR(data.period.end)}. São apresentados os totais do período, a distribuição ` +
        `por prioridade, por fila e por categoria, os hosts mais afetados, os gatilhos (triggers) ` +
        `mais frequentes, a taxa de deduplicação dos eventos recebidos e a lista dos chamados ` +
        `gerados, para acompanhamento e auditoria do monitoramento.`,
    },
    { type: 'h2', text: '1 TOTAIS DO PERÍODO' },
    {
      type: 'table',
      caption: 'Tabela 1 — Totais de chamados e eventos Zabbix no período',
      headers: ['Indicador', 'Valor'],
      rows: [
        ['Chamados Zabbix criados', nf(summary.totalTickets)],
        ['Eventos recebidos (log de ingestão)', nf(summary.totalEvents)],
        ['Eventos que abriram chamado novo', nf(summary.autoOpened)],
        ['Eventos deduplicados (agrupados em chamado aberto)', nf(summary.dedupedEvents)],
        ['Eventos de resolução (RESOLVED)', nf(summary.resolvedEvents)],
        ['Erros de ingestão', nf(summary.errors)],
        ['Taxa de deduplicação', summary.totalEvents > 0 ? `${nf(summary.dedupeRatePct)}%` : '—'],
      ],
      source: 'Fonte: elaborado pelo sistema LÓGOS AITSM (coleções tickets e zabbix_ingest_log).',
    },
    {
      type: 'para',
      text:
        'Como ler a deduplicação: cada evento Zabbix recebido é registrado no log de ingestão. ' +
        'Quando o mesmo host e gatilho já possuem chamado aberto, o evento é anexado como ' +
        'acompanhamento no chamado existente (deduplicado) em vez de abrir chamado novo. A taxa ' +
        'de deduplicação mostra a proporção de eventos relevantes que foram agrupados; quando o ' +
        'log de ingestão não está acessível ao usuário, os indicadores de eventos aparecem ' +
        'zerados e a apuração segue apenas com os chamados.',
    },
  ]

  const distBlock = (
    section: string,
    tableNum: number,
    caption: string,
    rows: { label: string; count: number }[],
    total: number,
    source: string,
  ): Block[] => {
    const body: Block[] = [{ type: 'h2', text: section }]
    if (rows.length === 0) {
      body.push({ type: 'para', text: 'Nenhum registro no período apurado.' })
    } else {
      body.push({
        type: 'table',
        caption: `Tabela ${tableNum} — ${caption}`,
        headers: ['Item', 'Chamados', '% do total'],
        rows: rows.map((r) => [
          r.label,
          nf(r.count),
          total > 0 ? `${nf(Math.round((r.count / total) * 1000) / 10)}%` : '—',
        ]),
        source,
      })
    }
    return body
  }

  blocks.push(
    ...distBlock(
      '2 DISTRIBUIÇÃO POR PRIORIDADE',
      2,
      'Chamados Zabbix por prioridade',
      data.byPriorityRows,
      summary.totalTickets,
      'Fonte: elaborado pelo sistema LÓGOS AITSM (chamados com origem Zabbix).',
    ),
    ...distBlock(
      '3 DISTRIBUIÇÃO POR FILA',
      3,
      'Chamados Zabbix por fila de atendimento',
      data.byQueueRows,
      summary.totalTickets,
      'Fonte: elaborado pelo sistema LÓGOS AITSM (fila de cada chamado).',
    ),
    ...distBlock(
      '4 DISTRIBUIÇÃO POR CATEGORIA',
      4,
      'Chamados Zabbix por categoria de atividade',
      data.byCategoryRows,
      summary.totalTickets,
      'Fonte: elaborado pelo sistema LÓGOS AITSM (categoria de cada chamado).',
    ),
    ...distBlock(
      '5 HOSTS MAIS AFETADOS',
      5,
      'Hosts (dispositivos monitorados) com mais chamados no período',
      data.topHosts,
      summary.totalTickets,
      'Fonte: elaborado pelo sistema LÓGOS AITSM (host informado pelo webhook Zabbix).',
    ),
    ...distBlock(
      '6 GATILHOS MAIS FREQUENTES',
      6,
      'Gatilhos (triggers) do Zabbix com mais chamados no período',
      data.topTriggers,
      summary.totalTickets,
      'Fonte: elaborado pelo sistema LÓGOS AITSM (trigger informado pelo webhook Zabbix).',
    ),
  )

  blocks.push({ type: 'h2', text: '7 CHAMADOS DO PERÍODO' })
  if (data.tickets.length === 0) {
    blocks.push({ type: 'para', text: 'Nenhum chamado Zabbix no período selecionado.' })
  } else {
    blocks.push({
      type: 'table',
      caption: `Tabela 7 — Chamados Zabbix linha a linha (${nf(data.tickets.length)} registros)`,
      headers: ['Chamado', 'Título', 'Prioridade', 'Status', 'Host', 'Abertura'],
      rows: data.tickets.map((t) => [
        t.number || '—',
        t.title || '—',
        t.priority,
        t.status || '—',
        t.device || '—',
        fmtDateTimeBR(t.createdAt),
      ]),
      source:
        'Fonte: elaborado pelo sistema LÓGOS AITSM. A ficha completa de cada chamado está ' +
        'disponível no módulo de Chamados do sistema.',
    })
    blocks.push({
      type: 'para',
      text:
        'A lista acima apresenta os chamados na ordem decrescente de abertura. Para consultar o ' +
        'histórico completo de interações, acompanhamentos e SLA de cada chamado, utilize a ficha ' +
        'do chamado no módulo de Chamados (menu Chamados), pesquisando pelo número indicado.',
    })
  }

  return blocks
}

export async function exportZabbixReportPdf(data: ZabbixReportData): Promise<string> {
  const { exportAbntBlocksPdf } = await import('@/lib/monthly-client-pdf-writer')
  return exportAbntBlocksPdf(buildZabbixReportBlocks(data), {
    title: 'Relatório de Chamados Zabbix',
    subject: 'Apuração de chamados abertos pela integração Zabbix (ABNT)',
    headerLabel: 'RELATÓRIO DE CHAMADOS ZABBIX',
    fileStem: 'relatorio-chamados-zabbix',
    fileParts: [
      new Date(data.period.start).toISOString().slice(0, 10),
      new Date(data.period.end).toISOString().slice(0, 10),
    ],
  })
}
