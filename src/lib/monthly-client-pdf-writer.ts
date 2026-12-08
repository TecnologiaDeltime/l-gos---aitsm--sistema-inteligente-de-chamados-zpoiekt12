/**
 * MOTOR DE LAYOUT — PDF RICO do Relatório Mensal do Cliente (LÓGOS AITSM).
 *
 * Conserta o bug reportado ("as escritas invadindo as imagens, ou saindo das
 * imagens, texto sem formatação") com um layout DETERMINÍSTICO:
 *
 *  1. Fonte única de verdade de medidas: cada PageItem carrega `advance` —
 *     o espaço exato (mm) que o item ocupa. O render usa SEMPRE `advance`
 *     para avançar o cursor; quem calcula `advance` é o mesmo layout que
 *     decide o que cabe na página. Nunca mais há divergência layout×render.
 *  2. Gráficos em blocos atômicos exclusivos: cada item de gráfico ocupa uma
 *     faixa própria (título → plot → rótulos → fonte), com `chartHeight`
 *     calculado pelas MESMAS constantes do desenho (drawMonthlyChart).
 *  3. Quebra de linha MEDIDA de verdade (doc.splitTextToSize com a fonte e
 *     a largura exatas em que a linha será desenhada).
 *  4. Justificação correta: o parágrafo é emitido de UMA VEZ com
 *     align:'justify' + maxWidth — jsPDF justifica todas as linhas menos a
 *     última (desenhar linha a linha tornava cada linha a "última" e o
 *     texto saía alinhado à esquerda, sem formatação).
 *  5. Paginação por blocos indivisíveis mantida (v0.0.491): parágrafos
 *     atravessam páginas apenas ENTRE linhas com mínimo de 2 linhas de cada
 *     lado; tabelas apenas ENTRE linhas de dados, repetindo o cabeçalho;
 *     títulos nunca órfãos; páginas vazias descartadas.
 */

import { buildMonthlyClientTextDom } from '@/lib/monthly-client-pdf-text'
import {
  buildMonthlyKpiCards,
  buildMonthlyChartSpecs,
  type MonthlyChartSpec,
} from '@/lib/monthly-client-rich-doc'
import { extractBlocks, type Block } from '@/lib/monthly-client-pdf-blocks'
import { drawMonthlyChart, chartBlockMetrics } from '@/lib/monthly-client-pdf-charts'
import {
  renderBrandCover,
  renderKpiCards,
  KPI_ROW_TOTAL,
  type CoverLine,
  type KpiCardData,
  type CoverLogo,
} from '@/lib/monthly-client-pdf-brand'
import { getDesignSettings } from '@/services/design-settings'
import pb from '@/lib/pocketbase/client'

const CDN_JSPDF = 'https://cdn.jsdelivr.net/npm/jspdf@2.5.2/dist/jspdf.umd.min.js'

type Progress = (stage: 'load' | 'compose' | 'download') => void

export interface ExportMonthlyClientTextPdfOptions {
  reportData: unknown
  monthKey: string
  onProgress?: Progress
}

declare global {
  interface Window {
    jspdf?: { jsPDF: any }
  }
}

const AMBER = '#D97706'
const GRAPHITE = '#17181C'

/* ------------------------------------------------------------------ */
/* Normalização de texto para as fontes padrão do jsPDF (WinAnsi)      */
/* ------------------------------------------------------------------ */

/** jsPDF (fontes padrão, WinAnsi) não possui o glifo U+2212 (−). */
const winAnsi = (s: string): string => (s || '').replace(/\u2212/g, '-')

/** Aplica a normalização a todos os textos dos blocos ANTES da medição —
 * assim o que é medido (splitTextToSize/getTextWidth) é exatamente o que
 * será desenhado. */
function sanitizeBlocks(blocks: Block[]): Block[] {
  return blocks.map((b): Block => {
    switch (b.type) {
      case 'cover':
        return { ...b, lines: b.lines.map((l) => ({ ...l, text: winAnsi(l.text) })) }
      case 'table':
        return {
          ...b,
          caption: winAnsi(b.caption),
          headers: b.headers.map(winAnsi),
          rows: b.rows.map((r) => r.map(winAnsi)),
          source: winAnsi(b.source),
        }
      default:
        return { ...b, text: winAnsi(b.text) }
    }
  })
}

