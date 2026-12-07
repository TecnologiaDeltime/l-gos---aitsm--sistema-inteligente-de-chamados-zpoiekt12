import { Badge } from '@/components/ui/badge'

interface ContractStatusBadgeProps {
  status: string
}

const CONFIG: Record<string, string> = {
  Ativo:
    'bg-green-500/10 text-green-700 border-green-300 dark:bg-green-500/15 dark:text-green-300 dark:border-green-500/40',
  Inativo:
    'bg-slate-500/10 text-slate-600 border-slate-300 dark:bg-slate-500/15 dark:text-slate-300 dark:border-slate-500/40',
  Expirado:
    'bg-orange-500/10 text-orange-700 border-orange-300 dark:bg-orange-500/15 dark:text-orange-300 dark:border-orange-500/40',
  Cancelado:
    'bg-red-500/10 text-red-700 border-red-300 dark:bg-red-500/15 dark:text-red-300 dark:border-red-500/40',
}

/** Badge de status de contrato: Ativo, Inativo, Expirado, Cancelado. */
export function ContractStatusBadge({ status }: ContractStatusBadgeProps) {
  const s = status || 'Ativo'
  return (
    <Badge variant="outline" className={`itsm-badge ${CONFIG[s] ?? CONFIG.Inativo}`}>
      {s}
    </Badge>
  )
}
