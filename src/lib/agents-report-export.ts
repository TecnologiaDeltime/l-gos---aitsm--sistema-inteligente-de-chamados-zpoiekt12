/**
 * Exportação do RELATÓRIO DOS AGENTES (Painel de Agentes, /dashboard/agentes).
 *
 * Dois formatos, ambos a partir dos dados JÁ CARREGADOS no painel (respeitando
 * o filtro de período selecionado — nada é reconsultado do backend):
 *
 *  1. PDF — A4 retrato paginado, vetorial (jsPDF via CDN, mesmo padrão do
 *     Relatório Mensal do Cliente — monthly-client-pdf-writer.ts), com a
 *     identidade visual LÓGOS: capa branca com logo da gestão de logotipos
 *     (design_settings), faixa âmbar, cards de KPI, tabela por agente e
 *     tabela-resumo com a linha do tempo principal (ações de agentes).
 *
 *  2. Excel (.xlsx) — biblioteca xlsx já presente no projeto: aba "Agentes"
 *     (Agente, Status, Ações, % Atuação, % Acurácia, Última ação) + aba
 *     "Resumo e Ações" com os indicadores do período e o detalhe das ações
 *     (data/hora, agente, ação, origem, entidade).
 */

import { getDesignSettings } from '@/services/design-settings'
import pb from '@/lib/pocketbase/client'
import * as XLSX from 'xlsx'
import {
  ACCURACY_WINDOW_HOURS,
  type AgentStats,
  type AgentsDashboardData,
} from '@/services/audit-logs'

const CDN_JSPDF = 'https://cdn.jsdelivr.net/npm/jspdf@2.5.2/dist/jspdf.umd.min.js'

declare global {
  interface Window {
    jspdf?: { jsPDF: any }
  }
}

/* Cores oficiais do tema (mesmas do monthly-client-pdf-brand.ts) */
const DARK: [number, number, number] = [23, 24, 28] // #17181C
const AMBER: [number, number, number] = [217, 119, 6] // #D97706
const AMBER_LIGHT: [number, number, number] = [252, 211, 77] // #FCD34D
const AMBER_PALE: [number, number, number] = [254, 243, 226]
const INK: [number, number, number] = [31, 33, 38]
const GRAY: [number, number, number] = [107, 114, 128]
const GREEN: [number, number, number] = [16, 185, 129] // emerald-500
const WHITE: [number, number, number] = [255, 255, 255]

const PAGE_W = 210
const PAGE_H = 297
const M_LEFT = 14
const M_RIGHT = 14
const M_TOP = 16
const M_BOTTOM = 16
const CONTENT_W = PAGE_W - M_LEFT - M_RIGHT

function setFill(doc: any, c: [number, number, number]) {
  doc.setFillColor(c[0], c[1], c[2])
}
function setStroke(doc: any, c: [number, number, number]) {
  doc.setDrawColor(c[0], c[1], c[2])
}
function setTextColor(doc: any, c: [number, number, number]) {
  doc.setTextColor(c[0], c[1], c[2])
}
function font(doc: any, style: 'normal' | 'bold' | 'italic', size: number) {
  doc.setFont('helvetica', style)
  doc.setFontSize(size)
}
/** jsPDF (fontes padrão, WinAnsi) não possui o glifo U+2212 (−). */
const winAnsi = (s: string): string => (s || '').replace(/\u2212/g, '-')

interface CoverLogo {
  dataUrl: string
  format: 'PNG' | 'JPEG'
  aspect: number
}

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
 * Logotipo da gestão de logotipos (design_settings: report_logo com fallback
 * para logo) convertido para data URL — MESMA rotina de
 * monthly-client-pdf-writer.ts (loadCoverLogo), local para não acoplar o
 * motor do Relatório Mensal a este relatório. PNG/JPEG entram nativos no
 * jsPDF; SVG/WEBP são re-encodados para PNG via canvas. Sem logo, devolve
 * null e o relatório segue com o cabeçalho de texto da marca.
 */
