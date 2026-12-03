import { ClientResponseError } from 'pocketbase'

export type FieldErrors = Record<string, string>

export function extractFieldErrors(error: unknown): FieldErrors {
  if (!(error instanceof ClientResponseError)) return {}
  const data = error.response?.data
  if (!data || typeof data !== 'object') return {}
  const errors: FieldErrors = {}
  for (const [field, detail] of Object.entries(data)) {
    if (
      detail &&
      typeof detail === 'object' &&
      'message' in detail &&
      typeof (detail as { message: unknown }).message === 'string'
    ) {
      errors[field] = (detail as { message: string }).message
    }
  }
  return errors
}

/**
 * Mensagem de validação do SERVIDOR para erros de rotas customizadas
 * (hooks pb_hooks respondem { error: "..." } com status 400/409 etc., que o
 * PocketBase embute em ClientResponseError.response). Retorna null quando o
 * erro não carrega mensagem de servidor — o chamador usa o fallback padrão.
 */
export function getServerValidationMessage(error: unknown): string | null {
  if (!error || typeof error !== 'object') return null
  const res = (error as { response?: unknown }).response
  if (res && typeof res === 'object' && typeof (res as { error?: unknown }).error === 'string') {
    const msg = (res as { error: string }).error.trim()
    if (msg) return msg
  }
  return null
}

export function getErrorMessage(error: unknown): string {
  if (!(error instanceof ClientResponseError)) {
    return error instanceof Error ? error.message : 'An unexpected error occurred.'
  }
  const msgs = Object.values(extractFieldErrors(error))
  return msgs.length > 0 ? msgs.join(' ') : error.message || 'An unexpected error occurred.'
}
