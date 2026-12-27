/**
 * URL de exportação de dados para BI (Integração BI).
 *
 * Fonte única: registro key="global" de system_settings, campo bi_export_token
 * (semeado pela migração 0742). O token NUNCA é exibido na tela — apenas a
 * URL-base da rota. Fallback fixo para a URL do backend do cliente PocketBase.
 */
import pb from '@/lib/pocketbase/client'

export const BI_EXPORT_PATH = '/backend/v1/export/bi'

/** URL base do backend (sem barra final) para montar a URL de exportação. */
export function getBiExportBaseUrl(): string {
  return pb.buildURL('').replace(/\/$/, '')
}

/** URL completa da rota de exportação de BI (sem o token). */
export function getBiExportUrl(): string {
  return getBiExportBaseUrl() + BI_EXPORT_PATH
}
