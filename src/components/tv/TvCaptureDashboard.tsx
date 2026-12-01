import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Hand, Inbox, CheckCircle2, AlertTriangle, ListChecks } from 'lucide-react'
import type { CaptureSummary, TvCaptureReportRow } from '@/services/tv-mode'
import { formatDateTime } from '@/lib/date-format'
import { formatElapsedHuman } from '@/lib/duration'

interface TvCaptureDashboardProps {
  data: { summary: CaptureSummary; rows: TvCaptureReportRow[] } | null
  loading?: boolean
  periodLabel?: string
}

/**
 * Painel de Captura de Chamados do Modo TV: 4 indicadores grandes
 * (capturados, sem captura, % dentro e % fora do prazo do SLA Resposta)
 * e o relatório das capturas (ticket, abertura, captura, operador, status, cliente).
 */
export function TvCaptureDashboard({ data, loading, periodLabel }: TvCaptureDashboardProps) {
  if (loading && !data) {
    return (
      <div className="flex h-full items-center justify-center">
        <div className="h-12 w-12 animate-spin rounded-full border-4 border-amber-500 border-t-transparent" />
      </div>
    )
  }

  if (!data) return null

  const { summary, rows } = data

  return (
    <div className="flex h-full flex-col gap-6 p-2">
      {/* Legenda discreta do período aplicado */}
      {periodLabel && (
        <div className="flex items-center justify-end">
          <span className="rounded-full border border-amber-500/40 bg-amber-500/10 px-4 py-1 text-sm font-bold uppercase tracking-wider text-amber-300">
            Período: {periodLabel}
          </span>
        </div>
      )}

      {/* 4 Indicadores de Captura */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-6">
        <Card className="bg-[#17181C] border-amber-500/40 text-white shadow-xl">
          <CardContent className="p-6 flex items-center justify-between">
            <div>
              <p className="text-sm font-semibold uppercase tracking-wider text-amber-400">
                Chamados Capturados
              </p>
              <p className="text-4xl lg:text-6xl font-black text-amber-300 mt-2">
                {summary.captured}
              </p>
              <p className="text-xs text-slate-400 mt-1">de {summary.total} chamados no período</p>
            </div>
            <div className="p-4 rounded-2xl bg-amber-500/20 text-amber-400 border border-amber-500/30">
              <Hand className="h-12 w-12" />
            </div>
          </CardContent>
        </Card>

        <Card className="bg-[#17181C] border-red-500/40 text-white shadow-xl">
          <CardContent className="p-6 flex items-center justify-between">
            <div>
              <p className="text-sm font-semibold uppercase tracking-wider text-red-400">
                Sem Captura
              </p>
              <p className="text-4xl lg:text-6xl font-black text-red-300 mt-2">
                {summary.notCaptured}
              </p>
              <p className="text-xs text-slate-400 mt-1">aguardando captura de um operador</p>
            </div>
            <div className="p-4 rounded-2xl bg-red-500/20 text-red-400 border border-red-500/30">
              <Inbox className="h-12 w-12" />
            </div>
          </CardContent>
        </Card>

        <Card className="bg-[#17181C] border-emerald-500/40 text-white shadow-xl">
          <CardContent className="p-6 flex items-center justify-between">
            <div>
              <p className="text-sm font-semibold uppercase tracking-wider text-emerald-400">
                % Dentro do Prazo
              </p>
              <p className="text-4xl lg:text-6xl font-black text-emerald-400 mt-2">
                {summary.pctInTime}%
              </p>
              <p className="text-xs text-slate-400 mt-1">capturas dentro do SLA Resposta</p>
            </div>
            <div className="p-4 rounded-2xl bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
              <CheckCircle2 className="h-12 w-12" />
            </div>
          </CardContent>
        </Card>

        <Card className="bg-[#17181C] border-orange-500/40 text-white shadow-xl">
          <CardContent className="p-6 flex items-center justify-between">
            <div>
              <p className="text-sm font-semibold uppercase tracking-wider text-orange-400">
                % Fora do Prazo
              </p>
              <p className="text-4xl lg:text-6xl font-black text-orange-300 mt-2">
                {summary.pctOutOfTime}%
              </p>
              <p className="text-xs text-slate-400 mt-1">capturas após o prazo do SLA Resposta</p>
            </div>
            <div className="p-4 rounded-2xl bg-orange-500/20 text-orange-400 border border-orange-500/30">
              <AlertTriangle className="h-12 w-12" />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Relatório de Capturas */}
      <Card className="bg-[#17181C] border-amber-500/25 text-white flex-1 p-6 flex flex-col justify-between shadow-xl min-h-0">
        <CardHeader className="p-0 pb-4 border-b border-white/10">
          <div className="flex items-center justify-between">
            <CardTitle className="text-xl lg:text-2xl font-bold text-amber-300 flex items-center gap-2">
              <ListChecks className="h-6 w-6 text-amber-400" />
              Relatório de Chamados Capturados
            </CardTitle>
            <span className="text-sm text-slate-400">
              {rows.length} {rows.length === 1 ? 'chamado capturado' : 'chamados capturados'}
            </span>
          </div>
        </CardHeader>

        <CardContent className="p-0 pt-4 flex-1 overflow-y-auto min-h-0">
          {rows.length === 0 ? (
            <div className="h-full flex items-center justify-center text-slate-400 italic">
              Nenhum chamado capturado no período
            </div>
          ) : (
            <div className="w-full">
              {/* Cabeçalho do relatório */}
              <div className="grid grid-cols-[90px_1fr_1fr_0.9fr_1.2fr_1fr_1.2fr] gap-3 px-3 pb-2 text-[11px] uppercase tracking-wider text-slate-400 font-bold border-b border-white/10">
                <span>Ticket</span>
                <span>Abertura</span>
                <span>Captura</span>
                <span>Tempo até captura</span>
                <span>Operador</span>
                <span>Status</span>
                <span>Cliente</span>
              </div>
              <ul>
                {rows.map((row) => (
                  <li
                    key={row.id}
                    className="grid grid-cols-[90px_1fr_1fr_0.9fr_1.2fr_1fr_1.2fr] gap-3 px-3 py-2.5 border-b border-white/5 items-center hover:bg-white/5"
                  >
                    <span className="font-mono text-sm font-bold text-amber-300 truncate">
                      {row.number}
                    </span>
                    <span className="text-sm text-slate-200 truncate">
                      {formatDateTime(row.createdAt)}
                    </span>
                    <span className="text-sm truncate">
                      <span
                        className={
                          row.compliance === 'out'
                            ? 'text-orange-300'
                            : row.compliance === 'in'
                              ? 'text-emerald-300'
                              : 'text-slate-200'
                        }
                      >
                        {row.capturedAt ? formatDateTime(row.capturedAt) : '—'}
                      </span>
                    </span>
                    <span className="text-sm font-bold tabular-nums text-amber-300 truncate">
                      {row.capturedAt
                        ? formatElapsedHuman(
                            new Date(row.capturedAt).getTime() - new Date(row.createdAt).getTime(),
                          )
                        : '—'}
                    </span>
                    <span className="text-sm text-white truncate">{row.operatorName}</span>
                    <span className="text-sm text-slate-200 truncate">{row.status}</span>
                    <span className="text-sm text-slate-300 truncate">{row.companyName}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
