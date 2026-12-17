import { useMemo, useState } from 'react'
import { Sparkles, Check, X, Loader2, AlertTriangle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  proofreadText,
  ProofreadUnavailableError,
  type ProofreadKind,
} from '@/services/ai-text-proofread'
import { useToast } from '@/hooks/use-toast'
import { cn } from '@/lib/utils'

interface AiTextProofreadProps {
  /** Texto atual do campo — é o que será revisado. */
  value: string
  /** Callback de APLICAR: substitui o conteúdo do campo pela versão corrigida. */
  onApply: (corrected: string) => void
  kind: ProofreadKind
  /** Rótulo do botão de revisão. */
  buttonLabel?: string
  /** Classes do botão (para integrar à barra de ferramentas). */
  buttonClassName?: string
  /** Compacto: só o botão, sem rótulo. */
  iconOnly?: boolean
  disabled?: boolean
}

/** Palavra → token com flag de mudança (para o diff simples palavra a palavra). */
function diffWords(original: string, corrected: string) {
  const origTokens = original.split(/(\s+)/)
  const corrTokens = corrected.split(/(\s+)/)
  const norm = (s: string) =>
    s
      .normalize('NFC')
      .toLowerCase()
      .replace(/[.,;:!?)("']/g, '')
  const a = origTokens.filter((t) => t.trim())
  const b = corrTokens.filter((t) => t.trim())
  const n = a.length
  const m = b.length
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0))
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] =
        norm(a[i]) === norm(b[j]) ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1])
    }
  }
  const removed = new Set<number>()
  const inserted = new Set<number>()
  let i = 0
  let j = 0
  while (i < n && j < m) {
    if (norm(a[i]) === norm(b[j])) {
      i++
      j++
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      removed.add(i++)
    } else {
      inserted.add(j++)
    }
  }
  while (i < n) removed.add(i++)
  while (j < m) inserted.add(j++)
  return { corrTokens, inserted, unchanged: (k: number) => !inserted.has(k) }
}

/**
 * Corretor de Texto por IA — painel de SUGESTÃO: botão "Revisar com IA" +
 * painel com o texto sugerido (diff simples: alterações em verde).
 * NUNCA aplica sozinho: o operador decide entre Aplicar e Descartar.
 * Falha da IA: aviso amigável (toast) e texto do campo intacto.
 * Preserva a formatação do composer rico: aplica a versão corrigida no
 * CAMPO (via onChange), sem tocar nas imagens pendentes nem nos anexos.
 */
export function AiTextProofreadPanel({
  value,
  onApply,
  kind,
  buttonLabel = 'Revisar com IA',
  buttonClassName,
  iconOnly = false,
  disabled = false,
}: AiTextProofreadProps) {
  const { toast } = useToast()
  const [loading, setLoading] = useState(false)
  const [suggestion, setSuggestion] = useState<string | null>(null)
  const [justApplied, setJustApplied] = useState(false)

  const diff = useMemo(
    () => (suggestion ? diffWords(value, suggestion) : null),
    [value, suggestion],
  )

  const handleProofread = async () => {
    if (!value.trim() || loading) return
    setLoading(true)
    try {
      const res = await proofreadText(value, kind)
      if (!res.revised || !res.corrected) {
        toast({
          title: res.message || 'A IA não conseguiu revisar o texto agora.',
          description: 'Seu texto permaneceu intacto — tente novamente em instantes.',
        })
        return
      }
      if (res.corrected.trim() === value.trim()) {
        toast({ title: 'Nenhum erro encontrado no texto. 👍' })
        return
      }
      setSuggestion(res.corrected)
      setJustApplied(false)
    } catch (err) {
      const msg =
        err instanceof ProofreadUnavailableError
          ? err.message
          : 'Não foi possível revisar o texto agora. Tente novamente em instantes.'
      toast({
        title: 'Correção por IA indisponível',
        description: msg,
        variant: 'destructive',
      })
    } finally {
      setLoading(false)
    }
  }

  const handleApply = () => {
    if (!suggestion) return
    onApply(suggestion)
    setJustApplied(true)
    setSuggestion(null)
  }

  const handleDiscard = () => {
    setSuggestion(null)
    setJustApplied(false)
  }

  return (
    <div className="inline-flex flex-col items-start gap-2 min-w-0">
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className={cn(
          'h-8 w-8 p-0 text-muted-foreground hover:text-foreground focus-visible:ring-1',
          buttonClassName,
        )}
        title={buttonLabel}
        aria-label={buttonLabel}
        onClick={handleProofread}
        disabled={disabled || loading || !value.trim()}
      >
        {loading ? (
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
        ) : (
          <Sparkles className="h-4 w-4" aria-hidden="true" />
        )}
      </Button>
      {suggestion !== null && (
        <div
          className="w-full max-w-full rounded-lg border border-emerald-500/40 bg-emerald-500/5 p-3 space-y-2"
          role="region"
          aria-label="Sugestão de correção da IA"
        >
          <div className="flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400">
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            Sugestão de correção da IA — alterações destacadas
          </div>
          <div className="max-h-48 overflow-y-auto rounded-md border bg-background p-2.5 text-sm leading-relaxed whitespace-pre-wrap">
            {diff
              ? diff.corrTokens.map((tok, k) =>
                  diff.unchanged(k) ? (
                    <span key={k}>{tok}</span>
                  ) : (
                    <span
                      key={k}
                      className="rounded bg-emerald-500/20 text-emerald-900 underline decoration-emerald-600/60 decoration-2 underline-offset-2 dark:text-emerald-200"
                    >
                      {tok}
                    </span>
                  ),
                )
              : suggestion}
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              size="sm"
              className="h-7 bg-emerald-600 hover:bg-emerald-700"
              onClick={handleApply}
            >
              <Check className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
              Aplicar correção
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-7"
              onClick={handleDiscard}
            >
              <X className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
              Descartar
            </Button>
            {justApplied && (
              <span className="text-xs text-muted-foreground">Correção aplicada ao campo.</span>
            )}
          </div>
        </div>
      )}
      {justApplied && suggestion === null && (
        <div className="flex items-center gap-1.5 text-xs text-emerald-700 dark:text-emerald-400">
          <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
          Correção aplicada ao campo.
        </div>
      )}
    </div>
  )
}
