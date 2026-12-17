import { useEffect, useState, useCallback } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import {
  Play,
  PauseCircle,
  CheckCircle2,
  Clock,
  Loader2,
  Users,
  GitBranch,
  Link2,
  ClipboardCheck,
  Hand,
} from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Separator } from '@/components/ui/separator'
import { useAuth } from '@/hooks/use-auth'
import { usePermissions } from '@/hooks/use-permissions'
import { useToast } from '@/hooks/use-toast'
import {
  getTicket,
  getTicketInteractions,
  getTicketHistory,
  createInteraction,
  addAccompanimentHours,
  startService,
  pauseTicketSla,
  resumeTicketSla,
  startOperatorWorkCycle,
  stopOperatorWorkCycle,
  pauseOperatorWorkCycle,
  resumeOperatorWorkCycle,
  getOpenWorkCyclePause,
  captureTicket,
  deleteTicket,
} from '@/services/tickets'
import type {
  WorkCyclePauseRecord,
  TicketRecord,
  TicketInteractionRecord,
} from '@/services/tickets'
import { getTicketAttachments, uploadAttachment } from '@/services/attachments'
import type { TicketAttachmentRecord } from '@/services/attachments'
import { sendManualApproval } from '@/services/approvals'
import { SlaPauseDialog } from '@/components/SlaPauseDialog'
import { WorkCyclePauseDialog } from '@/components/WorkCyclePauseDialog'
import { ResolveTicketDialog } from '@/components/ResolveTicketDialog'
import { DelegateDialog } from '@/components/DelegateDialog'
import { ChildTicketDialog } from '@/components/ChildTicketDialog'
import { AssociateTicketsDialog } from '@/components/AssociateTicketsDialog'
import { TicketAiReplyPanel } from '@/components/TicketAiReplyPanel'
import { KbRecommendedBlock } from '@/components/tickets/KbRecommendedBlock'
import { TicketRequesterProfileDialog } from '@/components/tickets/TicketRequesterProfileDialog'
import { AccompanimentHoursDialog } from '@/components/tickets/AccompanimentHoursDialog'
import { AccompanimentEditDialog } from '@/components/tickets/AccompanimentEditDialog'
import { WorkedHoursEditDialog } from '@/components/tickets/WorkedHoursEditDialog'
import { TicketSheetTabs, type HistoryRecord } from '@/components/tickets/TicketSheetTabs'
import { TicketSheetRightColumn } from '@/components/tickets/TicketSheetRightColumn'
import { TicketSheetHeader } from '@/components/tickets/TicketSheetHeader'
import { PendingCaptureAlert } from '@/components/tickets/PendingCaptureAlert'
import { MissingCategoryAlert } from '@/components/tickets/MissingCategoryAlert'
import { DeleteTicketDialog } from '@/components/tickets/DeleteTicketDialog'
import { parseHHMMToMinutes, formatSeconds } from '@/lib/duration'
import { getErrorMessage, getServerValidationMessage } from '@/lib/pocketbase/errors'
import { formatDateTime } from '@/lib/date-format'
import { trackTicketView } from '@/services/ticket-viewers'

const CLOSED_STATUSES = ['Resolvido', 'Encerrado', 'Cancelado']

export interface TicketDetailProps {
  /** Página (padrão) ou painel lateral da Tela Dividida. */
  variant?: 'page' | 'panel'
  /** Sobrepõe o :id da rota — usado pelo painel da Tela Dividida. */
  ticketId?: string
  /** Tela Dividida: chamado após a exclusão (para limpar a seleção do painel). */
  onDeleted?: (ticketId: string) => void
}

/**
 * FICHA COMPLETA DO CHAMADO — usada na página /tickets/:id (variant="page")
 * e no painel direito da Tela Dividida (variant="panel", sem botão Voltar,
 * sem título gigante; rolagem independente no contêiner do painel).
 */
