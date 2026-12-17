import { useState } from 'react'
import { Paperclip, Loader2, History, MessageSquare, Download, Pencil } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { getAttachmentFileUrl } from '@/services/attachments'
import type { TicketAttachmentRecord } from '@/services/attachments'
import type { TicketInteractionRecord } from '@/services/tickets'
import { formatSeconds } from '@/lib/duration'
import { MarkdownLite } from '@/lib/markdown-lite'
import { InteractionComposer } from '@/components/tickets/InteractionComposer'
import { InteractionImages } from '@/components/tickets/InteractionImages'

export interface HistoryRecord {
  id: string
  action: string
  field?: string
  old_value?: string
  new_value?: string
  created: string
  expand?: { user?: { id: string; name?: string; email?: string } }
}

interface TicketSheetTabsProps {
  interactions: TicketInteractionRecord[]
  history: HistoryRecord[]
  attachments: TicketAttachmentRecord[]
  isClosed: boolean
  /** Permissão admin_accompaniment_hours_edit — habilita clicar no tempo da log para corrigi-lo. */
  canEditHours?: boolean
  /** Abre a correção do tempo de um lançamento específico (origin != Cronômetro). */
  onEditLogTime?: (interaction: TicketInteractionRecord) => void
  /** Gate de captura (v0.0.696): sem captura, o envio de interação nem aparece. */
  captureGateBlocked?: boolean
  sendingInteraction: boolean
  newInteraction: string
  newInteractionMinutes: string
  onNewInteractionChange: (value: string) => void
  onNewInteractionMinutesChange: (value: string) => void
  /** Imagens pendentes do composer (coladas/arrastadas) — gravadas no envio. */
  pendingImages: File[]
  onPendingImagesChange: (files: File[]) => void
  onSendInteraction: () => void
  onAttach: (files: FileList | null) => void
}

/**
 * Abas Interações / Histórico / Anexos da Ficha do Chamado — reutilizável
 * pela ficha em página (/tickets/:id) e pelo painel da Tela Dividida.
 */
