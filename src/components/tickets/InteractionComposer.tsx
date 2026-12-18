import { useEffect, useRef, useState } from 'react'
import {
  Bold,
  Italic,
  List,
  ListOrdered,
  ImagePlus,
  Loader2,
  Send,
  Clock,
  X,
  Eraser,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { HHMMInput } from '@/components/ui/HHMMInput'
import { ContextTip } from '@/components/ContextTip'
import { AiTextProofreadPanel } from '@/components/AiTextProofreadPanel'
import { usePermissions } from '@/hooks/use-permissions'
import { cn } from '@/lib/utils'

const IMAGE_ACCEPT = 'image/png,image/jpeg,image/webp'
const MAX_IMAGES = 6
const MAX_FILE_BYTES = 10 * 1024 * 1024 // 10 MB

interface InteractionComposerProps {
  value: string
  onChange: (value: string) => void
  minutes: string
  onMinutesChange: (value: string) => void
  pendingFiles: File[]
  onPendingFilesChange: (files: File[]) => void
  sending: boolean
  onSend: () => void
  /** Texto do envio — "Enviar Interação" na ficha, "Comentar" em views menores. */
  sendLabel?: string
  /** Dica compacta usada em views menores (oculta a barra de dicas longa). */
  compact?: boolean
}

/**
 * Composer da log de acompanhamento — escrita rica (negrito, itálico, listas),
 * com inserção de imagens por COLA (Ctrl+V), ARRASTAR-E-SOLTAR ou botão de
 * anexo. As imagens ficam como miniaturas até o envio e são gravadas como
 * anexos vinculados à interação (ticket_attachments.interaction).
 */
export function InteractionComposer({
  value,
  onChange,
  minutes,
  onMinutesChange,
  pendingFiles,
  onPendingFilesChange,
  sending,
  onSend,
  sendLabel = 'Enviar Interação',
  compact = false,
}: InteractionComposerProps) {
  const { canEdit } = usePermissions()
  const canProofread = canEdit('tickets.tickets_ai_text_review')
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)

  // URLs de objeto das miniaturas — criadas uma vez por arquivo e revogadas
  // quando o arquivo sai da lista ou o composer desmonta.
  const [thumbUrls, setThumbUrls] = useState<string[]>([])
  useEffect(() => {
    const urls = pendingFiles.map((f) => URL.createObjectURL(f))
    setThumbUrls(urls)
    return () => urls.forEach((u) => URL.revokeObjectURL(u))
  }, [pendingFiles])

  const addFiles = (incoming: FileList | File[] | null) => {
    if (!incoming) return
    const accepted = Array.from(incoming).filter(
      (f) =>
        f.type.startsWith('image/') &&
        ['image/png', 'image/jpeg', 'image/webp'].includes(f.type) &&
        f.size <= MAX_FILE_BYTES,
    )
    if (!accepted.length) return
    const room = Math.max(0, MAX_IMAGES - pendingFiles.length)
    if (room === 0) return
    onPendingFilesChange([...pendingFiles, ...accepted.slice(0, room)])
  }

  const removeFile = (index: number) =>
    onPendingFilesChange(pendingFiles.filter((_, i) => i !== index))

  /** Envolve a seleção do textarea com marcadores de formatação (markdown). */
  const wrapSelection = (before: string, after: string = before) => {
    const el = textareaRef.current
    if (!el) return
    const { selectionStart: s, selectionEnd: e } = el
    const selected = value.slice(s, e) || 'texto'
    const next = `${value.slice(0, s)}${before}${selected}${after}${value.slice(e)}`
    onChange(next)
    requestAnimationFrame(() => {
      el.focus()
      el.setSelectionRange(s + before.length, s + before.length + selected.length)
    })
  }

  /** Prefixa a linha atual com marcador de lista. */
  const prefixLine = (marker: string) => {
    const el = textareaRef.current
    if (!el) return
    const { selectionStart: s } = el
    const lineStart = value.lastIndexOf('\n', s - 1) + 1
    const next = `${value.slice(0, lineStart)}${marker}${value.slice(lineStart)}`
    onChange(next)
    requestAnimationFrame(() => {
      el.focus()
      el.setSelectionRange(s + marker.length, s + marker.length)
    })
  }

  const canSend = !!value.trim() || pendingFiles.length > 0

  const toolBtn = 'h-8 w-8 p-0 text-muted-foreground hover:text-foreground focus-visible:ring-1'

  return (
    <div
      className={cn(
        'space-y-2 rounded-xl border bg-card/60 p-3 shadow-sm transition-colors',
        dragging && 'border-primary bg-primary/5',
      )}
      onDragOver={(e) => {
        e.preventDefault()
        setDragging(true)
      }}
      onDragLeave={(e) => {
        e.preventDefault()
        setDragging(false)
      }}
      onDrop={(e) => {
        e.preventDefault()
        setDragging(false)
        addFiles(e.dataTransfer.files)
      }}
    >
      {/* Barra de ferramentas de formatação */}
      <div className="flex flex-wrap items-center gap-1 border-b border-border/60 pb-2">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className={cn(toolBtn, 'font-bold')}
          title="Negrito"
          aria-label="Negrito"
          onClick={() => wrapSelection('**')}
        >
          <Bold className="h-4 w-4" aria-hidden="true" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className={cn(toolBtn, 'italic')}
          title="Itálico"
          aria-label="Itálico"
          onClick={() => wrapSelection('*')}
        >
          <Italic className="h-4 w-4" aria-hidden="true" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className={toolBtn}
          title="Lista com marcadores"
          aria-label="Lista com marcadores"
          onClick={() => prefixLine('- ')}
        >
          <List className="h-4 w-4" aria-hidden="true" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className={toolBtn}
          title="Lista numerada"
          aria-label="Lista numerada"
          onClick={() => prefixLine('1. ')}
        >
          <ListOrdered className="h-4 w-4" aria-hidden="true" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className={toolBtn}
          title="Inserir imagem (ou cole/arraste no campo)"
          aria-label="Inserir imagem"
          onClick={() => fileInputRef.current?.click()}
        >
          <ImagePlus className="h-4 w-4" aria-hidden="true" />
        </Button>
        {value && canProofread && (
          <AiTextProofreadPanel
            value={value}
            onApply={onChange}
            kind="log"
            iconOnly
            buttonLabel="Revisar com IA (correção de texto)"
          />
        )}
        {value && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className={toolBtn}
            title="Limpar texto"
            aria-label="Limpar texto"
            onClick={() => onChange('')}
          >
            <Eraser className="h-4 w-4" aria-hidden="true" />
          </Button>
        )}
        {!compact && (
          <span className="ml-auto text-[11px] text-muted-foreground">
            Cole (Ctrl+V) ou arraste prints aqui
          </span>
        )}
      </div>

      {/* Painel de sugestão da correção (abaixo do campo, quando houver) */}

      {/* Campo de escrita — altura maior para registros explicativos */}
      <Textarea
        ref={textareaRef}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        rows={compact ? 4 : 6}
        placeholder={
          compact
            ? 'Escreva a log do atendimento…'
            : 'Descreva o atendimento realizado. Use **negrito**, *itálico* e listas — e cole ou arraste prints para ilustrar.'
        }
        onPaste={(e) => {
          const imgs = Array.from(e.clipboardData.files)
          if (imgs.length) {
            e.preventDefault()
            addFiles(imgs)
          }
        }}
      />

      {/* Miniaturas das imagens pendentes */}
      {pendingFiles.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {pendingFiles.map((f, i) => (
            <div key={`${f.name}-${i}-${f.size}`} className="relative">
              <img
                src={thumbUrls[i]}
                alt={`Imagem ${i + 1} — ${f.name}`}
                width={72}
                height={72}
                className="h-[72px] w-[72px] rounded-md border object-cover"
              />
              <button
                type="button"
                aria-label={`Remover imagem ${f.name}`}
                title="Remover imagem"
                onClick={() => removeFile(i)}
                className="absolute -right-1.5 -top-1.5 rounded-full bg-destructive p-0.5 text-white shadow focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              >
                <X className="h-3 w-3" aria-hidden="true" />
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1.5">
          <Clock className="h-4 w-4 shrink-0 text-muted-foreground" />
          <span className="whitespace-nowrap text-xs font-medium text-muted-foreground">
            Tempo&nbsp;(00:00)
          </span>
          {!compact && (
            <ContextTip
              label="Como lançar o tempo da interação"
              text="O tempo lançado aqui soma nas HORAS DE LOG do chamado. Formato HH:MM: digite primeiro a hora e depois os minutos (0130 vira 01:30, 1030 vira 10:30). Os dois-pontos aparecem sozinhos. Deixe vazio para registrar a interação sem tempo."
              align="start"
            />
          )}
          <HHMMInput
            value={minutes}
            onChange={onMinutesChange}
            aria-label="Tempo da interação (horas e minutos)"
            className="w-24"
          />
        </div>
        <span className="ml-auto text-[11px] tabular-nums text-muted-foreground">
          {value.length} caracteres
        </span>
        <Button size="sm" onClick={onSend} disabled={sending || !canSend}>
          {sending ? (
            <Loader2 className="mr-1 h-4 w-4 animate-spin" />
          ) : (
            <Send className="mr-1 h-4 w-4" />
          )}
          {sendLabel}
        </Button>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept={IMAGE_ACCEPT}
        multiple
        className="hidden"
        aria-label="Anexar imagens"
        onChange={(e) => {
          addFiles(e.target.files)
          e.target.value = ''
        }}
      />
    </div>
  )
}