export default function TicketDetail({ variant = 'page', ticketId, onDeleted }: TicketDetailProps) {
  const routeParams = useParams<{ id: string }>()
  const id = ticketId || routeParams.id
  const navigate = useNavigate()
  const { user } = useAuth()
  const { canAccessItem, canPauseSla, canResolveTicket, canAssignTicket } = usePermissions()
  const { toast } = useToast()

  const [ticket, setTicket] = useState<TicketRecord | null>(null)
  const [interactions, setInteractions] = useState<TicketInteractionRecord[]>([])
  const [attachments, setAttachments] = useState<TicketAttachmentRecord[]>([])
  const [history, setHistory] = useState<HistoryRecord[]>([])
  const [openCyclePause, setOpenCyclePause] = useState<WorkCyclePauseRecord | null>(null)
  const [loading, setLoading] = useState(true)
  const [actionLoading, setActionLoading] = useState(false)

  // Diálogos: cada pausa tem seu PRÓPRIO estado e seu PRÓPRIO diálogo.
  // - showSlaPause: pausa de SLA (botão "Pausar SLA")
  // - showWorkCyclePause: pausa do ciclo de trabalho (só contabiliza horas do
  //   operador; NUNCA toca em campos de SLA)
  const [showSlaPause, setShowSlaPause] = useState(false)
  const [showWorkCyclePause, setShowWorkCyclePause] = useState(false)
  const [showResolve, setShowResolve] = useState(false)
  const [showDelegate, setShowDelegate] = useState(false)
  const [showChildTicket, setShowChildTicket] = useState(false)
  const [showAssociate, setShowAssociate] = useState(false)
  const [showDelete, setShowDelete] = useState(false)
  const [sendingApproval, setSendingApproval] = useState(false)
  const [showRequesterProfile, setShowRequesterProfile] = useState(false)
  const [showAccompaniment, setShowAccompaniment] = useState(false)
  const [editInteraction, setEditInteraction] = useState<TicketInteractionRecord | null>(null)
  const [showWorkedHoursEdit, setShowWorkedHoursEdit] = useState(false)

  const [newInteraction, setNewInteraction] = useState('')
  const [newInteractionMinutes, setNewInteractionMinutes] = useState('')
  const [sendingInteraction, setSendingInteraction] = useState(false)
  // Imagens pendentes do composer (coladas/arrastadas/anexadas) — gravadas
  // como ticket_attachments vinculados à interação após o envio.
  const [pendingImages, setPendingImages] = useState<File[]>([])

  const canPauseWorkCycle = canAccessItem('tickets', 'tickets_work_cycle_pause')
  const canUseAiReply = canAccessItem('tickets', 'tickets_ai_reply')
  const canViewTriageHistory = canAccessItem('tickets', 'tickets_triage_history')
  const canEditCategory = canAccessItem('tickets', 'tickets_categoria_edit')
  // Campos customizados: quem edita o chamado preenche (mesma regra de Categoria —
  // 'tickets_edit' não existe no registry; a chave real é 'tickets_categoria_edit').
  const canEditCustomFields = canAccessItem('tickets', 'tickets_categoria_edit')
  const canSendManualApproval = canAccessItem('tickets', 'tickets_manual_approval_send')
  // CAPTURA do chamado (finaliza o SLA Resposta) — item do catálogo de permissões.
  const canCapture = canAccessItem('tickets', 'tickets_capture')
  // EXCLUSÃO do chamado — item 'ticket_delete' do catálogo (Administrador e Qualidade).
  const canDeleteTicket = canAccessItem('tickets', 'ticket_delete')
  // Lançamento de acompanhamento (horas de log) — item do catálogo de permissões.
  const canLaunchAccompaniment = canAccessItem('tickets', 'admin_accompaniment_hours_edit')
  // Correção de horas (edição retroativa de lançamentos) — mesma permissão.
  const canEditHours = canAccessItem('tickets', 'admin_accompaniment_hours_edit')
  // Seção "Quem viu" — item 'ticket_viewers' do catálogo (Administrador e Qualidade).
  const canViewTicketViewers = canAccessItem('tickets', 'ticket_viewers')
  // HISTÓRICO VISUAL DO SLA — item 'tickets_sla_historico' do catálogo (Administrador e Qualidade).
  const canViewSlaHistory = canAccessItem('tickets', 'tickets_sla_historico')
  // Último lançamento de log (origin != Cronômetro) editável pela correção de
  // horas — a lista vem em ordem crescente de created, então procuramos do fim.
  const lastLoggedInteraction =
    [...interactions]
      .reverse()
      .find((i) => i.origin !== 'Cronômetro' && (i.duration_minutes || 0) > 0) || null

  const loadTicket = useCallback(async () => {
    if (!id) return
    setLoading(true)
    try {
      const [t, ints, atts, hist, wcp] = await Promise.all([
        getTicket(id),
        getTicketInteractions(id).catch(() => [] as TicketInteractionRecord[]),
        getTicketAttachments(id).catch(() => [] as TicketAttachmentRecord[]),
        getTicketHistory(id).catch(() => [] as HistoryRecord[]),
        getOpenWorkCyclePause(id).catch(() => null),
      ])
      setTicket(t)
      setInteractions(ints)
      setAttachments(atts)
      setHistory(hist as HistoryRecord[])
      setOpenCyclePause(wcp)
    } catch (err) {
      setTicket(null)
      if (variant === 'page') {
        toast({
          title: 'Erro ao carregar chamado',
          description: getErrorMessage(err),
          variant: 'destructive',
        })
      }
    } finally {
      setLoading(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, variant])

  useEffect(() => {
    setTicket(null)
    setLoading(true)
    loadTicket()
  }, [loadTicket])

  // "Quem viu o chamado" — registra a visualização ao abrir a ficha (página ou
  // Tela Dividida). O servidor (A0_ticket_view.js) faz upsert por chamado+usuário
  // e trata "mesma visita": reabrir o mesmo chamado em sequência não cria
  // registro nem conta nova visualização. Silencioso em falha.
  useEffect(() => {
    if (!id || !user?.id) return
    trackTicketView(id).catch(() => {
      /* silencioso — registro de visualização não deve quebrar a ficha */
    })
  }, [id, user?.id])

  const refreshTicket = useCallback(async () => {
    if (!id) return
    try {
      const [t, wcp] = await Promise.all([
        getTicket(id),
        getOpenWorkCyclePause(id).catch(() => null),
      ])
      setTicket(t)
      setOpenCyclePause(wcp)
    } catch {
      /* silencioso — o reload completo já cobre */
    }
  }, [id])

  // O ciclo está pausado quando existe pausa de ciclo EM ABERTO (resumed_at
  // vazio em operator_work_cycle_pauses) — o backend zera operator_cycle_start
  // ao pausar e o reabre ao retomar. Não depende de nenhum campo de SLA.
  const cyclePaused = !!openCyclePause

  const isClosed = ticket ? CLOSED_STATUSES.includes(ticket.status) : false

  // ALERTA DE CAPTURA PENDENTE (v0.0.687): chamado aberto sem captura
  // (`captured_by` vazio) exibe a faixa âmbar no topo da ficha. O gate usa
  // `captured_by` (não assigned_to — delegação preenche sem capturar) e some
  // sozinho após a captura, quando refreshTicket traz o campo preenchido.
  const pendingCapture = !!ticket && !ticket.captured_by && !isClosed

  // GATE DE CATEGORIA (v0.0.697): chamado sem Categoria principal E Atividade
  // (subcategory) não pode ser capturado — o hook A0_ticket_capture recusa com
  // 400 e a faixa vermelha (MissingCategoryAlert) orienta o operador a
  // classificar (manualmente ou pela IA) antes. Some sozinho quando os dois
  // campos passam a existir (refreshTicket após "Categorizar agora").
  const missingCategory = !!ticket && !isClosed && (!ticket.category || !ticket.subcategory)

  // GATE DE CAPTURA — LANÇAMENTO DE HORAS E CICLO DE TRABALHO (v0.0.689/694): o
  // backend recusa com 400 qualquer lançamento/edição de horas de log, horas
  // trabalhadas, início ou retomada de ciclo em chamado aberto não capturado
  // (A0_capture_gate e ticket_start_service). Calculamos o estado uma vez e
  // aplicamos aos diálogos de horas e aos botões de ciclo, que exibem o aviso
  // âmbar e desabilitam a ação. Isentos: superusuário e role admin (mesma
  // isenção do backend).
  const captureGateExempt = !!user && (user as { role?: string }).role === 'admin'
  const captureGateBlocked = pendingCapture && !captureGateExempt
  const hoursGateBlocked = captureGateBlocked

  // ---- CRONÔMETRO DO CICLO (Tempo do Ciclo) ----
  // Enquanto o ciclo está EM ANDAMENTO (não pausado, operator_cycle_start
  // preenchido), o acumulado do backend (operator_worked_seconds) ainda não
  // inclui o segmento atual — somamos (agora − operator_cycle_start) ao vivo,
  // com um tick por segundo. Quando pausado ou não iniciado, fica estático.
  // CORREÇÃO (resolução para o cronômetro): quando o chamado já está Resolvido
  // ou Encerrado, o ciclo NÃO corre mais — o servidor encerra o ciclo na
  // resolução e trava o total em operator_worked_seconds. Usamos SOMENTE o
  // valor travado, sem somar tempo ao vivo, mesmo que o registro em cache
  // ainda traga operator_cycle_start preenchido.
  const cycleRunning = !isClosed && !cyclePaused && !!ticket?.operator_cycle_start
  const [cycleNowMs, setCycleNowMs] = useState(Date.now())
  useEffect(() => {
    if (!cycleRunning) return
    setCycleNowMs(Date.now())
    const t = setInterval(() => setCycleNowMs(Date.now()), 1000)
    return () => clearInterval(t)
  }, [cycleRunning, ticket?.operator_cycle_start])
  const liveCycleSeconds =
    cycleRunning && ticket?.operator_cycle_start
      ? (ticket.operator_worked_seconds || 0) +
        Math.max(
          0,
          Math.floor((cycleNowMs - new Date(ticket.operator_cycle_start).getTime()) / 1000),
        )
      : ticket?.operator_worked_seconds || 0

  const runAction = async (fn: () => Promise<unknown>, successTitle: string) => {
    setActionLoading(true)
    try {
      await fn()
      toast({ title: successTitle })
      await refreshTicket()
    } catch (err) {
      // Validações do servidor (ex.: 409 de ciclo duplo vindo do hook
      // ticket_start_service) têm mensagem própria e amigável — mostra-a em vez
      // do texto técnico do ClientResponseError.
      const serverMsg = getServerValidationMessage(err)
      toast({
        title: 'Erro na operação',
        description: serverMsg || getErrorMessage(err),
        variant: 'destructive',
      })
    } finally {
      setActionLoading(false)
    }
  }

  // ---- Ações de CICLO DE TRABALHO (horas do operador; sem tocar no SLA) ----
  // GATE DE CAPTURA — CICLO (v0.0.694): sem captura, o Play é recusado com a
  // orientação (o backend também recusa, dupla barreira).
  const CAPTURE_GATE_MESSAGE =
    'Capture o chamado antes de iniciar o ciclo de trabalho / lançar horas (regra de gestão de atendimento).'
  const CATEGORY_GATE_MESSAGE =
    'Chamado não pode ser capturado sem Categoria e atividade — classifique o chamado (manualmente ou pela IA) antes de capturar.'
  const handleStartWorkCycle = () => {
    // GATE DE CATEGORIA (v0.0.697): sem Categoria + Atividade, o Play do ciclo
    // é recusado com a orientação de classificar o chamado (o backend também
    // recusa a captura sem categoria — dupla barreira).
    if (missingCategory) {
      toast({
        title: 'Chamado sem Categoria e atividade',
        description: CATEGORY_GATE_MESSAGE,
        variant: 'destructive',
      })
      return
    }
    if (captureGateBlocked) {
      toast({
        title: 'Chamado não capturado',
        description: CAPTURE_GATE_MESSAGE,
        variant: 'destructive',
      })
      return
    }
    runAction(() => startOperatorWorkCycle(id!), 'Ciclo de trabalho iniciado')
  }
  const handleStopWorkCycle = () =>
    runAction(() => stopOperatorWorkCycle(id!), 'Ciclo de trabalho encerrado')
  const handleResumeWorkCycle = () =>
    runAction(() => resumeOperatorWorkCycle(id!), 'Ciclo de trabalho retomado')
  const handleConfirmWorkCyclePause = async (reason: string, description: string) => {
    await pauseOperatorWorkCycle(id!, reason, description)
    toast({ title: 'Ciclo de trabalho pausado (o SLA continua correndo)' })
    await refreshTicket()
  }

  // ---- Ações de SLA (botão "Pausar SLA") ----
  const handleResumeSla = () => runAction(() => resumeTicketSla(id!), 'SLA retomado')
  const handleConfirmSlaPause = async (reason: string, justification: string) => {
    await pauseTicketSla(id!, reason, justification)
    toast({ title: 'SLA pausado' })
    await refreshTicket()
  }

  const handleStartService = () => runAction(() => startService(id!), 'Atendimento iniciado')

  // ---- CAPTURA do chamado (rota do hook A0_ticket_capture) ----
  // Finaliza o SLA Resposta, registra quem capturou e quando e move para
  // "Em Atendimento". O backend valida a permissão de novo (dupla barreira).
  const handleCapture = () =>
    runAction(() => captureTicket(id!), 'Chamado capturado — SLA Resposta finalizado')

  // ---- EXCLUSÃO do chamado (rota do hook A0_ticket_delete) ----
  const handleDeletedTicket = (deletedId: string) => {
    if (variant === 'page') navigate('/tickets')
    else onDeleted?.(deletedId)
  }

  // ---- Envio manual para aprovação (rota /backend/v1/tickets/{id}/send-approval) ----
  const handleSendApproval = async () => {
    if (!id) return
    setSendingApproval(true)
    try {
      await sendManualApproval(id)
      toast({ title: 'Chamado enviado para aprovação' })
      await loadTicket()
    } catch (err) {
      toast({
        title: 'Erro ao enviar para aprovação',
        description: getServerValidationMessage(err) || getErrorMessage(err),
        variant: 'destructive',
      })
    } finally {
      setSendingApproval(false)
    }
  }

  // ---- Interações com TEMPO (duration_minutes → horas de log do chamado) ----
  const handleSendInteraction = async () => {
    // content é obrigatório na coleção: log só de imagem recebe um texto mínimo.
    const textContent = newInteraction.trim() || '(imagem anexada)'
    if ((!newInteraction.trim() && pendingImages.length === 0) || !user?.id) return
    setSendingInteraction(true)
    try {
      const minutes = parseHHMMToMinutes(newInteractionMinutes)
      let interactionId: string | null = null
      if (minutes !== null) {
        // GATE DE CATEGORIA (v0.0.697): sem Categoria + Atividade, interação
        // com tempo (log de horas) é recusada antes do gate de captura.
        if (missingCategory) {
          toast({
            title: 'Chamado sem Categoria e atividade',
            description: CATEGORY_GATE_MESSAGE,
            variant: 'destructive',
          })
          return
        }
        // GATE DE CAPTURA: interação com tempo = log de horas — mesma regra do
        // backend (A0_capture_gate / ticket_start_service /accompaniment).
        if (captureGateBlocked) {
          toast({
            title: 'Chamado não capturado',
            description: CAPTURE_GATE_MESSAGE,
            variant: 'destructive',
          })
          return
        }
        // Interação com tempo = log de horas: debita a franquia do cliente e
        // soma nas horas do chamado (work_hours/accompaniment_seconds) via a
        // rota de acompanhamento (/backend/v1/tickets/{id}/accompaniment).
        const res = await addAccompanimentHours(id!, {
          content: textContent,
          duration_minutes: minutes,
        })
        interactionId = res.interaction_id || null
      } else {
        const created = await createInteraction({
          ticket: id!,
          author: user.id,
          type: 'Comentário',
          content: textContent,
          origin: 'interno',
        })
        interactionId = created?.id || null
      }
      // Imagens do composer → ticket_attachments vinculados à interação.
      // Falha de imagem NÃO derruba a interação: avisa e segue.
      const failed: string[] = []
      if (interactionId && pendingImages.length > 0) {
        for (const file of pendingImages) {
          try {
            await uploadAttachment(id!, file, user.id, interactionId)
          } catch {
            failed.push(file.name)
          }
        }
        setAttachments(await getTicketAttachments(id!))
      }
      setInteractions(await getTicketInteractions(id!))
      await refreshTicket()
      setNewInteraction('')
      setNewInteractionMinutes('')
      setPendingImages([])
      toast(
        failed.length
          ? {
              title: 'Interação registrada, mas algumas imagens falharam',
              description: `Não foi possível anexar: ${failed.join(', ')}`,
              variant: 'destructive',
            }
          : { title: 'Interação registrada' },
      )
    } catch (err) {
      toast({
        title: 'Erro ao registrar interação',
        description: getServerValidationMessage(err) || getErrorMessage(err),
        variant: 'destructive',
      })
    } finally {
      setSendingInteraction(false)
    }
  }

  const handleApplyAiDraft = (draftText: string) => {
    setNewInteraction((prev) => (prev ? `${prev}\n\n${draftText}` : draftText))
  }

  const handleAttach = async (files: FileList | null) => {
    if (!files?.length || !user?.id) return
    setActionLoading(true)
    try {
      for (const file of Array.from(files)) {
        await uploadAttachment(id!, file, user.id)
      }
      setAttachments(await getTicketAttachments(id!))
      toast({ title: 'Anexo(s) enviado(s)' })
    } catch (err) {
      toast({
        title: 'Erro ao enviar anexo',
        description: getServerValidationMessage(err) || getErrorMessage(err),
        variant: 'destructive',
      })
    } finally {
      setActionLoading(false)
    }
  }

  if (loading && !ticket) {
    return (
      <div className="flex items-center justify-center py-24">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    )
  }

  if (!ticket) {
    return (
      <div className="space-y-4 py-16 text-center">
        <p className="text-muted-foreground">Chamado não encontrado.</p>
        {variant === 'page' && (
          <Button variant="outline" onClick={() => navigate('/tickets')}>
            Voltar para a lista
          </Button>
        )}
      </div>
    )
  }

  return (
    <div className="space-y-5">
      <TicketSheetHeader
        ticket={ticket}
        variant={variant}
        onBack={() => navigate('/tickets')}
        actionLoading={actionLoading}
        canCapture={canCapture && !isClosed && !ticket.captured_at && !missingCategory}
        onCapture={handleCapture}
        capturedLabel={
          ticket.captured_at
            ? `Capturado por ${ticket.captured_by_name || '—'} em ${formatDateTime(ticket.captured_at)}`
            : undefined
        }
        canDelete={canDeleteTicket}
        onDelete={() => setShowDelete(true)}
      />

      {/* GATE DE CATEGORIA (v0.0.697) — faixa vermelha de categoria ausente,
          ANTES da faixa âmbar de captura pendente: orienta o operador a
          classificar o chamado (manualmente ou pela IA) via "Categorizar agora".
          Some sozinho após salvar categoria (refreshTicket). */}
      {missingCategory && (
        <MissingCategoryAlert
          ticket={ticket}
          capturePending={pendingCapture}
          canEditCategory={canEditCategory}
          ticketScope={ticket.is_internal ? 'interno' : 'cliente'}
          onCapture={async () => {
            await captureTicket(id!)
            await refreshTicket()
          }}
          onUpdated={refreshTicket}
        />
      )}

      {/* Alerta de captura pendente — some imediatamente após capturar, pois
          refreshTicket recarrega o chamado e captured_by passa a existir */}
      <PendingCaptureAlert
        pending={pendingCapture}
        canCapture={canCapture}
        loading={actionLoading}
        onCapture={handleCapture}
      />

      <div className="grid gap-5 items-start lg:grid-cols-3">
        {/* Coluna principal — 2/3 da ficha */}
        <div className="space-y-5 lg:col-span-2">
          {/* Procedimentos Recomendados da KB — topo da ficha */}
          <KbRecommendedBlock title={ticket.title} description={ticket.description} />

          {/* Descrição */}
          <Card className="h-full">
            <CardHeader className="pb-2">
              <CardTitle className="font-serif text-base tracking-tight">Descrição</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="whitespace-pre-wrap text-sm text-muted-foreground">
                {ticket.description || 'Sem descrição.'}
              </p>
              {ticket.solution && (
                <>
                  <Separator className="my-4" />
                  <h3 className="mb-1 text-sm font-semibold">Solução</h3>
                  <p className="whitespace-pre-wrap text-sm text-emerald-700 dark:text-emerald-400">
                    {ticket.solution}
                  </p>
                </>
              )}
            </CardContent>
          </Card>

          {/* Barra de ações — grade responsiva: no celular botões grandes de toque
              (h-11, full width em 2 colunas), no desktop volta ao flex-wrap compacto */}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:flex lg:flex-wrap lg:items-center">
            {ticket.status === 'Novo' && canAssignTicket && (
              <Button
                size="sm"
                className="h-11 lg:h-8"
                onClick={handleStartService}
                disabled={actionLoading}
              >
                <Play className="mr-1 h-4 w-4" /> Iniciar Atendimento
              </Button>
            )}
            {!isClosed && (
              <>
                {ticket.sla_paused
                  ? canPauseSla && (
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-11 lg:h-8"
                        onClick={handleResumeSla}
                        disabled={actionLoading}
                      >
                        <Play className="mr-1 h-4 w-4" /> Retomar SLA
                      </Button>
                    )
                  : canPauseSla && (
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-11 lg:h-8"
                        onClick={() => setShowSlaPause(true)}
                        disabled={actionLoading}
                      >
                        <PauseCircle className="mr-1 h-4 w-4" /> Pausar SLA
                      </Button>
                    )}
                {canResolveTicket && (
                  <Button
                    size="sm"
                    className="h-11 bg-emerald-600 hover:bg-emerald-700 lg:h-8"
                    onClick={() => setShowResolve(true)}
                    disabled={actionLoading}
                  >
                    <CheckCircle2 className="mr-1 h-4 w-4" /> Resolver
                  </Button>
                )}
              </>
            )}
            {canAssignTicket && (
              <Button
                size="sm"
                variant="outline"
                className="h-11 lg:h-8"
                onClick={() => setShowDelegate(true)}
              >
                <Users className="mr-1 h-4 w-4" /> Delegar
              </Button>
            )}
            {canAssignTicket && (
              <Button
                size="sm"
                variant="outline"
                className="h-11 lg:h-8"
                onClick={() => setShowChildTicket(true)}
              >
                <GitBranch className="mr-1 h-4 w-4" /> Abrir Ticket Filho
              </Button>
            )}
            {canAssignTicket && (
              <Button
                size="sm"
                variant="outline"
                className="h-11 lg:h-8"
                onClick={() => setShowAssociate(true)}
              >
                <Link2 className="mr-1 h-4 w-4" /> Associar Chamados
              </Button>
            )}
            {canSendManualApproval && !isClosed && !ticket.approval_hold && (
              <Button
                size="sm"
                variant="outline"
                className="h-11 lg:h-8"
                onClick={handleSendApproval}
                disabled={sendingApproval || actionLoading}
              >
                {sendingApproval ? (
                  <Loader2 className="mr-1 h-4 w-4 animate-spin" />
                ) : (
                  <ClipboardCheck className="mr-1 h-4 w-4" />
                )}
                Enviar para Aprovação
              </Button>
            )}
          </div>

          {/* Interações / Histórico / Anexos */}
          <TicketSheetTabs
            interactions={interactions}
            history={history}
            attachments={attachments}
            isClosed={isClosed}
            captureGateBlocked={captureGateBlocked}
            sendingInteraction={sendingInteraction}
            newInteraction={newInteraction}
            newInteractionMinutes={newInteractionMinutes}
            pendingImages={pendingImages}
            onPendingImagesChange={setPendingImages}
            onNewInteractionChange={setNewInteraction}
            onNewInteractionMinutesChange={setNewInteractionMinutes}
            onSendInteraction={handleSendInteraction}
            onAttach={handleAttach}
          />

          {/* Agente de Resposta IA */}
          {canUseAiReply && (
            <TicketAiReplyPanel
              ticketId={id!}
              ticketNumber={ticket.number}
              requesterName={ticket.requester_name}
              canEdit={!isClosed}
              onApplyDraft={handleApplyAiDraft}
            />
          )}

          {/* Total de Horas Lançadas — faixa compacta âmbar no rodapé da coluna */}
          <div className="flex items-center justify-between rounded-xl border border-amber-500/30 bg-amber-500/[0.06] px-4 py-3">
            <span className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-amber-700 dark:text-amber-400">
              <Clock className="h-4 w-4" /> Total de Horas Lançadas
            </span>
            <span className="font-mono text-base font-bold tabular-nums text-amber-800 dark:text-amber-300">
              {formatSeconds(ticket.accompaniment_seconds || 0)}
            </span>
          </div>
        </div>

        {/* Coluna direita — 1/3 da ficha */}
        <TicketSheetRightColumn
          ticket={ticket}
          ticketId={id!}
          actionLoading={actionLoading}
          canPauseWorkCycle={canPauseWorkCycle && !isClosed}
          canEditCategory={canEditCategory}
          canViewTriageHistory={canViewTriageHistory}
          canLaunchAccompaniment={canLaunchAccompaniment && !isClosed}
          isClosed={isClosed}
          cyclePaused={cyclePaused}
          cycleRunning={cycleRunning}
          liveCycleSeconds={liveCycleSeconds}
          captureGateBlocked={captureGateBlocked}
          openCyclePause={openCyclePause}
          onCycleAction={runAction}
          onCyclePause={() => setShowWorkCyclePause(true)}
          onSlaAction={runAction}
          onShowRequesterProfile={() => setShowRequesterProfile(true)}
          onShowAccompaniment={() => setShowAccompaniment(true)}
          onEditHours={
            lastLoggedInteraction ? () => setEditInteraction(lastLoggedInteraction) : undefined
          }
          onEditWorkedHours={canEditHours ? () => setShowWorkedHoursEdit(true) : undefined}
          canEditHours={canEditHours}
          canEditTicket={canEditCustomFields}
          onCategoryUpdated={refreshTicket}
          onReclassified={refreshTicket}
          canViewTicketViewers={canViewTicketViewers}
          canViewSlaHistory={canViewSlaHistory}
        />
      </div>

      {/* Diálogo de PAUSA DE SLA — motivo próprio (SlaPauseDialog) */}
      <SlaPauseDialog
        open={showSlaPause}
        onOpenChange={setShowSlaPause}
        onConfirm={handleConfirmSlaPause}
      />

      {/* Diálogo de PAUSA DO CICLO DE TRABALHO — próprio diálogo, nunca o de SLA */}
      <WorkCyclePauseDialog
        open={showWorkCyclePause}
        onOpenChange={setShowWorkCyclePause}
        onConfirm={handleConfirmWorkCyclePause}
      />

      <ResolveTicketDialog
        ticketId={id!}
        open={showResolve}
        onOpenChange={setShowResolve}
        onResolved={loadTicket}
      />

      <DelegateDialog
        ticketId={id!}
        open={showDelegate}
        onOpenChange={setShowDelegate}
        onDelegated={loadTicket}
      />

      <ChildTicketDialog
        parent={ticket}
        open={showChildTicket}
        onOpenChange={setShowChildTicket}
        onCreated={loadTicket}
      />

      <AssociateTicketsDialog
        ticket={ticket}
        open={showAssociate}
        onOpenChange={setShowAssociate}
        onAssociated={loadTicket}
      />

      {/* Diálogo "+ Acompanhamento" — lança horas de log e recarrega a ficha ao salvar */}
      <AccompanimentHoursDialog
        open={showAccompaniment}
        onOpenChange={setShowAccompaniment}
        ticketId={id!}
        ticketNumber={ticket.number}
        canEditCompetency={canEditHours}
        capturePending={hoursGateBlocked}
        captureGateExempt={captureGateExempt}
        onSaved={refreshTicket}
      />

      {/* Correção de horas — edição retroativa de lançamento de log (admin/qualidade) */}
      <AccompanimentEditDialog
        open={!!editInteraction}
        onOpenChange={(o) => {
          if (!o) setEditInteraction(null)
        }}
        interaction={
          editInteraction
            ? {
                id: editInteraction.id,
                content: editInteraction.content,
                duration_minutes: editInteraction.duration_minutes,
                created: editInteraction.created,
              }
            : null
        }
        capturePending={hoursGateBlocked}
        captureGateExempt={captureGateExempt}
        onSaved={refreshTicket}
      />

      {/* Correção de HORAS TRABALHADAS — recálculo operator_worked_seconds (admin/qualidade) */}
      <WorkedHoursEditDialog
        open={showWorkedHoursEdit}
        onOpenChange={setShowWorkedHoursEdit}
        ticketId={id!}
        liveSeconds={liveCycleSeconds}
        capturePending={hoursGateBlocked}
        captureGateExempt={captureGateExempt}
        onSaved={refreshTicket}
      />

      {/* Diálogo de perfil completo + histórico do solicitante */}
      <TicketRequesterProfileDialog
        open={showRequesterProfile}
        onOpenChange={setShowRequesterProfile}
        requesterEmail={ticket.requester_email}
        fallbackName={ticket.requester_name}
        currentTicketId={ticket.id}
      />

      {/* EXCLUIR chamado — diálogo de confirmação (rota do hook A0_ticket_delete) */}
      <DeleteTicketDialog
        open={showDelete}
        ticket={{ id, number: ticket.number, title: ticket.title }}
        onOpenChange={setShowDelete}
        onDeleted={handleDeletedTicket}
      />
    </div>
  )
}
