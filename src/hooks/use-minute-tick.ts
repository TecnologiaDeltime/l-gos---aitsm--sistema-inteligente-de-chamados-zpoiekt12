import { useEffect, useState } from 'react'

/**
 * Devolve "now" (ms) atualizado a cada minuto — suficiente para o contador de
 * SLA diminuir dentro do expediente e congelar/retomar ao cruzar o fim da
 * janela de funcionamento, sem recarregar a página.
 */
export function useMinuteTick(nowMs: number = Date.now()): number {
  const [now, setNow] = useState(nowMs)
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 60_000)
    // Sincroniza de volta quando a aba retoma o foco (volta de suspensão).
    const onVisible = () => {
      if (document.visibilityState === 'visible') setNow(Date.now())
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.clearInterval(id)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [])
  return now
}
