import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import { validateHHMMSS } from '@/lib/duration'
import { useCursorRestore } from './use-cursor-restore'

export interface DurationInputProps extends Omit<
  React.InputHTMLAttributes<HTMLInputElement>,
  'value' | 'onChange'
> {
  /** Valor no formato "HH:MM:SS", string vazia ou número */
  value: string | number | undefined | null
  /** Callback disparado quando o valor muda. Retorna string formatada (ex.: "02:00:00" ou parcial "02:00") ou vazia. */
  onChange: (value: string) => void
  /**
   * Se true, quando o campo perde o foco ele normaliza para 6 dígitos completos ("HH:MM:SS")
   * com zeros à direita (ex.: "2" -> "02:00:00", "01:30" -> "01:30:00").
   * Padrão: true.
   */
  normalizeOnBlur?: boolean
  /**
   * Se true, ao receber foco seleciona todo o conteúdo, para que o primeiro
   * dígito digitado substitua o valor inteiro (ex.: digitar sobre "00:00:00").
   * Padrão: false.
   */
  selectAllOnFocus?: boolean
  /** Mensagem ou função de erro opcional para validação visual */
  errorMessage?: string
  /** Se true, valida obrigatoriedade (> 00:00:00) */
  requiredDuration?: boolean
  /** Callback opcional chamado quando o erro de validação muda */
  onErrorChange?: (error: string) => void
}

/**
 * Posições dos separadores ':' em "HH:MM:SS"
 * Índices:
 * 0, 1 -> HH
 * 2 -> ':'
 * 3, 4 -> MM
 * 5 -> ':'
 * 6, 7 -> SS
 */
const COLON_POSITIONS = [2, 5]

/**
 * Normaliza qualquer entrada (números soltos, valores parciais, colados) para HH:MM:SS completo.
 * Ex.:
 * - "2" -> "02:00:00"
 * - "20" -> "20:00:00"
 * - "0130" -> "01:30:00"
 * - "1:30" -> "01:30:00"
 * - "01:45:30" -> "01:45:30"
 */
export function normalizeDurationString(raw: string): string {
  const trimmed = (raw || '').trim()
  if (!trimmed) return ''

  // Se já tiver colons, respeita os blocos
  if (trimmed.includes(':')) {
    const parts = trimmed.split(':').map((p) => p.replace(/\D/g, ''))
    if (parts.length === 3) {
      const h = (parts[0] || '0').slice(0, 3).padStart(2, '0')
      const m = (parts[1] || '0').slice(0, 2).padStart(2, '0')
      const s = (parts[2] || '0').slice(0, 2).padStart(2, '0')
      return `${h}:${m}:${s}`
    }
    if (parts.length === 2) {
      const h = (parts[0] || '0').slice(0, 2).padStart(2, '0')
      const m = (parts[1] || '0').slice(0, 2).padStart(2, '0')
      return `${h}:${m}:00`
    }
    if (parts.length === 1) {
      const h = (parts[0] || '0').slice(0, 2).padStart(2, '0')
      return `${h}:00:00`
    }
  }

  // Apenas dígitos
  const digits = trimmed.replace(/\D/g, '')
  if (!digits) return ''
  const d = digits.slice(0, 6)
  if (d.length === 1) return `0${d}:00:00`
  if (d.length === 2) return `${d}:00:00`
  if (d.length === 3) return `${d.slice(0, 2)}:${d[2]}0:00`
  if (d.length === 4) return `${d.slice(0, 2)}:${d.slice(2, 4)}:00`
  if (d.length === 5) return `${d.slice(0, 2)}:${d.slice(2, 4)}:${d[4]}0`
  return `${d.slice(0, 2)}:${d.slice(2, 4)}:${d.slice(4, 6)}`
}

/**
 * Converte dígitos parciais digitados em formato amigável durante a digitação:
 * - 1 dígito: "0" -> "0"
 * - 2 dígitos: "02" -> "02:" (prepara para minutos)
 * - 3 dígitos: "02:1" -> "02:1"
 * - 4 dígitos: "02:15" -> "02:15:"
 * - 5 dígitos: "02:15:3"
 * - 6 dígitos: "02:15:30"
 */