/** Normalização WinAnsi para specs de gráfico (desenho direto no jsPDF). */
function sanitizeChartSpecs(specs: Record<number, MonthlyChartSpec>) {
  const out: Record<number, MonthlyChartSpec> = {}
  Object.entries(specs).forEach(([k, spec]) => {
    const clean: MonthlyChartSpec = {
      ...spec,
      caption: winAnsi(spec.caption),
      source: winAnsi(spec.source),
    } as MonthlyChartSpec
    if ('seriesA' in spec) {
      ;(clean as any).seriesA = winAnsi(spec.seriesA)
      ;(clean as any).seriesB = winAnsi(spec.seriesB)
    }
    if ('seriesHours' in spec) {
      ;(clean as any).seriesHours = winAnsi(spec.seriesHours)
      ;(clean as any).seriesTickets = winAnsi(spec.seriesTickets)
    }
    if ('centerLabel' in spec) {
      ;(clean as any).centerLabel = winAnsi(spec.centerLabel)
      ;(clean as any).centerSub = winAnsi(spec.centerSub)
    }
    if ('categories' in spec) {
      ;(clean as any).categories = spec.categories.map((c) => ({
        ...c,
        label: winAnsi(c.label),
      }))
    }
    if ('items' in spec) {
      ;(clean as any).items = spec.items.map((i) => ({ ...i, label: winAnsi(i.label) }))
    }
    if ('points' in spec) {
      ;(clean as any).points = spec.points.map((p) => ({ ...p, label: winAnsi(p.label) }))
    }
    out[Number(k)] = clean
  })
  return out
}

/* ------------------------------------------------------------------ */
/* Métricas e constantes de layout                                     */
/* ------------------------------------------------------------------ */

// A4 com margens ABNT NBR 14724: esquerda 30 mm; superior/direita/inferior 20 mm.
const PAGE_W = 210
const PAGE_H = 297
const M_LEFT = 30
const M_RIGHT = 20
const M_TOP = 20
const M_BOTTOM = 20
const CONTENT_W = PAGE_W - M_LEFT - M_RIGHT
const CONTENT_BOTTOM = PAGE_H - M_BOTTOM
const HEADER_H = 14 // área do cabeçalho vetorial (páginas após a capa)

const BODY_SIZE = 12 // pt (padrão ABNT)
const TABLE_SIZE = 9 // pt
const H2_SIZE = 13
const H3_SIZE = 12

const PT_TO_MM = 25.4 / 72

const INDENT = 12.7 // recuo de 1,25 cm da primeira linha do parágrafo (ABNT)
const H2_GAP_AFTER = 3 // mm após título de seção
const H3_GAP_AFTER = 2.5 // mm após subtítulo
const PARA_GAP = 4 // mm após o bloco de parágrafo
const KPI_GAP_AFTER = 4 // mm após a faixa de KPI
const CHART_GAP_AFTER = 4 // mm após o bloco de gráfico
const TABLE_GAP_AFTER = 4 // mm após o bloco de tabela

interface PlacedLine {
  text: string
  x: number
  size: number
  style: 'normal' | 'bold' | 'italic' | 'bolditalic'
  justify: boolean
  width: number // largura disponível para justificar
}

/** Linhas do mesmo parágrafo que caem na MESMA página: um "parágrafo-partes". */
interface PlacedPara {
  lines: PlacedLine[]
  height: number
  gapAfter: number
}

interface PlacedCell {
  lines: string[]
  size: number
}

interface PlacedTable {
  caption: string | null
  headers: PlacedCell[]
  headerH: number
  rows: PlacedCell[][]
  rowHeights: number[]
  colWidths: number[]
  source: string | null
  height: number
}

interface PlacedKpi {
  cards: KpiCardData[]
  height: number
}

interface PlacedChart {
  spec: MonthlyChartSpec
  height: number
}

type PageItem =
  | { kind: 'para'; paras: PlacedPara[]; advance: number } // soma exata de heights+gaps internos
  | { kind: 'table'; table: PlacedTable; advance: number }
  | { kind: 'kpi'; kpi: PlacedKpi; advance: number }
  | { kind: 'chart'; chart: PlacedChart; advance: number }

interface Page {
  isCover: boolean
  items: PageItem[]
}

/* ------------------------------------------------------------------ */
/* Utilidades de medida (fonte do próprio PDF)                         */
/* ------------------------------------------------------------------ */

function setFont(
  doc: any,
  style: PlacedLine['style'],
  size: number,
  family: 'times' | 'helvetica' = 'times',
) {
  const variant =
    style === 'bold'
      ? 'bold'
      : style === 'italic'
        ? 'italic'
        : style === 'bolditalic'
          ? 'bolditalic'
          : 'normal'
  doc.setFont(family, variant)
  doc.setFontSize(size)
}

/**
 * Quebra de linha com largura POR LINHA: a 1ª linha mede com o recuo ABNT e
 * as seguintes com a largura TOTAL da mancha. O splitTextToSize não suporta
 * larguras variáveis dentro do mesmo parágrafo, então a quebra é feita
 * palavra a palavra com getTextWidth — cada linha nasce com a largura exata
 * em que será desenhada (era aqui que o texto "saía da formatação": todas
 * as linhas eram medidas/desenhadas com a largura da 1ª linha).
 */