async function loadReportLogo(): Promise<CoverLogo | null> {
  try {
    const settings = await getDesignSettings()
    const fileName = settings?.report_logo || settings?.logo
    if (!settings?.id || !fileName) return null

    let url = settings.report_logo ? settings.report_logo_url : settings.logo_url
    if (!url) {
      url = pb.files.getURL({ id: settings.id, collectionName: 'design_settings' } as any, fileName)
    }
    if (!url) return null

    let dataUrl = ''
    let format: 'PNG' | 'JPEG' = 'PNG'

    // fetch com credenciais (mesma origem do PocketBase) → blob → data URL.
    try {
      const response = await fetch(url, { credentials: 'include' })
      if (response.ok) {
        const blob = await response.blob()
        if (/^image\/(png|jpe?g)$/i.test(blob.type)) {
          dataUrl = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader()
            reader.onload = () => resolve(String(reader.result || ''))
            reader.onerror = () => reject(new Error('Falha ao ler o logotipo.'))
            reader.readAsDataURL(blob)
          })
          format = /jpe?g/i.test(blob.type) ? 'JPEG' : 'PNG'
        }
      }
    } catch {
      /* tenta via <img> abaixo */
    }

    if (!dataUrl) {
      // SVG/WEBP (ou fetch bloqueado): decodifica via <img> e re-encoda em PNG.
      await new Promise<void>((resolve, reject) => {
        const img = new Image()
        img.crossOrigin = 'anonymous'
        img.onload = () => resolve()
        img.onerror = () => reject(new Error('Falha ao carregar o logotipo.'))
        img.src = url as string
      })
      const img = new Image()
      img.crossOrigin = 'anonymous'
      img.src = url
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

    const aspect = await new Promise<number>((resolve) => {
      const probe = new Image()
      probe.onload = () =>
        resolve(probe.naturalHeight > 0 ? probe.naturalWidth / probe.naturalHeight : 0)
      probe.onerror = () => resolve(0)
      probe.src = dataUrl
    })
    if (!aspect || !isFinite(aspect) || aspect <= 0) return null

    return { dataUrl, format, aspect }
  } catch {
    // Logo é opcional: sem ele o relatório segue com o header de texto.
    return null
  }
}

/* ------------------------------------------------------------------ */
/* Capa                                                                */
/* ------------------------------------------------------------------ */

function renderCover(doc: any, logo: CoverLogo | null, periodLabel: string, generatedAt: string) {
  setFill(doc, WHITE)
  doc.rect(0, 0, PAGE_W, PAGE_H, 'F')

  setFill(doc, AMBER)
  doc.rect(0, 0, PAGE_W, 2.4, 'F')
  setFill(doc, AMBER_LIGHT)
  doc.rect(0, PAGE_H - 1.6, PAGE_W, 1.6, 'F')

  // Logotipo centralizado acima do título (padrão renderBrandCover).
  let y = 60
  if (logo && isFinite(logo.aspect) && logo.aspect > 0) {
    const maxHMm = 22
    const maxWMm = 70
    let drawH = maxHMm
    let drawW = drawH * logo.aspect
    if (drawW > maxWMm) {
      drawW = maxWMm
      drawH = drawW / logo.aspect
    }
    doc.addImage(
      logo.dataUrl,
      logo.format,
      PAGE_W / 2 - drawW / 2,
      y,
      drawW,
      drawH,
      undefined,
      'FAST',
    )
    y = y + drawH + 10
  } else {
    // Sem imagem cadastrada: marca em texto (mesma assinatura da capa padrão).
    font(doc, 'bold', 16)
    setTextColor(doc, DARK)
    doc.text('LÓGOS AITSM', PAGE_W / 2, y + 10, { align: 'center' })
    y += 18
  }

  font(doc, 'bold', 10)
  setTextColor(doc, AMBER)
  doc.text('SISTEMA INTELIGENTE DE CHAMADOS', PAGE_W / 2, y, { align: 'center' })
  setStroke(doc, AMBER)
  doc.setLineWidth(0.8)
  doc.line(70, y + 3, 140, y + 3)

  font(doc, 'bold', 21)
  setTextColor(doc, DARK)
  doc.text('Relatório de Agentes', PAGE_W / 2, 148, { align: 'center' })

  font(doc, 'bold', 13)
  setTextColor(doc, AMBER)
  doc.text(periodLabel, PAGE_W / 2, 158, { align: 'center' })

  font(doc, 'normal', 10.5)
  setTextColor(doc, GRAY)
  doc.text(`Gerado em ${generatedAt}`, PAGE_W / 2, 168, { align: 'center' })
  doc.text(
    'Painel de Agentes & Automações — Log de Auditoria (origin agente/automação)',
    PAGE_W / 2,
    176,
    {
      align: 'center',
    },
  )

  font(doc, 'normal', 10)
  setTextColor(doc, GRAY)
  doc.text('Documento gerado por LÓGOS AITSM', PAGE_W / 2, PAGE_H - 20, { align: 'center' })
}

