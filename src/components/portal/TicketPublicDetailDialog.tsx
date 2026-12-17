import React, { useState, useEffect } from 'react'
import {
  MessageSquare,
  Send,
  User,
  Clock,
  ShieldCheck,
  CheckCircle2,
  Star,
  AlertCircle,
  ThumbsUp,
  RotateCcw,
  AlertTriangle,
  RefreshCw,
} from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Badge } from '@/components/ui/badge'
import { StatusBadge } from '@/components/StatusBadge'
import { PriorityBadge } from '@/components/PriorityBadge'
import { TicketRecord, updateTicket } from '@/services/tickets'
import {
  getTicketPublicLogs,
  addTicketPublicComment,
  reopenTicketFromPortal,
  PublicLogRecord,
} from '@/services/client-portal'
import {
  getReopenWindowDays,
  DEFAULT_REOPEN_WINDOW_DAYS,
} from '@/services/client-notification-settings'
import pb from '@/lib/pocketbase/client'
import { formatDateTime } from '@/lib/date-format'
import { useToast } from '@/hooks/use-toast'
import { InteractionImages, type InteractionImage } from '@/components/tickets/InteractionImages'

interface TicketPublicDetailDialogProps {
  ticket: TicketRecord | null
  open: boolean
  onOpenChange: (open: boolean) => void
  currentUserId?: string
  onTicketUpdated?: () => void
}