function wrapMeasured(
  doc: any,
  text: string,
  firstW: number,
  restW: number,
  size: number,
  style: PlacedLine['style'],
): string[] {
  setFont(doc, style, size)
  const words = String(text).split(/\s+/).filter(Boolean)
  const lines: string[] = []
  let cur = ''
  let w = firstW
  for (const word of words) {
    const cand = cur ? `${cur} ${word}` : word
    if (!cur || doc.getTextWidth(cand) <= w) {
      cur = cand
    } else {
      lines.push(cur)
      cur = word
      w = restW
    }
  }
  if (cur) lines.push(cur)
  return lines
}

/** Quebra de linha MEDIDA de verdade com a fonte/largura exatas do desenho. */
function measureLines(
  doc: any,
  text: string,
  widthMm: number,
  size: number,
  style: PlacedLine['style'],
  family: 'times' | 'helvetica' = 'times',
): string[] {
  setFont(doc, style, size, family)
  return doc.splitTextToSize(text, widthMm) as string[]
}

/** Reduz o texto até caber na largura (mm) com a fonte corrente (última
 * defesa: palavra única mais larga que a célula — ex. e-mails longos —
 * nunca invade a coluna vizinha). */
function fitCell(doc: any, text: string, maxW: number): string {
  let t = text || ''
  if (doc.getTextWidth(t) <= maxW) return t
  while (t.length > 1 && doc.getTextWidth(t + '…') > maxW) t = t.slice(0, -1)
  return t + '…'
}

function lineH(sizePt: number): number {
  return sizePt * PT_TO_MM * 1.5
}

/* ------------------------------------------------------------------ */
/* Layout — coloca blocos em páginas; cada item sabe o seu `advance`   */
/* ------------------------------------------------------------------ */