/* ------------------------------------------------------------------ */
/* Chrome das páginas de conteúdo (cabeçalho/rodapé ABNT)              */
/* ------------------------------------------------------------------ */

function renderChrome(doc: any, pageIndex: number, totalPages: number, periodLabel: string) {
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(8)
  setTextColor(doc, AMBER)
  doc.text('RELATÓRIO DE AGENTES', M_LEFT, M_TOP + 3)
  doc.setFont('helvetica', 'normal')
  setTextColor(doc, DARK)
  doc.setFontSize(7.5)
  doc.text(periodLabel, PAGE_W - M_RIGHT, M_TOP + 3, { align: 'right' })
  setStroke(doc, AMBER_LIGHT)
  doc.setLineWidth(0.4)
  doc.line(M_LEFT, M_TOP + 5.5, PAGE_W - M_RIGHT, M_TOP + 5.5)

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(8)
  setTextColor(doc, GRAY)
  doc.text('Documento gerado por LÓGOS AITSM', M_LEFT, PAGE_H - M_BOTTOM + 6)
  doc.text(`Página ${pageIndex + 1} de ${totalPages}`, PAGE_W - M_RIGHT, PAGE_H - M_BOTTOM + 6, {
    align: 'right',
  })
}

/* ------------------------------------------------------------------ */
/* Blocos de conteúdo                                                  */
/* ------------------------------------------------------------------ */

function ensureSpace(doc: any, neededMm: number, y: number): number {
  if (y + neededMm <= PAGE_H - M_BOTTOM) return y
  doc.addPage('a4', 'portrait')
  return M_TOP + 10
}

function sectionTitle(doc: any, text: string, y: number): number {
  font(doc, 'bold', 8.5)
  setTextColor(doc, AMBER)
  doc.text(text.toUpperCase(), M_LEFT, y + 1)
  setStroke(doc, AMBER_LIGHT)
  doc.setLineWidth(0.5)
  doc.line(M_LEFT, y + 3, PAGE_W - M_RIGHT, y + 3)
  return y + 7
}

interface SummaryRow {
  label: string
  value: string
}

/** Linha de cards de KPI (mesma gramática visual dos cards do Relatório Mensal). */
function renderKpiCards(doc: any, cards: SummaryRow[], y: number): number {
  const gap = 2.6
  const n = Math.max(1, cards.length)
  const cardW = (CONTENT_W - gap * (n - 1)) / n
  const cardH = 24

  cards.forEach((card, i) => {
    const cx = M_LEFT + i * (cardW + gap)
    setFill(doc, AMBER_PALE)
    setStroke(doc, AMBER_LIGHT)
    doc.setLineWidth(0.35)
    doc.roundedRect(cx, y, cardW, cardH, 1.8, 1.8, 'FD')
    setFill(doc, AMBER)
    doc.roundedRect(cx + 2.2, y + 2.6, 1.1, cardH - 5.2, 0.5, 0.5, 'F')

    const textW = cardW - 7
    font(doc, 'bold', 5.8)
    setTextColor(doc, AMBER)
    const labelLines = doc.splitTextToSize(card.label, textW).slice(0, 2) as string[]
    labelLines.forEach((t: string, li: number) => doc.text(t, cx + 5, y + 5.4 + li * 2.6))

    let valueSize = 13
    font(doc, 'bold', valueSize)
    while (valueSize > 8 && doc.getTextWidth(card.value) > textW) {
      valueSize -= 0.5
      font(doc, 'bold', valueSize)
    }
    setTextColor(doc, DARK)
    doc.text(card.value, cx + 5, y + 16.5)
  })
  return y + cardH
}

interface TableSpec {
  headers: string[]
  /** Larguras relativas (soma livre — normalizadas para CONTENT_W). */
  widths: number[]
  rows: string[][]
  aligns?: Array<'left' | 'center' | 'right'>
  /** Índice da coluna de status para o ponto colorido (Ligado/Desligado). */
  statusCol?: number
  rowH?: number
}