export default function TicketPublicDetailDialog({
  ticket,
  open,
  onOpenChange,
  currentUserId,
  onTicketUpdated,
}: TicketPublicDetailDialogProps) {
  const { toast } = useToast()
  const [logs, setLogs] = useState<PublicLogRecord[]>([])
  const [loading, setLoading] = useState(false)
  const [commentText, setCommentText] = useState('')
  const [submitting, setSubmitting] = useState(false)

  // Pesquisa de satisfação
  const [satisfactionScore, setSatisfactionScore] = useState<number>(0)
  const [hoverScore, setHoverScore] = useState<number>(0)
  const [satisfactionComment, setSatisfactionComment] = useState<string>('')
  const [savingSatisfaction, setSavingSatisfaction] = useState(false)
  const [satisfactionSaved, setSatisfactionSaved] = useState(false)

  // Configuração e Estado de Reabertura
  const [reopenDays, setReopenDays] = useState<number>(DEFAULT_REOPEN_WINDOW_DAYS)
  const [reopenModalOpen, setReopenModalOpen] = useState(false)
  const [reopenReason, setReopenReason] = useState('')
  const [reopening, setReopening] = useState(false)

  // Carrega a configuração de dias para reabertura da empresa do chamado
  useEffect(() => {
    if (ticket?.company) {
      getReopenWindowDays(ticket.company)
        .then((days) => setReopenDays(days))
        .catch(() => setReopenDays(DEFAULT_REOPEN_WINDOW_DAYS))
    }
  }, [ticket?.company])

  // Cálculo de prazo de reabertura
  // O chamado deve estar com status 'Resolvido'
  const isResolved = ticket?.status === 'Resolvido'

  // Data de referência de resolução: resolution_date ou updated
  const resolvedDateStr = ticket?.resolution_date || ticket?.updated
  const resolvedDate = resolvedDateStr ? new Date(resolvedDateStr) : null

  // Prazo em milissegundos
  const deadlineDate =
    resolvedDate && !isNaN(resolvedDate.getTime())
      ? new Date(resolvedDate.getTime() + reopenDays * 24 * 60 * 60 * 1000)
      : null

  const now = new Date()
  const isWithinReopenWindow = !!(deadlineDate && now <= deadlineDate)
  const hasReopenExpired = !!(deadlineDate && now > deadlineDate)

  // Imagens (ticket_attachments) de cada log pública, por id da interação
  const [logImages, setLogImages] = useState<Record<string, InteractionImage[]>>({})

  // Carrega e inicializa dados
  const loadLogs = async () => {
    if (!ticket) return
    try {
      setLoading(true)
      const data = await getTicketPublicLogs(ticket.id)
      setLogs(data)
      // Carrega as imagens das logs em paralelo; falha de galeria não bloqueia a timeline
      const results = await Promise.allSettled(
        data.map(async (log) => {
          const imgs = await pb.collection('ticket_attachments').getFullList<InteractionImage>({
            filter: `interaction = "${log.id}"`,
            sort: 'created',
          })
          return [log.id, imgs] as const
        }),
      )
      const map: Record<string, InteractionImage[]> = {}
      for (const r of results) {
        if (r.status === 'fulfilled' && r.value[1].length) map[r.value[0]] = r.value[1]
      }
      setLogImages(map)
    } catch {
      toast({
        title: 'Erro ao carregar timeline',
        description: 'Não foi possível carregar os logs públicos do chamado.',
        variant: 'destructive',
      })
    } finally {
      setLoading(false)
    }
  }

  // Sincroniza dados da pesquisa de satisfação se já existirem no chamado
  useEffect(() => {
    if (open && ticket) {
      loadLogs()
      setCommentText('')

      const existingScore = (ticket as any).satisfaction_score || 0
      const existingComment = (ticket as any).satisfaction_comment || ''
      setSatisfactionScore(existingScore)
      setSatisfactionComment(existingComment)
      setSatisfactionSaved(existingScore > 0)
    }
  }, [open, ticket])

  // Enviar Resposta / Comentário público
  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!ticket || !commentText.trim()) return

    // Obtém o ID do autor logado (currentUserId ou pb.authStore.record?.id)
    const authorId = currentUserId || pb.authStore.record?.id || (pb.authStore.model as any)?.id

    if (!authorId) {
      toast({
        title: 'Sessão não identificada',
        description: 'Por favor, faça login novamente para enviar respostas.',
        variant: 'destructive',
      })
      return
    }

    try {
      setSubmitting(true)
      await addTicketPublicComment(ticket.id, authorId, commentText.trim())
      toast({
        title: 'Resposta enviada!',
        description: 'Sua mensagem foi gravada e já está visível na thread do chamado.',
      })
      setCommentText('')
      await loadLogs()
      if (onTicketUpdated) onTicketUpdated()
    } catch (err: any) {
      toast({
        title: 'Erro ao enviar comentário',
        description: err?.message || 'Falha ao registrar mensagem.',
        variant: 'destructive',
      })
    } finally {
      setSubmitting(false)
    }
  }

  // Gravar Pesquisa de Satisfação
  const handleSaveSatisfaction = async () => {
    if (!ticket) return
    if (satisfactionScore < 1 || satisfactionScore > 5) {
      toast({
        title: 'Avaliação necessária',
        description: 'Por favor, selecione de 1 a 5 estrelas para avaliar o atendimento.',
        variant: 'destructive',
      })
      return
    }

    // Regra estrita: ao selecionar SOMENTE 1 estrela, comentário é OBRIGATÓRIO
    if (satisfactionScore === 1 && !satisfactionComment.trim()) {
      toast({
        title: 'Comentário obrigatório para 1 estrela',
        description:
          'Ao selecionar 1 estrela (muito ruim), por favor descreva o motivo no comentário para que possamos melhorar.',
        variant: 'destructive',
      })
      return
    }

    try {
      setSavingSatisfaction(true)
      const nowIso = new Date().toISOString()

      // 1. Grava no chamado (tickets)
      await updateTicket(ticket.id, {
        satisfaction_score: satisfactionScore,
        satisfaction_comment: satisfactionComment.trim() || undefined,
        satisfaction_responded_at: nowIso,
      } as any)

      // 2. Grava ou atualiza também na coleção satisfaction_surveys se possível
      try {
        const respondentId =
          currentUserId || pb.authStore.record?.id || (pb.authStore.model as any)?.id
        await pb.collection('satisfaction_surveys').create({
          ticket: ticket.id,
          company: ticket.company,
          respondent: respondentId || undefined,
          overall_score: satisfactionScore,
          quality_score: satisfactionScore,
          solution_score: satisfactionScore,
          comment: satisfactionComment.trim() || undefined,
          responded_at: nowIso,
        })
      } catch (surveyErr) {
        // Não bloqueia caso a coleção satisfaction_surveys já tenha token ou rule diferente
        console.warn('Registro em satisfaction_surveys informativo:', surveyErr)
      }

      setSatisfactionSaved(true)
      toast({
        title: 'Avaliação gravada com sucesso!',
        description: 'Agradecemos o seu feedback sobre este atendimento.',
      })

      if (onTicketUpdated) onTicketUpdated()
    } catch (err: any) {
      toast({
        title: 'Erro ao registrar avaliação',
        description: err?.message || 'Falha ao salvar a pesquisa de satisfação.',
        variant: 'destructive',
      })
    } finally {
      setSavingSatisfaction(false)
    }
  }

  // Ação de Reabertura do Chamado
  const handleConfirmReopen = async () => {
    if (!ticket) return
    const trimmed = reopenReason.trim()
    if (!trimmed) {
      toast({
        title: 'Motivo obrigatório',
        description: 'É obrigatório informar o motivo para reabrir este chamado.',
        variant: 'destructive',
      })
      return
    }

    try {
      setReopening(true)
      const authorId = currentUserId || pb.authStore.record?.id || (pb.authStore.model as any)?.id

      await reopenTicketFromPortal({
        ticketId: ticket.id,
        reason: trimmed,
        userId: authorId,
      })

      toast({
        title: 'Chamado reaberto com sucesso!',
        description:
          'O chamado retornou para a fila de atendimento da equipe de suporte com o motivo registrado.',
      })

      setReopenModalOpen(false)
      setReopenReason('')
      await loadLogs()
      if (onTicketUpdated) onTicketUpdated()
    } catch (err: any) {
      console.error('Erro ao reabrir chamado:', err)
      toast({
        title: 'Erro ao reabrir chamado',
        description: err.message || 'Não foi possível reabrir o chamado.',
        variant: 'destructive',
      })
    } finally {
      setReopening(false)
    }
  }

  if (!ticket) return null

  const starLabels: Record<number, string> = {
    1: '1 estrela — Muito Ruim',
    2: '2 estrelas — Ruim',
    3: '3 estrelas — Regular',
    4: '4 estrelas — Bom',
    5: '5 estrelas — Excelente',
  }

  const activeStar = hoverScore || satisfactionScore

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh] flex flex-col p-0 overflow-hidden rounded-2xl border-border/80 shadow-2xl">
        <DialogHeader className="p-5 sm:p-6 pb-4 border-b border-border/70 bg-gradient-to-r from-card to-amber-500/5">
          <div className="flex flex-wrap items-center justify-between gap-2 pr-6">
            <div className="flex items-center gap-2">
              <span className="font-mono text-sm font-extrabold text-[#D97706] dark:text-[#FCD34D] px-2 py-0.5 rounded-md bg-amber-500/10 border border-amber-500/25">
                #{ticket.number}
              </span>
              <StatusBadge status={ticket.status} />
              <PriorityBadge priority={ticket.priority} />
            </div>
            <div className="flex items-center gap-2">
              <Badge
                variant="outline"
                className="text-xs border-amber-500/30 text-amber-700 dark:text-amber-300 bg-amber-500/10 font-medium"
              >
                SLA: {ticket.sla_status || 'Dentro do Prazo'}
              </Badge>

              {/* Botão de Reabertura no Topo se Resolvido */}
              {isResolved && (
                <Button
                  size="sm"
                  variant={isWithinReopenWindow ? 'default' : 'outline'}
                  disabled={!isWithinReopenWindow}
                  onClick={() => {
                    setReopenReason('')
                    setReopenModalOpen(true)
                  }}
                  className={`text-xs gap-1.5 h-8 px-3 font-bold transition-all ${
                    isWithinReopenWindow
                      ? 'bg-[#D97706] hover:bg-amber-600 text-white shadow-xs'
                      : 'opacity-60 cursor-not-allowed text-muted-foreground border-dashed'
                  }`}
                  title={
                    isWithinReopenWindow
                      ? `Reabrir chamado (prazo de ${reopenDays} dia(s) até ${deadlineDate ? formatDateTime(deadlineDate.toISOString()) : ''})`
                      : `Prazo de reabertura expirado (${reopenDays} dia(s) após a resolução)`
                  }
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  {isWithinReopenWindow ? 'Reabrir Chamado' : 'Prazo de Reabertura Expirado'}
                </Button>
              )}
            </div>
          </div>
          <DialogTitle className="text-lg sm:text-xl font-black text-foreground mt-2.5 line-clamp-2 tracking-tight">
            {ticket.title}
          </DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground flex flex-wrap items-center gap-2 sm:gap-3 mt-1.5">
            <span className="inline-flex items-center gap-1">
              <Clock className="h-3 w-3 text-amber-500" />
              Aberto em {formatDateTime(ticket.created)}
            </span>
            {ticket.expand?.category?.name && (
              <span className="text-foreground/80">
                • Atividade: <strong>{ticket.expand.category.name}</strong>
              </span>
            )}
          </DialogDescription>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {/* Banner de Status Resolvido e Opção de Reabertura */}
          {isResolved && (
            <div
              className={`p-3.5 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs ${
                isWithinReopenWindow
                  ? 'bg-amber-500/10 border-amber-500/30'
                  : 'bg-muted/40 border-border/80 text-muted-foreground'
              }`}
            >
              <div className="space-y-0.5">
                <div className="flex items-center gap-1.5 font-bold text-foreground">
                  <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                  <span>Chamado marcado como Resolvido pela equipe</span>
                </div>
                <p className="text-muted-foreground text-[11px] leading-relaxed">
                  {isWithinReopenWindow ? (
                    <span>
                      Caso o problema persista ou você precise de continuidade, a reabertura está{' '}
                      <strong>
                        disponível até{' '}
                        {deadlineDate ? formatDateTime(deadlineDate.toISOString()) : ''}
                      </strong>{' '}
                      (prazo configurado de {reopenDays} dia{reopenDays === 1 ? '' : 's'}).
                    </span>
                  ) : (
                    <span>
                      O prazo de reabertura para este chamado ({reopenDays} dia
                      {reopenDays === 1 ? '' : 's'}) foi <strong>encerrado</strong> em{' '}
                      {deadlineDate ? formatDateTime(deadlineDate.toISOString()) : 'data anterior'}.
                      Se precisar de novo suporte, por favor abra um novo chamado.
                    </span>
                  )}
                </p>
              </div>

              <Button
                size="sm"
                disabled={!isWithinReopenWindow}
                onClick={() => {
                  setReopenReason('')
                  setReopenModalOpen(true)
                }}
                className={`text-xs gap-1.5 shrink-0 ${
                  isWithinReopenWindow
                    ? 'bg-amber-600 hover:bg-amber-700 text-white font-semibold'
                    : 'opacity-50 cursor-not-allowed bg-muted text-muted-foreground'
                }`}
              >
                <RotateCcw className="h-3.5 w-3.5" />
                {isWithinReopenWindow ? 'Reabrir Chamado' : 'Prazo Expirado'}
              </Button>
            </div>
          )}

          {/* Descrição Inicial do Chamado */}
          <div className="p-4 rounded-lg bg-muted/40 border space-y-1.5">
            <div className="flex items-center justify-between text-xs text-muted-foreground font-semibold">
              <span className="flex items-center gap-1.5">
                <User className="h-3.5 w-3.5 text-amber-500" />
                {ticket.requester_name || 'Solicitante'} ({ticket.requester_email || 'E-mail'})
              </span>
              <span>Abertura</span>
            </div>
            <p className="text-xs text-foreground whitespace-pre-wrap leading-relaxed">
              {ticket.description || 'Sem descrição fornecida.'}
            </p>
          </div>

          {/* =========================================================================
              PESQUISA DE SATISFAÇÃO (1 a 5 Estrelas)
              ========================================================================= */}
          <div className="p-4 rounded-xl border bg-card/80 space-y-3 shadow-2xs">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Star className="h-4 w-4 text-amber-500 fill-amber-500" />
                <h4 className="text-xs font-bold uppercase tracking-wider text-foreground">
                  Pesquisa de Satisfação do Chamado
                </h4>
              </div>
              {satisfactionSaved && (
                <Badge className="bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border-emerald-500/30 text-[10px] gap-1">
                  <CheckCircle2 className="h-3 w-3" /> Avaliação Gravada
                </Badge>
              )}
            </div>

            <p className="text-xs text-muted-foreground">
              Como você avalia o atendimento prestado para este chamado? (1 = muito ruim, 5 =
              excelente)
            </p>

            {/* Estrelas interativas */}
            <div className="flex items-center gap-1.5 pt-1">
              {[1, 2, 3, 4, 5].map((star) => {
                const filled = star <= (hoverScore || satisfactionScore)
                return (
                  <button
                    key={star}
                    type="button"
                    onClick={() => setSatisfactionScore(star)}
                    onMouseEnter={() => setHoverScore(star)}
                    onMouseLeave={() => setHoverScore(0)}
                    className="p-1 rounded-md transition-transform hover:scale-110 focus:outline-hidden"
                    title={starLabels[star]}
                  >
                    <Star
                      className={`h-6 w-6 transition-colors ${
                        filled
                          ? 'text-amber-500 fill-amber-500 drop-shadow-xs'
                          : 'text-zinc-400 dark:text-zinc-600 hover:text-amber-400'
                      }`}
                    />
                  </button>
                )
              })}
              {activeStar > 0 && (
                <span className="text-xs font-semibold text-amber-600 dark:text-amber-400 ml-2">
                  {starLabels[activeStar]}
                </span>
              )}
            </div>

            {/* Alerta de 1 estrela com comentário obrigatório */}
            {satisfactionScore === 1 && (
              <div className="flex items-start gap-2 p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-700 dark:text-rose-300 text-xs">
                <AlertCircle className="h-4 w-4 flex-shrink-0 mt-0.5 text-rose-500" />
                <span>
                  <strong>Atenção:</strong> Ao avaliar com 1 estrela (muito ruim), o comentário é{' '}
                  <strong>obrigatório</strong>. Explique o que aconteceu para acionarmos a gerência.
                </span>
              </div>
            )}

            {/* Campo de comentário da avaliação */}
            <div className="space-y-1.5 pt-1">
              <label className="text-xs font-semibold text-foreground flex items-center justify-between">
                <span>Comentário sobre o atendimento</span>
                {satisfactionScore === 1 ? (
                  <span className="text-[10px] text-rose-500 font-bold uppercase tracking-wider">
                    * Obrigatório para 1 estrela
                  </span>
                ) : (
                  <span className="text-[10px] text-muted-foreground font-normal">Opcional</span>
                )}
              </label>
              <Textarea
                rows={2}
                placeholder={
                  satisfactionScore === 1
                    ? 'Descreva obrigatoriamente os motivos que levaram à nota 1...'
                    : 'Deixe seu comentário ou sugestão de melhoria...'
                }
                value={satisfactionComment}
                onChange={(e) => setSatisfactionComment(e.target.value)}
                className={`text-xs resize-none ${
                  satisfactionScore === 1 && !satisfactionComment.trim()
                    ? 'border-rose-500 focus-visible:ring-rose-500'
                    : ''
                }`}
              />
            </div>

            <div className="flex items-center justify-between pt-1">
              {satisfactionSaved && satisfactionScore > 0 ? (
                <span className="text-[11px] text-muted-foreground">
                  Nota registrada: <strong>{satisfactionScore} estrela(s)</strong>
                  {satisfactionComment ? ` • "${satisfactionComment}"` : ''}
                </span>
              ) : (
                <span className="text-[11px] text-muted-foreground">
                  Sua avaliação ajuda a monitorar os padrões de qualidade da sua organização.
                </span>
              )}

              <Button
                type="button"
                size="sm"
                onClick={handleSaveSatisfaction}
                disabled={
                  savingSatisfaction ||
                  satisfactionScore === 0 ||
                  (satisfactionScore === 1 && !satisfactionComment.trim())
                }
                className="bg-[#D97706] hover:bg-amber-600 text-white text-xs font-bold gap-1.5 h-8 shadow-xs"
              >
                <ThumbsUp className="h-3.5 w-3.5" />
                {savingSatisfaction
                  ? 'Salvando...'
                  : satisfactionSaved
                    ? 'Atualizar Avaliação'
                    : 'Gravar Avaliação'}
              </Button>
            </div>
          </div>

          {/* Timeline de Logs Públicos */}
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                <MessageSquare className="h-3.5 w-3.5 text-amber-500" />
                Histórico & Logs Públicos ({logs.length})
              </h4>
              <Badge variant="secondary" className="text-[10px] text-muted-foreground font-normal">
                Notas internas do operador são ocultadas automaticamente
              </Badge>
            </div>

            {loading ? (
              <div className="py-8 text-center text-xs text-muted-foreground flex flex-col items-center justify-center gap-2">
                <RefreshCw className="h-5 w-5 animate-spin text-amber-500" />
                <span>Carregando interações públicas...</span>
              </div>
            ) : logs.length === 0 ? (
              <div className="py-8 text-center border border-dashed rounded-xl text-xs text-muted-foreground">
                Nenhum log público registrado até o momento.
              </div>
            ) : (
              <div className="relative pl-4 border-l-2 border-amber-500/30 space-y-4">
                {logs.map((log) => {
                  const authorRole = log.expand?.author?.role || ''
                  const isStaff =
                    authorRole === 'admin' ||
                    authorRole === 'gestor' ||
                    authorRole === 'operador' ||
                    authorRole === 'tecnico'
                  const isAiResponse = log.content?.includes('[Resposta Automática por IA]')

                  return (
                    <div
                      key={log.id}
                      className={`relative rounded-xl p-4 text-xs space-y-2 shadow-2xs border transition-all ${
                        isAiResponse
                          ? 'bg-amber-500/5 border-amber-500/30 ring-1 ring-amber-500/20'
                          : isStaff
                            ? 'bg-card border-border/80'
                            : 'bg-muted/30 border-border/60'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 font-semibold">
                          <span
                            className={
                              isAiResponse
                                ? 'text-[#D97706] dark:text-[#FCD34D] font-bold flex items-center gap-1.5'
                                : isStaff
                                  ? 'text-amber-600 dark:text-amber-400 font-bold'
                                  : 'text-foreground'
                            }
                          >
                            {isAiResponse
                              ? '🤖 Agente de Inteligência Artificial'
                              : log.expand?.author?.name || 'Participante'}
                          </span>
                          <Badge
                            variant={isAiResponse ? 'default' : 'secondary'}
                            className={`text-[10px] px-2 py-0.5 h-auto font-bold ${
                              isAiResponse
                                ? 'bg-[#D97706] text-white hover:bg-amber-600'
                                : isStaff
                                  ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30'
                                  : 'text-muted-foreground'
                            }`}
                          >
                            {isAiResponse
                              ? 'Resposta IA'
                              : isStaff
                                ? 'Atendimento Suporte'
                                : 'Cliente'}
                          </Badge>
                        </div>
                        <span className="text-[11px] text-muted-foreground flex items-center gap-1">
                          <Clock className="h-3 w-3" />
                          {formatDateTime(log.created)}
                        </span>
                      </div>
                      <p className="text-foreground whitespace-pre-wrap leading-relaxed text-xs">
                        {log.content}
                      </p>
                      {logImages[log.id]?.length > 0 && (
                        <InteractionImages images={logImages[log.id]} layout="row" />
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </div>

        {/* Formulário de Novo Comentário Público */}
        <div className="p-4 sm:p-5 border-t border-border/80 bg-card/90">
          <form onSubmit={handleAddComment} className="space-y-3">
            <Textarea
              placeholder="Adicione uma resposta ou informação complementar ao chamado..."
              rows={2}
              value={commentText}
              onChange={(e) => setCommentText(e.target.value)}
              className="text-xs resize-none rounded-xl"
            />
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11px] text-muted-foreground flex items-center gap-1">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                Mensagem pública visível para a equipe de atendimento
              </p>
              <Button
                type="submit"
                size="sm"
                disabled={submitting || !commentText.trim()}
                className="bg-[#D97706] hover:bg-amber-600 text-white font-bold text-xs gap-1.5 h-8.5 px-3.5 shadow-sm"
              >
                <Send className="h-3.5 w-3.5" />
                {submitting ? 'Enviando...' : 'Enviar Resposta'}
              </Button>
            </div>
          </form>
        </div>
      </DialogContent>

      {/* =========================================================================
          MODAL DE CONFIRMAÇÃO DE REABERTURA (MOTIVO OBRIGATÓRIO)
          ========================================================================= */}
      <Dialog open={reopenModalOpen} onOpenChange={setReopenModalOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-foreground flex items-center gap-2">
              <RotateCcw className="h-5 w-5 text-amber-500" />
              Reabrir Chamado #{ticket.number}
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              O chamado voltará imediatamente para a fila de atendimento da equipe técnica e o SLA
              de solução será retomado.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 pt-2 text-xs">
            <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/20 text-amber-800 dark:text-amber-300 flex items-start gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-500" />
              <span>
                <strong>Importante:</strong> Descreva detalhadamente o que ainda não foi solucionado
                ou o que voltou a apresentar falha. O motivo será visível na timeline pública do
                chamado.
              </span>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-foreground flex items-center justify-between">
                <span>Motivo da Reabertura</span>
                <span className="text-[10px] text-rose-500 font-bold uppercase tracking-wider">
                  * Obrigatório
                </span>
              </label>
              <Textarea
                rows={3}
                placeholder="Explique obrigatoriamente por que o chamado precisa ser reaberto..."
                value={reopenReason}
                onChange={(e) => setReopenReason(e.target.value)}
                className={`text-xs resize-none ${
                  !reopenReason.trim() ? 'border-amber-500/50' : 'border-emerald-500'
                }`}
                autoFocus
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setReopenModalOpen(false)}
                disabled={reopening}
                className="text-xs"
              >
                Cancelar
              </Button>

              <Button
                type="button"
                size="sm"
                onClick={handleConfirmReopen}
                disabled={reopening || !reopenReason.trim()}
                className="bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold gap-1.5"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                {reopening ? 'Reabrindo...' : 'Confirmar Reabertura'}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </Dialog>
  )
}