function layout(
  doc: any,
  blocks: Block[],
  kpiCards: KpiCardData[],
  charts: Record<number, MonthlyChartSpec>,
): Page[] {
  const pages: Page[] = []
  let current: PageItem[] = []
  let y = M_TOP + HEADER_H
  let kpiPlaced = false

  const pushPage = (isCover = false) => {
    pages.push({ isCover, items: current })
    current = []
    y = M_TOP + HEADER_H
  }

  const remaining = () => CONTENT_BOTTOM - y

  const pushParaPart = (p: PlacedPara) => {
    current.push({ kind: 'para', paras: [p], advance: p.height + p.gapAfter })
  }

  blocks.forEach((block) => {
    switch (block.type) {
      case 'cover': {
        pushPage()
        pages.push({ isCover: true, items: [] })
        kpiPlaced = false
        return
      }
      case 'h2':
      case 'h3': {
        const size = block.type === 'h2' ? H2_SIZE : H3_SIZE
        const lines = measureLines(doc, block.text.toUpperCase(), CONTENT_W, size, 'bold')
        const h = lines.length * lineH(size)
        const gapAfter = block.type === 'h2' ? H2_GAP_AFTER : H3_GAP_AFTER
        // Título nunca órfão: antes dos cards de KPI (primeira seção), exige
        // espaço para título + faixa de indicadores; depois, para título +
        // ~3 linhas de texto.
        const kpiNeed = kpiCards.length > 0 && !kpiPlaced ? KPI_ROW_TOTAL : 3 * lineH(BODY_SIZE)
        const orphanNeed = h + gapAfter + kpiNeed
        if (orphanNeed > remaining()) pushPage()
        const placed: PlacedLine[] = lines.map((text, i) => ({
          text,
          x: M_LEFT,
          size,
          style: 'bold',
          justify: false,
          width: CONTENT_W,
        }))
        // Um "para" de uma linha só, sem justify, com gap próprio.
        pushParaPart({ lines: placed, height: h, gapAfter })
        y += h + gapAfter
        // Gráfico vetorial da seção "N." — bloco ATÔMICO exclusivo logo após
        // o título: se não couber no restante da página, move INTEIRO para a
        // próxima (nunca sobrepõe nada, nunca é cortado).
        const m = /^(\d+)\s*\./.exec(block.text.trim())
        if (m) {
          const spec = charts[Number(m[1])]
          if (spec) {
            const ch = chartBlockMetrics(spec).totalHeight
            if (ch > remaining()) pushPage()
            current.push({
              kind: 'chart',
              chart: { spec, height: ch },
              advance: ch + CHART_GAP_AFTER,
            })
            y += ch + CHART_GAP_AFTER
          }
        }
        return
      }
      case 'para':
      case 'note': {
        const isNote = block.type === 'note'
        const size = isNote ? BODY_SIZE - 1 : BODY_SIZE
        const style: PlacedLine['style'] = isNote ? 'italic' : 'normal'
        // ABNT: 1ª linha com recuo de 1,25 cm; as demais ocupam a largura
        // TOTAL da mancha. Cada linha é medida com a largura em que será
        // desenhada — justificando até a margem direita de verdade.
        const firstW = isNote ? CONTENT_W : CONTENT_W - INDENT
        const restW = CONTENT_W
        const lines = wrapMeasured(doc, block.text, firstW, restW, size, style)
        const lh = lineH(size)
        // Cards de KPI (Sumário Executivo) na primeira página de conteúdo:
        // bloco atômico — se não couber, abre página nova antes. Sem cards
        // (relatório sem dados), a faixa não é desenhada.
        if (!kpiPlaced) {
          if (kpiCards.length > 0) {
            if (KPI_ROW_TOTAL > remaining()) pushPage()
            current.push({
              kind: 'kpi',
              kpi: { cards: kpiCards, height: KPI_ROW_TOTAL },
              advance: KPI_ROW_TOTAL + KPI_GAP_AFTER,
            })
            y += KPI_ROW_TOTAL + KPI_GAP_AFTER
          }
          kpiPlaced = true
        }
        if (lines.length === 0) return
        let idx = 0
        while (idx < lines.length) {
          const avail = Math.floor(remaining() / lh)
          if (avail < 2) {
            pushPage()
            continue
          }
          let take = Math.min(avail, lines.length - idx)
          // Controle de viúvas/órfãs: nunca deixar 1 linha isolada numa
          // página quando há mais linhas vindas; nunca levar menos de 2.
          const rest = lines.length - idx - take
          if (rest === 1) {
            if (take >= 3) take -= 1
            else {
              // Só caberiam 2 linhas aqui e sobraria 1 órfã: leva o resto
              // inteiro para a página seguinte.
              pushPage()
              continue
            }
          }
          if (take < 2 && lines.length - idx > 2) {
            pushPage()
            continue
          }
          const chunk = lines.slice(idx, idx + take)
          const isLast = idx + take >= lines.length
          const placed: PlacedLine[] = chunk.map((text, i) => {
            const isFirstLine = idx === 0 && i === 0 && !isNote
            return {
              text,
              x: isFirstLine ? M_LEFT + INDENT : M_LEFT,
              size,
              style,
              // Justifica todas as linhas MENOS a última do parágrafo inteiro
              // (uma linha curta justificada seria esticada até a margem).
              justify: !isNote && !(isLast && i === chunk.length - 1),
              width: isFirstLine ? firstW : restW,
            }
          })
          pushParaPart({
            lines: placed,
            height: chunk.length * lh,
            gapAfter: isLast ? PARA_GAP : 0,
          })
          y += chunk.length * lh + (isLast ? PARA_GAP : 0)
          idx += take
          if (idx < lines.length) pushPage()
        }
        return
      }
      case 'table': {
        const { caption, headers, rows, source } = block
        // Larguras proporcionais ao maior conteúdo de cada coluna. As medidas
        // usam a MESMA fonte do desenho (helvetica — Times é mais estreita e
        // faria o texto medido invadir a coluna vizinha ao ser desenhado).
        doc.setFont('helvetica', 'normal')
        doc.setFontSize(TABLE_SIZE)
        const weights = headers.map((h, c) => {
          let w = Math.max(4, doc.getTextWidth(h || '—'))
          rows.forEach((r) => {
            w = Math.max(w, doc.getTextWidth((r[c] || '—') as string))
          })
          return w
        })
        const sum = weights.reduce((a, b) => a + b, 0) || 1
        const minW = Math.min(24, CONTENT_W / 2)
        const colWidths = weights.map((w) => Math.max(minW, (CONTENT_W * w) / sum))
        // Garante que a soma não exceda a largura útil (normaliza se exceder).
        const wSum = colWidths.reduce((a, b) => a + b, 0)
        if (wSum > CONTENT_W) {
          const k = CONTENT_W / wSum
          for (let c = 0; c < colWidths.length; c++) colWidths[c] *= k
        }

        // Cada linha medida passa por fitCell: palavra única mais larga que a
        // célula (ex. e-mails longos) é truncada com reticências em vez de
        // invadir a coluna vizinha.
        const cellLines = (text: string, width: number, style: PlacedLine['style'] = 'normal') => {
          const inner = width - 3
          return measureLines(doc, text || '—', inner, TABLE_SIZE, style, 'helvetica').map((l) =>
            fitCell(doc, l, inner),
          )
        }
        const headerCells = headers.map((h, c) => cellLines(h, colWidths[c], 'bold'))
        const headerH = Math.max(...headerCells.map((l) => l.length)) * lineH(TABLE_SIZE) + 2.5

        const bodyRows = rows.length > 0 ? rows : [headers.map(() => '—')]
        const dataCells = bodyRows.map((r) => r.map((cell, c) => cellLines(cell, colWidths[c])))
        const rowHeights = dataCells.map(
          (cells) => Math.max(...cells.map((l) => l.length)) * lineH(TABLE_SIZE) + 1.5,
        )

        // Quebra as linhas de dados em grupos que caibam na página.
        const groups: { start: number; end: number }[] = []
        let start = 0
        let acc = 0
        const maxRowsH = () =>
          remaining() - headerH - (caption ? lineH(TABLE_SIZE) + 1 : 0) - (source ? 6 : 0)
        bodyRows.forEach((_, r) => {
          const rh = rowHeights[r]
          if (acc + rh > maxRowsH() && r > start) {
            groups.push({ start, end: r })
            start = r
            acc = 0
          }
          acc += rh
        })
        groups.push({ start, end: bodyRows.length })

        groups.forEach((g, gi) => {
          // Legenda + cabeçalho + ao menos 1 linha juntos.
          const need =
            headerH +
            (caption && gi === 0 ? lineH(TABLE_SIZE) + 1 : 0) +
            (source && gi === groups.length - 1 ? 6 : 0) +
            Math.min(rowHeights[g.start] ?? 0, remaining())
          if (need > remaining()) pushPage()

          const sliceCells = dataCells.slice(g.start, g.end)
          const sliceHeights = rowHeights.slice(g.start, g.end)
          const height =
            headerH +
            sliceHeights.reduce((a, b) => a + b, 0) +
            (caption && gi === 0 ? lineH(TABLE_SIZE) + 1 : 0) +
            (source && gi === groups.length - 1 ? 6 : 0)
          current.push({
            kind: 'table',
            table: {
              caption: caption && gi === 0 ? caption : null,
              headers: headerCells.map((lines) => ({ lines, size: TABLE_SIZE })),
              headerH,
              rows: sliceCells.map((row) => row.map((lines) => ({ lines, size: TABLE_SIZE }))),
              rowHeights: sliceHeights,
              colWidths,
              source: source && gi === groups.length - 1 ? source : null,
              height,
            },
            advance: height + TABLE_GAP_AFTER,
          })
          y += height + TABLE_GAP_AFTER
        })
        return
      }
    }
  })

  pushPage()
  // Remove páginas vazias acidentais (a capa é a primeira; páginas de
  // conteúdo sem itens — em branco — nunca entram no PDF final).
  return pages.filter((p) => p.isCover || p.items.length > 0)
}

