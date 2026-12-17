import pb from '@/lib/pocketbase/client'
import { getErrorMessage } from '@/lib/pocketbase/errors'

export type ProofreadKind = 'log' | 'resolution'

export interface ProofreadResult {
  corrected: string
  revised: boolean
  agent: string
  message: string
}

export class ProofreadUnavailableError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ProofreadUnavailableError'
  }
}

/**
 * Corretor de Texto por IA — consulta a rota POST /backend/v1/ai/text-proofread,
 * que consulta o agente nativo 'corretor-texto' e devolve a versão revisada
 * como SUGESTÃO. Somente leitura: nada é gravado aqui.
 */
export async function proofreadText(text: string, kind: ProofreadKind): Promise<ProofreadResult> {
  try {
    const res = await pb.send<ProofreadResult>('/backend/v1/ai/text-proofread', {
      method: 'POST',
      body: { text, kind },
    })
    return {
      corrected: typeof res.corrected === 'string' ? res.corrected : '',
      revised: Boolean(res.revised),
      agent: typeof res.agent === 'string' ? res.agent : '',
      message: typeof res.message === 'string' ? res.message : '',
    }
  } catch (err) {
    // 4xx do backend trazem mensagens amigáveis próprias; 5xx/rede viram aviso
    // genérico — em qualquer caso o texto do operador permanece intacto.
    const msg = getErrorMessage(err)
    if (err && typeof err === 'object' && 'status' in err) {
      const status = (err as { status?: number }).status || 0
      if (status >= 400 && status < 500) {
        throw new ProofreadUnavailableError(msg)
      }
    }
    throw new ProofreadUnavailableError(
      msg || 'Não foi possível revisar o texto agora. Tente novamente em instantes.',
    )
  }
}