function drawTable(doc: any, spec: TableSpec, yStart: number): number {
  const { headers, widths, rows, aligns = [], statusCol = -1 } = spec
  const rowH = spec.rowH ?? 7
  const totalW = widths.reduce((a, b) => a + b, 0)
  const colX: number[] = []
  let acc = M_LEFT
  for (const w of widths) {
    colX.push(acc)
    acc += (w / totalW) * CONTENT_W
  }
  const colW = widths.map((w) => (w / totalW) * CONTENT_W)
  const alignX = (ci: number, text: string) => {
    const a = aligns[ci] || 'left'
    if (a === 'left') return colX[ci] + 1.8
    if (a === 'right') return colX[ci] + colW[ci] - 1.8
    return colX[ci] + colW[ci] / 2
  }
  const alignOpt = (ci: number) => {
    const a = aligns[ci] || 'left'
    return a === 'left'
      ? { align: 'left' }
      : a === 'right'
        ? { align: 'right' }
        : { align: 'center' }
  }
  const clip = (doc: any, text: string, ci: number, size: number): string[] => {
    font(doc, 'normal', size)
    return doc.splitTextToSize(text, colW[ci] - 3.6) as string[]
  }

  let y = yStart

  const drawHeader = () => {
    setFill(doc, DARK)
    doc.rect(M_LEFT, y, CONTENT_W, rowH, 'F')
    font(doc, 'bold', 7)
    setTextColor(doc, WHITE)
    headers.forEach((h, ci) => {
      doc.text(h, alignX(ci, h), y + rowH / 2 + 1.2, alignOpt(ci))
    })
    y += rowH
  }

  drawHeader()

  rows.forEach((row, ri) => {
    // Mede as células (máx. 2 linhas por célula) antes de decidir a quebra.
    font(doc, 'normal', 7)
    const cellLines = row.map((c, ci) => clip(doc, c || '—', ci, 7).slice(0, 2) as string[])
    const maxLines = Math.max(1, ...cellLines.map((l) => l.length))
    const needed = maxLines * 3.2 + 3

    if (y + needed > PAGE_H - M_BOTTOM) {
      doc.addPage('a4', 'portrait')
      y = M_TOP + 10
      // Cabeçalho repetido no topo da página de continuação.
      drawHeader()
    }

    if (ri % 2 === 1) {
      setFill(doc, [246, 247, 249])
      doc.rect(M_LEFT, y, CONTENT_W, needed, 'F')
    }

    setStroke(doc, [229, 231, 235])
    doc.setLineWidth(0.2)
    doc.line(M_LEFT, y + needed, M_LEFT + CONTENT_W, y + needed)

    font(doc, 'normal', 7)
    setTextColor(doc, INK)
    cellLines.forEach((lines, ci) => {
      const isStatus = ci === statusCol
      if (isStatus) {
        const ligado = /ligado/i.test(row[ci])
        if (ligado) {
          setFill(doc, GREEN)
          doc.circle(
            colX[ci] + (aligns[ci] === 'center' ? colW[ci] / 2 - 12 : 4),
            y + 3.6,
            0.9,
            'F',
          )
        } else {
          setFill(doc, [156, 163, 175])
          doc.circle(
            colX[ci] + (aligns[ci] === 'center' ? colW[ci] / 2 - 12 : 4),
            y + 3.6,
            0.9,
            'F',
          )
        }
      }
      font(doc, 'normal', 7)
      setTextColor(doc, isStatus && /ligado/i.test(row[ci]) ? [5, 122, 85] : INK)
      lines.forEach((t: string, li: number) => {
        doc.text(t, alignX(ci, t), y + 4.4 + li * 3.2, alignOpt(ci))
      })
    })

    y += needed
  })

  // Borda externa da tabela.
  setStroke(doc, [209, 213, 219])
  doc.setLineWidth(0.3)
  doc.rect(M_LEFT, yStart, CONTENT_W, y - yStart)

  return y
}

/* ------------------------------------------------------------------ */
/* Exportação PDF                                                      */
/* ------------------------------------------------------------------ */

export interface AgentsExportInput {
  data: AgentsDashboardData
  periodLabel: string
  periodStartIso: string
  periodEndIso: string
}