export function formatProgressiveDuration(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 6)
  if (!digits) return ''
  if (digits.length <= 2) return digits
  if (digits.length <= 4) return `${digits.slice(0, 2)}:${digits.slice(2)}`
  return `${digits.slice(0, 2)}:${digits.slice(2, 4)}:${digits.slice(4)}`
}

/**
 * Campo de duração em HORAS:MINUTOS:SEGUNDOS (00:00:00) com ':' progressivo.
 *
 * Fluidez (correção do "cursor pula"): o cursor é restaurado SINCronamente no
 * mesmo commit do React (useLayoutEffect, antes da pintura) — nunca depois,
 * via requestAnimationFrame, que rodava após o navegador já ter reposicionado
 * o cursor no fim do campo. O valor CRU mantido localmente (displayRef) é a
 * fonte de verdade entre teclas: o valor do pai só é adotado fora do foco
 * (carregamento, reset, normalização do próprio blur).
 */
export const DurationInput = forwardRef<HTMLInputElement, DurationInputProps>(
  (
    {
      value,
      onChange,
      normalizeOnBlur = true,
      selectAllOnFocus = false,
      errorMessage,
      requiredDuration = false,
      onErrorChange,
      className,
      placeholder = '00:00:00',
      onBlur,
      onFocus,
      onKeyDown,
      disabled,
      ...rest
    },
    ref,
  ) => {
    const inputRef = useRef<HTMLInputElement>(null)
    useImperativeHandle(ref, () => inputRef.current as HTMLInputElement)

    const stringifiedValue = value != null ? String(value) : ''

    // Valor CRU mantido localmente enquanto o usuário digita: enquanto o campo
    // está em foco, este estado é a fonte da verdade e o valor que vem do pai
    // NUNCA sobrescreve o que foi digitado (evita dígito perdido/cursor
    // saltando pelo "eco" do estado do formulário). O pai é notificado a cada
    // tecla apenas para manter o estado do formulário em sincronia; a
    // normalização completa acontece no blur (e a conversão numérica, ao salvar).
    const [displayValue, setDisplayValue] = useState<string>(stringifiedValue)
    // Espelho síncrono do texto exibido — leitura imediata entre teclas
    // consecutivas, sem depender de o React já ter commitado o estado.
    const displayRef = useRef<string>(stringifiedValue)
    const isFocusedRef = useRef(false)
    const [isFocused, setIsFocused] = useState(false)
    const [internalError, setInternalError] = useState<string>('')

    const setDisplay = useCallback((next: string) => {
      displayRef.current = next
      setDisplayValue(next)
    }, [])

    // Adota o valor externo APENAS fora do foco (carregamento inicial, reset
    // do formulário, valor normalizado pelo próprio blur).
    useEffect(() => {
      if (!isFocusedRef.current && displayRef.current !== stringifiedValue) {
        setDisplay(stringifiedValue)
      }
    }, [stringifiedValue, setDisplay])

    // Validação visual do texto exibido (sem depender da identidade do callback).
    const onErrorChangeRef = useRef(onErrorChange)
    onErrorChangeRef.current = onErrorChange
    const lastErrorRef = useRef<string>('')
    useEffect(() => {
      const err =
        !displayValue && !requiredDuration ? '' : validateHHMMSS(displayValue, requiredDuration)
      setInternalError((prev) => (prev === err ? prev : err))
      if (onErrorChangeRef.current && lastErrorRef.current !== err) {
        lastErrorRef.current = err
        onErrorChangeRef.current(err)
      }
    }, [displayValue, requiredDuration])

    const restoreAfterRender = useCursorRestore(inputRef, () => isFocusedRef.current)

    const updateValueWithCursor = useCallback(
      (newVal: string, desiredCursor: number) => {
        setDisplay(newVal)
        restoreAfterRender(desiredCursor)
        onChange(newVal)
      },
      [onChange, restoreAfterRender, setDisplay],
    )

    const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
      onKeyDown?.(e)
      if (e.defaultPrevented) return

      const input = inputRef.current
      if (!input) return

      // Teclas de controle que deixamos passar
      if (
        e.key === 'Tab' ||
        e.key === 'Enter' ||
        e.key === 'Escape' ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey
      ) {
        return
      }

      const selStart = input.selectionStart ?? 0
      const selEnd = input.selectionEnd ?? 0
      const current = displayRef.current

      // 1. Navegação com setas: pula ':' naturalmente
      if (e.key === 'ArrowLeft') {
        if (selStart === selEnd && COLON_POSITIONS.includes(selStart - 1)) {
          e.preventDefault()
          const newPos = Math.max(0, selStart - 2)
          input.setSelectionRange(newPos, newPos)
        }
        return
      }

      if (e.key === 'ArrowRight') {
        if (selStart === selEnd && COLON_POSITIONS.includes(selStart)) {
          e.preventDefault()
          const newPos = Math.min(current.length, selStart + 2)
          input.setSelectionRange(newPos, newPos)
        }
        return
      }

      // 2. Se o usuário digitou ':' avança para o próximo segmento
      if (e.key === ':') {
        e.preventDefault()
        if (selStart <= 2) {
          // Pula para minutos (índice 3)
          const padded =
            current.slice(0, selStart).padStart(2, '0') +
            ':' +
            current.slice(selStart).replace(/^:/, '')
          updateValueWithCursor(padded, 3)
        } else if (selStart <= 5) {
          // Pula para segundos (índice 6)
          const before = current.slice(0, selStart)
          const after = current.slice(selStart).replace(/^:/, '')
          const formatted = `${before}:${after}`
          updateValueWithCursor(formatted, 6)
        }
        return
      }

      // 3. Backspace
      if (e.key === 'Backspace') {
        // Se há seleção, apaga a seleção
        if (selStart !== selEnd) {
          e.preventDefault()
          const next = current.slice(0, selStart) + current.slice(selEnd)
          const formatted = formatProgressiveDuration(next)
          updateValueWithCursor(formatted, selStart)
          return
        }

        // Se está no início, não faz nada
        if (selStart === 0) return

        e.preventDefault()
        // Se está logo após um ':', remove o dígito antes dele
        let removeIdx = selStart - 1
        if (current[removeIdx] === ':') {
          removeIdx -= 1
        }
        if (removeIdx < 0) return

        const chars = current.split('')
        chars.splice(removeIdx, 1)
        const next = chars.join('').replace(/::+/g, ':')
        const formatted = formatProgressiveDuration(next)
        const newCursor = Math.max(0, removeIdx)
        updateValueWithCursor(formatted, newCursor)
        return
      }

      // 4. Delete
      if (e.key === 'Delete') {
        if (selStart !== selEnd) {
          e.preventDefault()
          const next = current.slice(0, selStart) + current.slice(selEnd)
          const formatted = formatProgressiveDuration(next)
          updateValueWithCursor(formatted, selStart)
          return
        }

        e.preventDefault()
        let removeIdx = selStart
        if (current[removeIdx] === ':') {
          removeIdx += 1
        }
        if (removeIdx >= current.length) return

        const chars = current.split('')
        chars.splice(removeIdx, 1)
        const next = chars.join('')
        const formatted = formatProgressiveDuration(next)
        updateValueWithCursor(formatted, selStart)
        return
      }

      // 5. Dígitos 0-9
      if (/^\d$/.test(e.key)) {
        e.preventDefault()
        const digit = e.key

        // Se estiver selecionado tudo ou campo vazio
        if (selStart === 0 && (selEnd === current.length || current.length === 0)) {
          // Começando novo valor: coloca apenas o dígito digitado (NÃO pula para o final!)
          updateValueWithCursor(digit, 1)
          return
        }

        // Se tem uma seleção parcial
        if (selStart !== selEnd) {
          const rawJoined = current.slice(0, selStart) + digit + current.slice(selEnd)
          const digits = rawJoined.replace(/\D/g, '').slice(0, 6)
          const formatted = formatProgressiveDuration(digits)
          let nextCursor = selStart + 1
          if (COLON_POSITIONS.includes(nextCursor)) nextCursor += 1
          updateValueWithCursor(formatted, nextCursor)
          return
        }

        // Se já está com formato completo "00:00:00" e o usuário está sobrescrevendo na posição do cursor
        if (/^\d{2}:\d{2}:\d{2}$/.test(current)) {
          let target = selStart
          if (target === 2) target = 3
          if (target === 5) target = 6
          if (target >= 8) target = 7

          const chars = current.split('')
          chars[target] = digit
          const updated = chars.join('')
          let nextCursor = target + 1
          if (nextCursor === 2 || nextCursor === 5) nextCursor += 1
          updateValueWithCursor(updated, nextCursor)
          return
        }

        // Digitação progressiva normal (ex.: "0" -> "02" -> "02:0" -> ...)
        const rawJoined = current.slice(0, selStart) + digit + current.slice(selStart)
        const digits = rawJoined.replace(/\D/g, '').slice(0, 6)
        const formatted = formatProgressiveDuration(digits)

        // Calcula onde o cursor deve parar
        let nextCursor = selStart + 1
        // Se ao inserir gerou um ':' logo na frente do dígito inserido, pula ele
        if (formatted[nextCursor] === ':') {
          nextCursor += 1
        }
        updateValueWithCursor(formatted, nextCursor)
        return
      }

      // Outras teclas (letras, símbolos, teclados virtuais com key
      // "Unidentified"/keyCode 229): NÃO bloqueamos — deixamos o evento chegar
      // ao onChange, que sanitiza o texto via formatProgressiveDuration.
      // Bloquear aqui travaria a digitação em teclados de toque (mobile).
    }

    const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
      // Cobertura para teclados virtuais/IME (key "Unidentified"): o navegador
      // já inseriu o texto — remascama PROGRESSIVAMENTE (sem completar HH:MM:SS
      // no meio da digitação) preservando a posição relativa do cursor. A
      // normalização completa acontece só no blur.
      const raw = e.target.value
      if (!raw) {
        updateValueWithCursor('', 0)
        return
      }
      const formatted = formatProgressiveDuration(raw)
      if (formatted === displayRef.current) return
      const sel = e.target.selectionStart ?? raw.length
      const digitsBeforeCursor = raw.slice(0, Math.max(0, sel - 1)).replace(/\D/g, '').length
      let pos = 0
      let seen = 0
      while (pos < formatted.length && seen < digitsBeforeCursor + 1) {
        if (/\d/.test(formatted[pos])) seen += 1
        pos += 1
      }
      updateValueWithCursor(formatted, pos)
    }

    const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
      e.preventDefault()
      const text = e.clipboardData.getData('text') || ''
      const normalized = normalizeDurationString(text)
      if (normalized) {
        updateValueWithCursor(normalized, normalized.length)
      } else {
        const digits = text.replace(/\D/g, '').slice(0, 6)
        const formatted = formatProgressiveDuration(digits)
        updateValueWithCursor(formatted, formatted.length)
      }
    }

    const handleFocus = (e: React.FocusEvent<HTMLInputElement>) => {
      isFocusedRef.current = true
      setIsFocused(true)
      if (selectAllOnFocus) {
        // Seleciona tudo: o primeiro dígito substitui o valor inteiro
        // (ex.: digitar por cima do "00:00:00" do checkbox recém-marcado).
        requestAnimationFrame(() => {
          if (inputRef.current && isFocusedRef.current) {
            inputRef.current.select()
          }
        })
      }
      onFocus?.(e)
    }

    const handleBlurInternal = (e: React.FocusEvent<HTMLInputElement>) => {
      isFocusedRef.current = false
      setIsFocused(false)
      // Normalização SÓ no blur: a digitação nunca reformata o que já foi
      // digitado; o valor cru permanece intacto até o campo perder o foco.
      const current = displayRef.current.trim()
      if (normalizeOnBlur && current) {
        const normalized = normalizeDurationString(current)
        if (normalized !== displayRef.current) {
          setDisplay(normalized)
          onChange(normalized)
        }
      }
      onBlur?.(e)
    }

    const activeError = errorMessage || internalError

    return (
      <Input
        ref={inputRef}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        spellCheck={false}
        value={displayValue}
        onChange={handleChange}
        onKeyDown={handleKeyDown}
        onPaste={handlePaste}
        onFocus={handleFocus}
        onBlur={handleBlurInternal}
        placeholder={placeholder}
        disabled={disabled}
        maxLength={8}
        className={cn(
          'font-mono tracking-wider',
          activeError && 'border-red-500 focus-visible:ring-red-400',
          className,
        )}
        {...rest}
      />
    )
  },
)

DurationInput.displayName = 'DurationInput'
