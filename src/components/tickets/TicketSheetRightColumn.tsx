import { useEffect, useState } from 'react'
import { Building2, Clock, Pause, Play, Phone, Square, UserRound } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { TicketCategoryCard } from '@/components/tickets/TicketCategoryCard'
import { TicketTriageHistoryCard } from '@/components/tickets/TicketTriageHistoryCard'
import { TicketSheetCard, TicketSheetField } from '@/components/tickets/TicketSheetCard'
import { TicketHoursAuditCard } from '@/components/tickets/TicketHoursAuditCard'
import { TicketSlaEvolutionCard } from '@/components/tickets/TicketSlaEvolutionCard'
import { RequesterTicketHistory } from '@/components/tickets/RequesterTicketHistory'
import { ContextTip } from '@/components/ContextTip'
import { TicketCustomFieldsCard } from '@/components/tickets/TicketCustomFieldsCard'
import { TicketViewersCard } from '@/components/tickets/TicketViewersCard'
import type { TicketRecord, WorkCyclePauseRecord } from '@/services/tickets'
import {
  startOperatorWorkCycle,
  resumeOperatorWorkCycle,
  stopOperatorWorkCycle,
  resumeTicketSla,
} from '@/services/tickets'
import { formatSeconds } from '@/lib/duration'
import { cn } from '@/lib/utils'

interface TicketSheetRightColumnProps {
  ticket: TicketRecord
  ticketId: string
  actionLoading: boolean
  canPauseWorkCycle: boolean
  canEditCategory: boolean
  canViewTriageHistory: boolean
  canLaunchAccompaniment: boolean
  /** Histórico Visual do SLA — item 'tickets_sla_historico' do catálogo. */
  canViewSlaHistory?: boolean
  canEditHours?: boolean
  isClosed: boolean
  cyclePaused: boolean
  cycleRunning: boolean
  liveCycleSeconds: number
  /** Gate de captura (v0.0.694): chamado aberto não capturado bloqueia ciclo/log. */
  captureGateBlocked?: boolean
  openCyclePause: WorkCyclePauseRecord | null
  onCycleAction: (fn: () => Promise<unknown>, successTitle: string) => Promise<void>
  onCyclePause: () => void
  onSlaAction: (fn: () => Promise<unknown>, successTitle: string) => Promise<void>
  onShowRequesterProfile: () => void
  onShowAccompaniment: () => void
  onEditHours?: () => void
  /** Corrigir as Horas Trabalhadas — mesma permissão de canEditHours. */
  onEditWorkedHours?: () => void
  /** Campos customizados: quem edita o chamado preenche (acompanha canEditCategory). */
  canEditTicket: boolean
  onCategoryUpdated: () => Promise<void> | void
  onReclassified: () => Promise<void> | void
  /** Seção "Quem viu" — gated pela permissão 'ticket_viewers'. */
  canViewTicketViewers: boolean
}

/**
 * Coluna direita da Ficha do Chamado: Ciclo de Trabalho (Play/Pause acima do
 * card, com campo fino "Tempo do Ciclo"), Solicitante (nome/telefone/setor/
 * filial + perfil completo), Apuração de Horas (2 cartões), Categoria/
 * Atividade e Triagem IA — mesma largura e cantos da coluna principal.
 */