function formatDateTime(iso: string | null): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export async function exportAgentsPdf(input: AgentsExportInput): Promise<string> {
  const { data, periodLabel, periodStartIso, periodEndIso } = input
  if (!window.jspdf?.jsPDF) await loadScript(CDN_JSPDF)
  const JsPdfCtor = window.jspdf?.jsPDF
  if (!JsPdfCtor) {
    throw new Error(
      'Não foi possível carregar a biblioteca de geração de PDF (CDN indisponível). Verifique sua conexão e tente novamente.',
    )
  }

  const logo = await loadReportLogo()
  const generatedAt = new Date().toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })

  const doc = new JsPdfCtor({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true })
  doc.setProperties({
    title: `Relatório de Agentes — LÓGOS AITSM (${periodLabel})`,
    subject: 'Relatório do Painel de Agentes & Automações',
    creator: 'LÓGOS AITSM',
  })

  renderCover(doc, logo, periodLabel, generatedAt)
  doc.addPage('a4', 'portrait')

  const agents: AgentStats[] = data.agents
  const avgAccuracy =
    agents.length > 0 ? agents.reduce((s, a) => s + a.accuracyPct, 0) / agents.length : 0

  let y = M_TOP + 10

  // 1. Resumo do período (cards de KPI)
  y = sectionTitle(doc, 'Resumo do período', y)
  y = renderKpiCards(
    doc,
    [
      { label: 'Agentes identificados', value: String(agents.length) },
      { label: 'Ligados agora', value: String(data.onlineCount) },
      { label: 'Ações no período', value: String(data.totalActions) },
      { label: 'Acurácia média', value: `${avgAccuracy.toFixed(1)}%` },
    ],
    y,
  )
  y += 4
  font(doc, 'normal', 7.5)
  setTextColor(doc, GRAY)
  const periodoTexto = `Período analisado: ${formatDateTime(periodStartIso)} a ${formatDateTime(periodEndIso)}. `
  const notaAcuracia = `Acurácia = % de ações do agente sem edição humana no mesmo registro em até ${ACCURACY_WINDOW_HOURS}h. "Ligado" = ação nas últimas 24h.`
  const noteLines = doc.splitTextToSize(winAnsi(periodoTexto + notaAcuracia), CONTENT_W) as string[]
  noteLines.forEach((t: string) => {
    doc.text(t, M_LEFT, y)
    y += 3.4
  })

  // 2. Tabela por agente (cards do painel)
  y += 4
  y = sectionTitle(doc, 'Agentes & Automações', y)

  const agentRows = agents.map((a) => [
    a.name,
    a.online ? 'Ligado' : 'Desligado',
    a.performancePct.toFixed(1) + '%',
    a.accuracyPct.toFixed(1) + '%',
    String(a.totalActions),
    formatDateTime(a.lastActionAt),
  ])

  if (agentRows.length === 0) {
    font(doc, 'normal', 9)
    setTextColor(doc, GRAY)
    doc.text('Nenhum agente atuou neste período.', M_LEFT, y + 5)
    y += 12
  } else {
    y = drawTable(
      doc,
      {
        headers: ['Agente', 'Status', '% Atuação', '% Acurácia', 'Ações', 'Última ação'],
        widths: [3.4, 1.5, 1.5, 1.5, 1, 3.4],
        rows: agentRows,
        aligns: ['left', 'center', 'center', 'center', 'right', 'left'],
        statusCol: 1,
      },
      y,
    )
  }

  // 3. Linha do tempo / resumo das ações principais
  y += 8
  y = ensureSpace(doc, 40, y)
  y = sectionTitle(doc, 'Ações principais no período (linha do tempo)', y)

  const timelineRows = data.agents.flatMap((a) => {
    // byActionType carrega os tipos; a linha do tempo detalhada vem do
    // histórico agregado do painel — aqui usamos os totais por tipo de ação.
    return Object.entries(a.byActionType)
      .sort((x, z) => z[1] - x[1])
      .map(([actionType, count]) => [
        a.name,
        actionLabel(actionType),
        String(count),
        a.origin === 'automacao' ? 'Automação' : 'Agente',
        formatDateTime(a.lastActionAt),
      ])
  })

  if (timelineRows.length === 0) {
    font(doc, 'normal', 9)
    setTextColor(doc, GRAY)
    doc.text('Nenhuma ação registrada no período.', M_LEFT, y + 5)
  } else {
    drawTable(
      doc,
      {
        headers: ['Agente', 'Ação', 'Qtd.', 'Origem', 'Última ação'],
        widths: [3.2, 2.6, 1, 1.6, 3.2],
        rows: timelineRows,
        aligns: ['left', 'left', 'right', 'center', 'left'],
      },
      y,
    )
  }

  const totalPages = doc.getNumberOfPages()
  for (let i = 2; i <= totalPages; i++) {
    doc.setPage(i)
    renderChrome(doc, i - 1, totalPages - 1, periodLabel)
  }

  const fileName = `relatorio-agentes-logos-${new Date().toISOString().slice(0, 10)}.pdf`
  doc.save(fileName)
  return fileName
}