/* ------------------------------------------------------------------ */
/* Render — consome os MESMOS avanços calculados no layout             */
/* ------------------------------------------------------------------ */

function renderTable(doc: any, table: PlacedTable, yTop: number): number {
  let y = yTop
  if (table.caption) {
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(TABLE_SIZE - 0.5)
    doc.setTextColor(23, 24, 28)
    doc.text(table.caption, M_LEFT, y)
    y += lineH(TABLE_SIZE) + 1
  }
  // Cabeçalho da marca (grafite com texto âmbar-claro)
  const headerBoxTop = y - lineH(TABLE_SIZE) + 1.5
  doc.setFillColor(23, 24, 28)
  doc.setDrawColor(217, 119, 6)
  doc.rect(M_LEFT, headerBoxTop, CONTENT_W, table.headerH - 1, 'FD')
  let x = M_LEFT
  table.headers.forEach((cell, c) => {
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(TABLE_SIZE)
    doc.setTextColor(252, 211, 77)
    cell.lines.forEach((t, i) => {
      doc.text(t, x + 1.5, y + i * lineH(TABLE_SIZE))
    })
    x += table.colWidths[c]
  })
  y += table.headerH
  // Linhas com zebra âmbar-claro
  table.rows.forEach((cells, r) => {
    const rh = table.rowHeights[r]
    const rowTop = y - lineH(TABLE_SIZE) + 1.5
    if (r % 2 === 1) {
      doc.setFillColor(253, 246, 234)
      doc.rect(M_LEFT, rowTop, CONTENT_W, rh, 'F')
    }
    doc.setDrawColor(217, 119, 6)
    doc.setLineWidth(0.2)
    doc.line(M_LEFT, rowTop, M_LEFT + CONTENT_W, rowTop)
    let cx = M_LEFT
    cells.forEach((cell, c) => {
      doc.setFont('helvetica', 'normal')
      doc.setFontSize(TABLE_SIZE)
      doc.setTextColor(31, 33, 38)
      cell.lines.forEach((t, i) => {
        doc.text(t, cx + 1.5, y + i * lineH(TABLE_SIZE))
      })
      cx += table.colWidths[c]
    })
    y += rh
  })
  doc.line(M_LEFT, y - lineH(TABLE_SIZE) + 1.5, M_LEFT + CONTENT_W, y - lineH(TABLE_SIZE) + 1.5)
  // Colunas verticais (da primeira linha ao fechamento)
  let vx = M_LEFT
  const tableTop = yTop + (table.caption ? lineH(TABLE_SIZE) + 1 : 0) - lineH(TABLE_SIZE) + 1.5
  const tableBottom = y - lineH(TABLE_SIZE) + 1.5
  doc.line(vx, tableTop, vx, tableBottom)
  table.colWidths.forEach((w) => {
    vx += w
    doc.line(vx, tableTop, vx, tableBottom)
  })
  if (table.source) {
    doc.setFont('helvetica', 'italic')
    doc.setFontSize(TABLE_SIZE - 1)
    doc.setTextColor(107, 114, 128)
    doc.text(table.source, M_LEFT, y + 1)
    y += 6
  }
  return y
}

