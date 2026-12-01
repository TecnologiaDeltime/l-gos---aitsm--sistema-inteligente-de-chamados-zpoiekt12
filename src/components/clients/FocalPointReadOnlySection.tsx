import { useState, useCallback, useEffect, useMemo } from 'react'
import { Skeleton } from '@/components/ui/skeleton'
import { Badge } from '@/components/ui/badge'
import { Star, Mail, Phone, Building2, Info } from 'lucide-react'
import { getFocalPoints, type ClientContactRecord } from '@/services/client-contacts'
import { getCompanyUnitsByCompany, type CompanyUnitRecord } from '@/services/company-units'
import { useRealtime } from '@/hooks/use-realtime'

/**
 * Seção somente de consulta: exibe os pontos focais do cliente sem permitir
 * edição. O apontamento de quem é ponto focal é feito no cadastro do
 * colaborador (Colaboradores → "Ponto focal").
 */
export function FocalPointReadOnlySection({ clientId }: { clientId?: string }) {
  const [focalPoints, setFocalPoints] = useState<ClientContactRecord[]>([])
  const [branches, setBranches] = useState<CompanyUnitRecord[]>([])
  const [loading, setLoading] = useState(false)

  const loadData = useCallback(async () => {
    if (!clientId) return
    setLoading(true)
    try {
      const [fpsRes, branchesRes] = await Promise.allSettled([
        getFocalPoints(clientId),
        getCompanyUnitsByCompany(clientId),
      ])
      if (fpsRes.status === 'fulfilled') setFocalPoints(fpsRes.value)
      if (branchesRes.status === 'fulfilled') setBranches(branchesRes.value)
    } catch {
      /* ignore */
    } finally {
      setLoading(false)
    }
  }, [clientId])

  useEffect(() => {
    loadData()
  }, [loadData])

  useRealtime('client_contacts', () => loadData(), !!clientId)
  useRealtime('company_units', () => loadData(), !!clientId)

  const branchMap = useMemo(() => {
    const m: Record<string, string> = {}
    branches.forEach((b) => {
      m[b.id] = b.name
    })
    return m
  }, [branches])

  return (
    <div className="rounded-xl border bg-white p-4 dark:bg-slate-900 space-y-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <h3 className="text-base font-bold">Pontos Focais</h3>
          {focalPoints.length > 0 && (
            <Badge variant="secondary" className="h-5 px-1.5 text-xs">
              {focalPoints.length}
            </Badge>
          )}
        </div>
      </div>
      <p className="text-xs text-slate-500 flex items-start gap-1.5">
        <Info className="h-3.5 w-3.5 mt-0.5 shrink-0" />
        <span>
          Somente consulta. O apontamento do ponto focal é feito no cadastro do colaborador (seção
          Colaboradores).
        </span>
      </p>
      {loading ? (
        <Skeleton className="h-20 w-full" />
      ) : focalPoints.length === 0 ? (
        <p className="text-sm text-slate-500 text-center py-3">Nenhum ponto focal cadastrado.</p>
      ) : (
        <div className="max-h-64 overflow-y-auto pr-1 -mr-1 space-y-0.5">
          {focalPoints.map((fp) => (
            <div
              key={fp.id}
              className="flex items-start justify-between gap-2 rounded-md py-1 pl-2 pr-1"
            >
              <div className="space-y-0.5 text-sm min-w-0">
                <p className="font-semibold flex items-center gap-1.5 truncate">
                  <Star className="h-3.5 w-3.5 text-amber-500 shrink-0" />
                  <span className="truncate">{fp.full_name}</span>
                </p>
                {fp.email && (
                  <p className="text-xs text-slate-500 flex items-center gap-1 truncate">
                    <Mail className="h-3 w-3 shrink-0" />
                    <span className="truncate">{fp.email}</span>
                  </p>
                )}
                {fp.phone && (
                  <p className="text-xs text-slate-500 flex items-center gap-1 truncate">
                    <Phone className="h-3 w-3 shrink-0" />
                    <span className="truncate">{fp.phone}</span>
                  </p>
                )}
                <p className="text-xs text-slate-400 flex items-center gap-1 truncate">
                  <Building2 className="h-3 w-3 shrink-0" />
                  <span className="truncate">
                    {fp.unit ? branchMap[fp.unit] || '—' : 'Sem filial'}
                  </span>
                </p>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