function actionLabel(actionType: string): string {
  const map: Record<string, string> = {
    criacao: 'Criação',
    atualizacao: 'Edição',
    exclusao: 'Exclusão',
  }
  return map[actionType] || actionType || 'Ação'
}

/* ------------------------------------------------------------------ */
/* Exportação Excel (xlsx)                                             */
/* ------------------------------------------------------------------ */

export function exportAgentsXlsx(input: AgentsExportInput): string {
  const { data, periodLabel, periodStartIso, periodEndIso } = input
  const agents = data.agents

  const wb = XLSX.utils.book_new()

  // Aba 1 — Agentes
  const agentsAoa: (string | number)[][] = [
    ['Agente', 'Status', 'Ações', '% Atuação', '% Acurácia', 'Última ação'],
    ...agents.map((a) => [
      a.name,
      a.online ? 'Ligado' : 'Desligado',
      a.totalActions,
      Number(a.performancePct.toFixed(1)),
      Number(a.accuracyPct.toFixed(1)),
      formatDateTime(a.lastActionAt),
    ]),
  ]
  const wsAgents = XLSX.utils.aoa_to_sheet(agentsAoa)
  wsAgents['!cols'] = [{ wch: 30 }, { wch: 12 }, { wch: 10 }, { wch: 12 }, { wch: 12 }, { wch: 20 }]
  XLSX.utils.book_append_sheet(wb, wsAgents, 'Agentes')

  // Aba 2 — Resumo e Ações (indicadores + detalhe das ações por tipo/agente)
  const summaryAoa: (string | number)[][] = [
    [`LÓGOS AITSM — Relatório de Agentes (${periodLabel})`],
    ['Período analisado', `${formatDateTime(periodStartIso)} a ${formatDateTime(periodEndIso)}`],
    [],
    ['Indicador', 'Valor'],
    ['Agentes identificados', agents.length],
    ['Ligados agora', data.onlineCount],
    ['Ações no período', data.totalActions],
    [
      'Acurácia média',
      agents.length > 0
        ? Number((agents.reduce((s, a) => s + a.accuracyPct, 0) / agents.length).toFixed(1))
        : 0,
    ],
    [],
    ['Data/hora', 'Agente', 'Ação', 'Origem', 'Entidade', 'Qtd. no período'],
  ]

  agents.forEach((a) => {
    const entries = Object.entries(a.byActionType).sort((x, z) => z[1] - x[1])
    if (entries.length === 0) {
      summaryAoa.push([
        formatDateTime(a.lastActionAt),
        a.name,
        '—',
        a.origin === 'automacao' ? 'Automação' : 'Agente',
        '',
        0,
      ])
    }
    entries.forEach(([actionType, count]) => {
      summaryAoa.push([
        formatDateTime(a.lastActionAt),
        a.name,
        actionLabel(actionType),
        a.origin === 'automacao' ? 'Automação' : 'Agente',
        '',
        count,
      ])
    })
  })

  const wsSummary = XLSX.utils.aoa_to_sheet(summaryAoa)
  wsSummary['!cols'] = [
    { wch: 20 },
    { wch: 30 },
    { wch: 16 },
    { wch: 12 },
    { wch: 24 },
    { wch: 14 },
  ]
  XLSX.utils.book_append_sheet(wb, wsSummary, 'Resumo e Ações')

  const fileName = `relatorio-agentes-logos-${new Date().toISOString().slice(0, 10)}.xlsx`
  XLSX.writeFile(wb, fileName)
  return fileName
}