export function TicketSheetRightColumn({
  ticket,
  ticketId,
  actionLoading,
  canPauseWorkCycle,
  canEditCategory,
  canViewTriageHistory,
  canLaunchAccompaniment,
  canViewTicketViewers,
  canViewSlaHistory,
  canEditHours,
  isClosed,
  cyclePaused,
  cycleRunning,
  liveCycleSeconds,
  captureGateBlocked,
  openCyclePause,
  onCycleAction,
  onCyclePause,
  onSlaAction,
  onShowRequesterProfile,
  onShowAccompaniment,
  onEditHours,
  onEditWorkedHours,
  canEditTicket,
  onCategoryUpdated,
  onReclassified,
}: TicketSheetRightColumnProps) {
  const [catKey, setCatKey] = useState(0)

  // remonta a TicketCategoryCard quando o chamado muda (troca de ficha)
  useEffect(() => {
    setCatKey((k) => k + 1)
  }, [ticket.id])

  const requesterExpand = (ticket.expand as Record<string, any> | undefined)?.department
  const unitExpand = (ticket.expand as Record<string, any> | undefined)?.unit

  return (
    <div className="space-y-5">
      {/* Evolução do SLA — barras de progresso de Resposta e Solução (restaurado) */}
      <TicketSlaEvolutionCard ticket={ticket} canViewHistory={canViewSlaHistory} />

      {/* Ciclo de Trabalho — botões Play/Pause ACIMA do card (única ocorrência
          na ficha: o Play duplicado do cabeçalho foi removido e a dica "?"
          sobre o ciclo de trabalho veio para cá, junto ao Play permanente) */}
      {/* GATE DE CAPTURA (v0.0.696): sem captura, os botões de ciclo NEM APARECEM
          — no lugar, a orientação (a faixa âmbar "Capturar agora" no topo da
          ficha executa a ação). Capturado ou encerrado: comportamento normal. */}
      {canPauseWorkCycle && (
        <div className="flex flex-wrap items-center gap-2">
          {captureGateBlocked && (
            <p className="rounded-lg border border-amber-500/40 bg-amber-500/[0.06] px-3 py-2 text-xs font-medium text-amber-800 dark:text-amber-300">
              Capture o chamado antes de iniciar o ciclo de trabalho (regra de gestão de
              atendimento).
            </p>
          )}
          {!captureGateBlocked && !ticket.operator_cycle_start && (
            <Button
              size="sm"
              className="bg-emerald-600 text-white hover:bg-emerald-700"
              title="Iniciar ciclo de trabalho"
              onClick={() =>
                onCycleAction(() => startOperatorWorkCycle(ticketId), 'Ciclo de trabalho iniciado')
              }
              disabled={actionLoading}
            >
              <Play className="mr-1 h-4 w-4" /> Iniciar
            </Button>
          )}
          {!captureGateBlocked && ticket.operator_cycle_start && !cyclePaused && (
            <Button
              size="sm"
              className="bg-amber-500 text-slate-900 hover:bg-amber-600"
              onClick={onCyclePause}
              disabled={actionLoading}
            >
              <Pause className="mr-1 h-4 w-4" /> Pausar
            </Button>
          )}
          {!captureGateBlocked && cyclePaused && (
            <Button
              size="sm"
              className="bg-emerald-600 text-white hover:bg-emerald-700"
              title="Retomar ciclo de trabalho"
              onClick={() =>
                onCycleAction(() => resumeOperatorWorkCycle(ticketId), 'Ciclo de trabalho retomado')
              }
              disabled={actionLoading}
            >
              <Play className="mr-1 h-4 w-4" /> Retomar
            </Button>
          )}
          {!captureGateBlocked && ticket.operator_cycle_start && (
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                onCycleAction(() => stopOperatorWorkCycle(ticketId), 'Ciclo de trabalho encerrado')
              }
              disabled={actionLoading}
            >
              <Square className="mr-1 h-4 w-4" /> Encerrar
            </Button>
          )}
          {ticket.sla_paused && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => onSlaAction(() => resumeTicketSla(ticketId), 'SLA retomado')}
              disabled={actionLoading}
            >
              <Play className="mr-1 h-4 w-4" /> Retomar SLA
            </Button>
          )}
          <ContextTip
            label="Dica: como funciona o ciclo de trabalho"
            text="O cronômetro do ciclo conta suas HORAS TRABALHADAS no chamado — e NÃO toca no SLA. Play inicia, Pause interrompe só o cronômetro e o quadrado encerra o ciclo e congela o tempo trabalhado. O SLA Resposta é finalizado pelo botão CAPTURAR (Pausar SLA é outra coisa: congela o prazo do cliente e é feito no cartão de SLA)."
            align="end"
          />
        </div>
      )}

      {/* Card Ciclo de Trabalho — campo fino "Tempo do Ciclo" com cronômetro ao vivo */}
      <TicketSheetCard
        title="Ciclo de Trabalho"
        icon={<Clock className="h-3.5 w-3.5" />}
        contentClassName="space-y-2"
      >
        <div className="flex items-center justify-between gap-2 rounded-lg border bg-muted/40 px-3 py-1.5">
          <span className="text-xs text-muted-foreground">Tempo do Ciclo</span>
          <span
            className={cn(
              'font-mono text-sm font-bold tabular-nums',
              cycleRunning && 'text-emerald-600 dark:text-emerald-400',
              cyclePaused && 'text-amber-600 dark:text-amber-400',
            )}
          >
            {formatSeconds(liveCycleSeconds)}
          </span>
        </div>
        {cyclePaused && openCyclePause?.reason && (
          <p className="text-[11px] text-muted-foreground">
            Pausa em aberto: {openCyclePause.reason}
          </p>
        )}
      </TicketSheetCard>

      {/* Solicitante — nome, telefone, setor, filial + perfil completo */}
      <TicketSheetCard
        title="Solicitante"
        icon={<UserRound className="h-3.5 w-3.5" />}
        contentClassName="space-y-1"
      >
        <div className="mb-2 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold">
              {ticket.requester_name || 'Não informado'}
            </p>
            <p className="truncate text-xs text-muted-foreground">
              {ticket.requester_email || '—'}
            </p>
          </div>
          <Button size="sm" variant="outline" onClick={onShowRequesterProfile} className="shrink-0">
            Perfil
          </Button>
        </div>
        <TicketSheetField icon={<Phone className="h-3 w-3" />} label="Telefone">
          {ticket.requester_phone || '—'}
        </TicketSheetField>
        <TicketSheetField icon={<Building2 className="h-3 w-3" />} label="Setor">
          {requesterExpand?.name || '—'}
        </TicketSheetField>
        <TicketSheetField icon={<Building2 className="h-3 w-3" />} label="Filial">
          {unitExpand?.name || '—'}
        </TicketSheetField>
        {/* Histórico de chamados — seção expandível lazy (mesma busca por requester_email do diálogo de perfil) */}
        <div className="pt-1">
          <RequesterTicketHistory
            requesterEmail={ticket.requester_email}
            currentTicketId={ticket.id}
          />
        </div>
      </TicketSheetCard>

      {/* Apuração de Horas — visual refinado (2 cartões + resumo + lançamento) */}
      <TicketHoursAuditCard
        workedSeconds={liveCycleSeconds}
        loggedSeconds={ticket.accompaniment_seconds || 0}
        canLaunchAccompaniment={canLaunchAccompaniment}
        canEditHours={canEditHours}
        isClosed={isClosed}
        onLaunchAccompaniment={onShowAccompaniment}
        onEditHours={onEditHours}
        onEditWorkedHours={onEditWorkedHours}
      />

      {/* Categoria / Atividade */}
      {canEditCategory && (
        <TicketSheetCard title="Categoria & Atividade" contentClassName="pt-1">
          <TicketCategoryCard
            key={catKey}
            ticketId={ticket.id}
            currentCategoryId={ticket.category}
            currentSubcategoryId={ticket.subcategory}
            canEdit={!isClosed}
            ticketScope={ticket.is_internal ? 'interno' : 'cliente'}
            onUpdated={onCategoryUpdated}
          />
        </TicketSheetCard>
      )}

      {/* Triagem IA */}
      {canViewTriageHistory && (
        <TicketSheetCard title="Triagem IA" contentClassName="pt-1">
          <TicketTriageHistoryCard ticketId={ticket.id} onReclassified={onReclassified} />
        </TicketSheetCard>
      )}

      {/* Campos Customizados — só quando existir ao menos um campo ativo */}
      <TicketCustomFieldsCard ticketId={ticket.id} canEdit={canEditTicket && !isClosed} />

      {/* Quem viu — visualizações da ficha (gated pela permissão 'ticket_viewers') */}
      {canViewTicketViewers && <TicketViewersCard ticketId={ticket.id} />}
    </div>
  )
}