/** Desenha os parágrafos de UMA página com jsPDF justify de verdade. */
function renderPara(doc: any, p: PlacedPara, yTop: number): number {
  let y = yTop
  p.lines.forEach((ln, i) => {
    setFont(doc, ln.style, ln.size)
    if (ln.justify) {
      // Última linha do parágrafo-partes NÃO se justifica (senão o jsPDF
      // estica uma linha curta até a margem). Todas as anteriores são
      // justificadas com maxWidth — é isso que alinha as duas margens.
      const isLastLine = i === p.lines.length - 1
      doc.text(ln.text, ln.x, y, {
        align: isLastLine ? 'left' : 'justify',
        maxWidth: ln.width,
      })
    } else {
      doc.text(ln.text, ln.x, y)
    }
    y += lineH(ln.size)
  })
  return y + p.gapAfter
}

function renderPageItems(doc: any, page: Page) {
  let y = M_TOP + HEADER_H
  page.items.forEach((item) => {
    if (item.kind === 'para') {
      item.paras.forEach((p) => {
        y = renderPara(doc, p, y)
      })
    } else if (item.kind === 'table') {
      y = renderTable(doc, item.table, y) + TABLE_GAP_AFTER
    } else if (item.kind === 'kpi') {
      y = renderKpiCards(doc, item.kpi.cards, M_LEFT, y, CONTENT_W) + KPI_GAP_AFTER
    } else if (item.kind === 'chart') {
      // Gráfico vetorial atômico: desenho e `advance` usam as MESMAS
      // constantes de chartBlockMetrics — faixa exclusiva do gráfico.
      const ch = chartBlockMetrics(item.chart.spec).totalHeight
      drawMonthlyChart(doc, item.chart.spec, M_LEFT, y, CONTENT_W)
      y += ch + CHART_GAP_AFTER
    }
  })
}

function renderChrome(
  doc: any,
  pageIndex: number,
  totalPages: number,
  companyLabel: string,
  periodLabel: string,
  isCover: boolean,
  headerLabel = 'RELATÓRIO MENSAL DE ATENDIMENTO',
) {
  if (isCover) {
    // Rodapé discreto na capa escura
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(8)
    doc.setTextColor(156, 163, 175)
    doc.text('Documento gerado por LÓGOS AITSM', PAGE_W / 2, PAGE_H - 6, { align: 'center' })
    return
  }
  // Cabeçalho
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(8)
  doc.setTextColor(217, 119, 6)
  doc.text(headerLabel, M_LEFT, M_TOP + 3)
  doc.setFont('helvetica', 'normal')
  doc.setTextColor(23, 24, 28)
  doc.setFontSize(7.5)
  const right = [companyLabel, periodLabel].filter(Boolean).join(' — ')
  if (right) doc.text(right, PAGE_W - M_RIGHT, M_TOP + 3, { align: 'right' })
  doc.setDrawColor(252, 211, 77)
  doc.setLineWidth(0.4)
  doc.line(M_LEFT, M_TOP + 5.5, PAGE_W - M_RIGHT, M_TOP + 5.5)
  // Rodapé
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(8)
  doc.setTextColor(107, 114, 128)
  doc.text('Documento gerado por LÓGOS AITSM', M_LEFT, PAGE_H - M_BOTTOM + 6)
  doc.text(`Página ${pageIndex + 1} de ${totalPages}`, PAGE_W - M_RIGHT, PAGE_H - M_BOTTOM + 6, {
    align: 'right',
  })
}

/* ------------------------------------------------------------------ */
/* Exportação                                                          */
/* ------------------------------------------------------------------ */

function loadScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[data-src="${src}"]`)
    if (existing) {
      if (existing.dataset.loaded === '1') return resolve()
      existing.addEventListener('load', () => resolve(), { once: true })
      existing.addEventListener('error', () => reject(new Error('Falha ao carregar ' + src)), {
        once: true,
      })
      return
    }
    const s = document.createElement('script')
    s.src = src
    s.async = true
    s.dataset.src = src
    s.addEventListener('load', () => {
      s.dataset.loaded = '1'
      resolve()
    })
    s.addEventListener('error', () => reject(new Error('Falha ao carregar ' + src)))
    document.head.appendChild(s)
  })
}

/**
 * Carrega o logotipo cadastrado na gestão de logotipos (design_settings:
 * report_logo com fallback para logo) e o converte para data URL ANTES da
 * montagem do PDF — assim a imagem nunca sai em branco por não ter carregado.
 * PNG/JPEG entram nativos no jsPDF (PNG preserva fundo transparente);
 * SVG/WEBP são re-encodados para PNG via canvas. Sem logo, devolve null e a
 * capa é gerada normalmente sem imagem.
 */
async function loadCoverLogo(): Promise<CoverLogo | null> {
  try {
    const settings = await getDesignSettings()
    const fileName = settings?.report_logo || settings?.logo
    if (!settings?.id || !fileName) return null

    let url = settings.report_logo ? settings.report_logo_url : settings.logo_url
    if (!url) {
      url = pb.files.getURL({ id: settings.id, collectionName: 'design_settings' } as any, fileName)
    }
    if (!url) return null

    // fetch com credenciais (mesma origem do PocketBase) → blob → data URL.
    let blob: Blob | null = null
    try {
      const response = await fetch(url, { credentials: 'include' })
      if (response.ok) blob = await response.blob()
    } catch {
      /* tenta via <img> abaixo */
    }

    let dataUrl = ''
    let format: 'PNG' | 'JPEG' = 'PNG'

    if (blob && /^image\/(png|jpe?g)$/i.test(blob.type)) {
      // Formato nativo do jsPDF: data URL direto, sem re-encode.
      dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result || ''))
        reader.onerror = () => reject(new Error('Falha ao ler o logotipo.'))
        reader.readAsDataURL(blob as Blob)
      })
      format = /jpe?g/i.test(blob.type) ? 'JPEG' : 'PNG'
    } else {
      // SVG/WEBP (ou fetch bloqueado): decodifica via <img> e re-encoda em PNG
      // — exige que a imagem esteja DECODIFICADA (await img.decode) antes de
      // desenhar no canvas, senão sai em branco.
      dataUrl = await new Promise<string>((resolve, reject) => {
        const img = new Image()
        img.crossOrigin = 'anonymous'
        img.onload = () => resolve(img.src)
        img.onerror = () => reject(new Error('Falha ao carregar o logotipo.'))
        img.src = url as string
      })
      const img = new Image()
      img.crossOrigin = 'anonymous'
      img.src = dataUrl
      await img.decode()
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, img.naturalWidth || 300)
      canvas.height = Math.max(1, img.naturalHeight || 100)
      const ctx = canvas.getContext('2d')
      if (!ctx) return null
      ctx.drawImage(img, 0, 0)
      dataUrl = canvas.toDataURL('image/png')
      format = 'PNG'
    }

    if (!dataUrl || !dataUrl.startsWith('data:image/')) return null

    // Proporção real da imagem (sem depender do cache do browser).
    const aspect = await new Promise<number>((resolve) => {
      const probe = new Image()
      probe.onload = () =>
        resolve(probe.naturalHeight > 0 ? probe.naturalWidth / probe.naturalHeight : 0)
      probe.onerror = () => resolve(0)
      probe.src = dataUrl
    })
    if (!aspect || !isFinite(aspect) || aspect <= 0) return null

    return { dataUrl, format, aspect }
  } catch (err) {
    console.warn('Logo do relatório não carregado (PDF segue sem imagem):', err)
    return null
  }
}

function slugify(text: string): string {
  const map: Record<string, string> = {
    à: 'a',
    á: 'a',
    â: 'a',
    ã: 'a',
    ä: 'a',
    è: 'e',
    é: 'e',
    ê: 'e',
    ë: 'e',
    ì: 'i',
    í: 'i',
    î: 'i',
    ï: 'i',
    ò: 'o',
    ó: 'o',
    ô: 'o',
    õ: 'o',
    ö: 'o',
    ù: 'u',
    ú: 'u',
    û: 'u',
    ü: 'u',
    ç: 'c',
    ñ: 'n',
  }
  return text
    .toLowerCase()
    .replace(/[àáâãäèéêëìíîïòóôõöùúûüçñ]/g, (c) => map[c] || c)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
}

/**
 * Exportação ABNT GENÉRICA por blocos — usada pelo Relatório Individual do
 * Fechamento de Período (period-closing-pdf.ts). Recebe os blocos já
 * compostos (mesmo esquema do relatório mensal), roda o MESMO motor de
 * layout/paginação (v0.0.491) e o mesmo desenho de capa da marca, sem cards
 * de KPI nem gráficos.
 */
export interface AbntBlocksPdfOptions {
  title: string
  subject: string
  /** Rótulo fixo do cabeçalho nas páginas de conteúdo. */
  headerLabel: string
  fileStem: string
  /** Partes do nome do arquivo, higienizadas e unidas por "-". */
  fileParts: string[]
}

export async function exportAbntBlocksPdf(
  blocksInput: Block[],
  options: AbntBlocksPdfOptions,
): Promise<string> {
  if (!window.jspdf?.jsPDF) await loadScript(CDN_JSPDF)
  const JsPdfCtor = window.jspdf?.jsPDF
  if (!JsPdfCtor) {
    throw new Error(
      'Não foi possível carregar a biblioteca de geração de PDF (CDN indisponível). Verifique sua conexão e tente novamente.',
    )
  }

  // Logotipo da gestão de logotipos (mesmo pipeline do relatório mensal);
  // se falhar ou não existir, a capa é gerada normalmente sem imagem.
  const coverLogo = await loadCoverLogo()
  const blocks = sanitizeBlocks(blocksInput)

  const doc = new JsPdfCtor({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true })
  const pages = layout(doc, blocks, [], {})
  if (pages.length === 0) throw new Error('Falha ao montar as páginas do PDF.')

  doc.setProperties({
    title: options.title,
    subject: options.subject,
    creator: 'LÓGOS AITSM',
  })

  const totalPages = pages.length
  pages.forEach((page, i) => {
    if (i > 0) doc.addPage()
    if (page.isCover) {
      const cover = blocks.find((b) => b.type === 'cover') as
        | { type: 'cover'; lines: CoverLine[] }
        | undefined
      if (cover) renderBrandCover(doc, cover.lines, CONTENT_W, coverLogo)
    } else {
      renderPageItems(doc, page)
    }
    renderChrome(doc, i, totalPages, '', '', page.isCover, options.headerLabel)
  })

  const safe = (t: string) =>
    t
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .toLowerCase()
  const fileName = [options.fileStem, ...options.fileParts.map(safe)].filter(Boolean).join('-')
  doc.save(`${fileName}.pdf`)
  return fileName
}

export async function exportMonthlyClientTextPdf(
  options: ExportMonthlyClientTextPdfOptions,
): Promise<string> {
  const { reportData, monthKey, onProgress } = options
  onProgress?.('load')

  if (!window.jspdf?.jsPDF) await loadScript(CDN_JSPDF)
  const JsPdfCtor = window.jspdf?.jsPDF
  if (!JsPdfCtor) {
    throw new Error(
      'Não foi possível carregar a biblioteca de geração de PDF (CDN indisponível). Verifique sua conexão e tente novamente.',
    )
  }

  onProgress?.('compose')

  // Logotipo da gestão de logotipos (design_settings) carregado e convertido
  // para data URL ANTES da montagem — se falhar ou não existir, segue sem
  // imagem e a capa é gerada normalmente (nunca quebra a exportação).
  const coverLogo = await loadCoverLogo()

  // 1. Constrói o DOM textual (mesma fonte de dados da tela e do portal).
  const container = buildMonthlyClientTextDom(reportData, monthKey)
  container.style.position = 'fixed'
  container.style.left = '-30000px'
  container.style.top = '0'
  document.body.appendChild(container)
  try {
    const blocks = sanitizeBlocks(extractBlocks(container))
    if (blocks.length === 0) {
      throw new Error('Nenhum conteúdo textual disponível para exportar.')
    }

    // 2. Modelo rico: cards de KPI + specs de gráficos vetoriais.
    //    KPIs e gráficos são desenhados DIRETAMENTE (sem passar por
    //    sanitizeBlocks), então recebem aqui a MESMA normalização WinAnsi —
    //    varLabel/saldo emitem "−" (U+2212), glifo inexistente nas fontes
    //    padrão do jsPDF, que corrompia o texto desenhado.
    const kpiCards = buildMonthlyKpiCards(reportData).map((c) => ({
      label: winAnsi(c.label),
      value: winAnsi(c.value),
      sub: winAnsi(c.sub),
    }))
    const charts = sanitizeChartSpecs(buildMonthlyChartSpecs(reportData))

    // 3. Layout/paginação em A4 (mede com a própria fonte do PDF).
    const doc = new JsPdfCtor({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true })
    const pages = layout(doc, blocks, kpiCards, charts)
    if (pages.length === 0) throw new Error('Falha ao montar as páginas do PDF.')

    const d = (reportData || {}) as {
      periodLabel?: string
      company?: { trade_name?: string; legal_name?: string }
    }
    const companyLabel = d.company?.trade_name || d.company?.legal_name || ''
    const periodLabel = d.periodLabel || monthKey

    doc.setProperties({
      title: `Relatório Mensal — ${companyLabel || 'Cliente'} (${periodLabel})`,
      subject: 'Relatório Mensal de Atendimento Técnico (rico, vetorial)',
      creator: 'LÓGOS AITSM',
    })

    const totalPages = pages.length
    pages.forEach((page, i) => {
      if (i > 0) doc.addPage()
      if (page.isCover) {
        const cover = blocks.find((b) => b.type === 'cover') as
          | { type: 'cover'; lines: CoverLine[] }
          | undefined
        if (cover) renderBrandCover(doc, cover.lines, CONTENT_W, coverLogo)
      } else {
        renderPageItems(doc, page)
      }
      renderChrome(doc, i, totalPages, companyLabel, periodLabel, page.isCover)
    })

    // 4. Download
    onProgress?.('download')
    const fileName = `relatorio-mensal-${slugify(companyLabel || 'cliente')}-${monthKey}.pdf`
    doc.save(fileName)
    return fileName
  } finally {
    container.remove()
  }
}

export { AMBER, GRAPHITE, loadScript }
