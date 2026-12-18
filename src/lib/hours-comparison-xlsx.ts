/**
 * Exportação XLSX do relatório Comparativo de Horas (/reports/comparativo-horas).
 * Substitui a exportação CSV (pedido do usuário): arquivo Excel com tabela
 * verdade — colunas nomeadas, cabeçalho e células de dados.
 *
 * Dois formatos de hora:
 *  - 'hms':    todas as horas como texto hh:mm:ss (negativo com sinal);
 *  - 'decimal': somente a coluna "Horas utilizadas" como número decimal
 *               (ex.: 1,50) com formato de célula 0.00; demais em hh:mm:ss.
 */
import * as XLSX from 'xlsx'
import { formatHoursToHHMMSS } from '@/lib/duration'

export interface HoursComparisonXlsxRow {
  companyName: string
  contractNumber: string | null
  contractedHours: number
  usedHours: number
  balance: number
}

/** Horas em formato hh:mm:ss (negativo com sinal). Ex.: 1.5 -> "01:30:00". */
function fmtHours(v: number): string {
  const sign = v < 0 ? '-' : ''
  return sign + formatHoursToHHMMSS(Math.abs(v))
}

function statusLabel(r: HoursComparisonXlsxRow): string {
  if (r.contractedHours <= 0) return 'Sem contrato ativo'
  return r.balance < 0 ? 'Saldo negativo' : 'Dentro do contrato'
}

function writeFile(wb: XLSX.WorkBook, fileName: string) {
  XLSX.writeFile(wb, fileName)
}

/** Aba principal: comparativo por cliente (recorte em exibição na página). */
export function exportHoursComparisonXlsx(input: {
  refMonth: string
  suffix: string
  mode: 'hms' | 'decimal'
  rows: HoursComparisonXlsxRow[]
}): string {
  const { refMonth, suffix, mode, rows } = input
  const usedHeader = mode === 'decimal' ? 'Horas utilizadas (decimal)' : 'Horas utilizadas'
  const usedCell = (r: HoursComparisonXlsxRow): string | number =>
    mode === 'decimal' ? Number(r.usedHours.toFixed(2)) : fmtHours(r.usedHours)

  const aoa: (string | number)[][] = [
    ['Cliente', 'Contrato', 'Horas contratadas', usedHeader, 'Saldo', 'Situação'],
    ...rows.map((r) => [
      r.companyName,
      r.contractNumber || '—',
      fmtHours(r.contractedHours),
      usedCell(r),
      fmtHours(r.balance),
      statusLabel(r),
    ]),
  ]

  const ws = XLSX.utils.aoa_to_sheet(aoa)
  ws['!cols'] = [{ wch: 38 }, { wch: 16 }, { wch: 20 }, { wch: 24 }, { wch: 16 }, { wch: 20 }]
  ws['!freeze'] = 'A2'

  // Formato decimal com 2 casas na coluna "Horas utilizadas (decimal)".
  if (mode === 'decimal') {
    for (let i = 1; i < aoa.length; i++) {
      const addr = XLSX.utils.encode_cell({ r: i, c: 3 })
      const cell = ws[addr]
      if (cell && typeof cell.v === 'number') cell.z = '0.00'
    }
  }

  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, 'Comparativo')
  const fileName = `comparativo-horas-${refMonth || 'atual'}${mode === 'decimal' ? '-decimal' : ''}${suffix}.xlsx`
  writeFile(wb, fileName)
  return fileName
}

/** Aba de detalhe mensal: 12 meses por cliente + total utilizado. */
export function exportHoursComparisonMonthlyXlsx<Row>(input: {
  refMonth: string
  suffix: string
  months: string[]
  monthLabel: (mk: string) => string
  rows: Row[]
  meta: (r: Row) => { name: string; contract: string | null; totalHours: number }
  monthly: (r: Row, mk: string) => number
}): string {
  const { refMonth, suffix, months, monthLabel, rows, meta, monthly } = input

  const aoa: (string | number)[][] = [
    ['Cliente', 'Contrato', ...months.map(monthLabel), 'Total utilizado'],
    ...rows.map((r) => {
      const m = meta(r)
      return [
        m.name,
        m.contract || '—',
        ...months.map((mk) => fmtHours(monthly(r, mk))),
        fmtHours(m.totalHours),
      ]
    }),
  ]

  const ws = XLSX.utils.aoa_to_sheet(aoa)
  ws['!cols'] = [{ wch: 38 }, { wch: 16 }, ...months.map(() => ({ wch: 12 })), { wch: 16 }]
  ws['!freeze'] = 'B2'

  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, 'Detalhe mensal')
  const fileName = `comparativo-horas-mensal-${refMonth || 'atual'}${suffix}.xlsx`
  writeFile(wb, fileName)
  return fileName
}