export function TicketSheetTabs({
  interactions,
  history,
  attachments,
  isClosed,
  canEditHours,
  onEditLogTime,
  captureGateBlocked,
  sendingInteraction,
  newInteraction,
  newInteractionMinutes,
  onNewInteractionChange,
  onNewInteractionMinutesChange,
  pendingImages,
  onPendingImagesChange,
  onSendInteraction,
  onAttach,
}: TicketSheetTabsProps) {
  const [sendingAttachment, setSendingAttachment] = useState(false)

  // Imagens da interação: anexos vinculados por `interaction`, em ordem de envio.
  const imagesOf = (interactionId: string) =>
    attachments.filter((a) => a.interaction === interactionId)

  return (
    <Tabs defaultValue="interactions">
      <TabsList>
        <TabsTrigger value="interactions">
          <MessageSquare className="mr-1 h-4 w-4" /> Interações ({interactions.length})
        </TabsTrigger>
        <TabsTrigger value="history">
          <History className="mr-1 h-4 w-4" /> Histórico
        </TabsTrigger>
        <TabsTrigger value="attachments">
          <Paperclip className="mr-1 h-4 w-4" /> Anexos ({attachments.length})
        </TabsTrigger>
      </TabsList>

      {/* Aba Interações — com campo de tempo por interação */}
      <TabsContent value="interactions" className="space-y-3">
        {interactions.length === 0 && (
          <p className="text-sm text-muted-foreground">Nenhuma interação registrada.</p>
        )}
        {interactions.map((it) => (
          <div key={it.id} className="rounded-lg border p-3">
            <div className="mb-1 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
              <span className="font-medium text-foreground">
                {it.expand?.author?.name || 'Sistema'}
              </span>
              <span className="flex items-center gap-2">
                {typeof it.duration_minutes === 'number' &&
                  it.duration_minutes > 0 &&
                  (() => {
                    // Tipo correto do lançamento: Cronômetro = Horas trabalhadas;
                    // log de acompanhamento = Horas de log (antes mostrava sempre
                    // "de trabalho"). Com a permissão de correção, o tempo da log
                    // é clicável para ajuste.
                    const isWorked = it.origin === 'Cronômetro'
                    const label = isWorked ? 'Horas trabalhadas' : 'Horas de log'
                    const editable = !!canEditHours && !!onEditLogTime && !isWorked
                    const text = `${formatSeconds(it.duration_minutes! * 60)} · ${label}`
                    return editable ? (
                      <button
                        type="button"
                        onClick={() => onEditLogTime?.(it)}
                        title="Clique para corrigir o tempo lançado"
                        className="inline-flex items-center rounded-full border border-border px-2 py-0.5 text-[10px] text-muted-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                      >
                        <Pencil className="mr-1 h-3 w-3" aria-hidden="true" />
                        {text}
                      </button>
                    ) : (
                      <Badge variant="outline" className="text-[10px]">
                        {text}
                      </Badge>
                    )
                  })()}
                <span>
                  {it.type} · {new Date(it.created).toLocaleString('pt-BR')}
                </span>
              </span>
            </div>
            <MarkdownLite text={it.content} className="text-sm leading-relaxed" />
            <InteractionImages images={imagesOf(it.id)} />
          </div>
        ))}
        {/* GATE DE CAPTURA (v0.0.696): chamado aberto não capturado não mostra
            o composer de interação — no lugar, a orientação de capturar (a faixa
            âmbar "Capturar agora" no topo da ficha executa a ação). Após a
            captura o composer volta ao normal. */}
        {!isClosed && captureGateBlocked && (
          <p className="rounded-lg border border-amber-500/40 bg-amber-500/[0.06] px-3 py-2 text-xs font-medium text-amber-800 dark:text-amber-300">
            Capture o chamado antes de registrar interações (regra de gestão de atendimento).
          </p>
        )}
        {!isClosed && !captureGateBlocked && (
          <div className="pt-2">
            <InteractionComposer
              value={newInteraction}
              onChange={onNewInteractionChange}
              minutes={newInteractionMinutes}
              onMinutesChange={onNewInteractionMinutesChange}
              pendingFiles={pendingImages}
              onPendingFilesChange={onPendingImagesChange}
              sending={sendingInteraction}
              onSend={onSendInteraction}
            />
          </div>
        )}
      </TabsContent>

      {/* Aba Histórico */}
      <TabsContent value="history" className="space-y-2">
        {history.length === 0 && (
          <p className="text-sm text-muted-foreground">Nenhum evento registrado.</p>
        )}
        {history.map((h) => (
          <div key={h.id} className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-muted-foreground">
              {new Date(h.created).toLocaleString('pt-BR')}
            </span>
            <Badge variant="outline" className="text-[10px]">
              {h.action}
            </Badge>
            {h.field && <span className="font-mono">{h.field}</span>}
            {h.new_value && (
              <span className="text-muted-foreground">
                {h.old_value ? `${h.old_value} → ` : ''}
                {h.new_value}
              </span>
            )}
            <span className="text-muted-foreground">
              por {h.expand?.user?.name || h.expand?.user?.email || 'sistema'}
            </span>
          </div>
        ))}
      </TabsContent>

      {/* Aba Anexos */}
      <TabsContent value="attachments" className="space-y-2">
        {attachments.length === 0 && <p className="text-sm text-muted-foreground">Nenhum anexo.</p>}
        {attachments.map((a) => (
          <a
            key={a.id}
            href={getAttachmentFileUrl(a)}
            target="_blank"
            rel="noreferrer"
            className="flex items-center justify-between rounded border px-2 py-1.5 text-xs hover:bg-muted/50"
          >
            <span className="truncate">{a.file_name || a.file}</span>
            <Download className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          </a>
        ))}
        {!isClosed && (
          <label className="mt-2 inline-flex cursor-pointer items-center gap-1.5 text-xs text-primary hover:underline">
            {sendingAttachment && <Loader2 className="h-3 w-3 animate-spin" />}
            <input
              type="file"
              multiple
              className="hidden"
              onChange={(e) => {
                setSendingAttachment(true)
                Promise.resolve(onAttach(e.target.files)).finally(() => setSendingAttachment(false))
              }}
            />
            Anexar arquivo…
          </label>
        )}
      </TabsContent>
    </Tabs>
  )
}
