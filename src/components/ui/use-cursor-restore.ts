import { useCallback, useLayoutEffect, useRef } from 'react'

/**
 * Restaura a posição do cursor de um input mascarado DENTRO do mesmo commit do
 * React — useLayoutEffect roda após a mutação do DOM, mas ANTES da pintura.
 *
 * Por que não requestAnimationFrame: o rAF roda DEPOIS da pintura. Quando um
 * input controlado recebe um valor reformatado, o navegador joga o cursor para
 * o fim, a tela pinta nesse estado (o usuário VÊ o cursor pular) e só então o
 * rAF recoloca o cursor — e, em digitação rápida, o frame pode atrasar e a
 * restauração perde a corrida para a próxima tecla. Com useLayoutEffect o
 * cursor nunca é pintado fora do lugar.
 *
 * Uso: `restoreAfterRender(posição)` ANTES de commitar o novo valor (setState +
 * onChange); o hook aplica a posição logo após o render sincronamente e limpa
 * a marcação — mudanças de valor vindas de fora (carregamento, reset) não
 * movem o cursor.
 */
export function useCursorRestore(
  inputRef: React.RefObject<HTMLInputElement | null>,
  isEnabled?: () => boolean,
) {
  const pendingCursorRef = useRef<number | null>(null)
  const enabledRef = useRef(isEnabled)
  enabledRef.current = isEnabled

  const restoreAfterRender = useCallback((position: number) => {
    pendingCursorRef.current = position
  }, [])

  useLayoutEffect(() => {
    const desired = pendingCursorRef.current
    if (desired === null) return
    pendingCursorRef.current = null
    if (enabledRef.current && !enabledRef.current()) return
    const el = inputRef.current
    if (!el) return
    const pos = Math.max(0, desired)
    try {
      if (el.selectionStart !== pos || el.selectionEnd !== pos) {
        el.setSelectionRange(pos, pos)
      }
    } catch {
      // Inputs de outros tipos podem não suportar setSelectionRange — ignorar.
    }
  })

  return restoreAfterRender
}
