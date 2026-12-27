import type { ContractRecord } from '@/services/contracts'

/**
 * Nome legível de contrato: a coleção contracts NÃO tem campo de nome —
 * o rótulo canônico é `número · nome do cliente` (mesmo formato do BI).
 */
export const formatContractLabel = (
  contract: (Pick<ContractRecord, 'number'> & { expand?: any }) | undefined | null,
  clientName?: string,
): string => {
  const number = contract?.number?.trim() || ''
  const client = clientName || contract?.expand?.company?.trade_name || ''
  if (number && client) return `${number} · ${client}`
  return number || client || ''
}
