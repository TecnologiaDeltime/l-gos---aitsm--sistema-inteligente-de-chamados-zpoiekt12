import { useEffect, useMemo, useState } from 'react'
import { FolderOpen, Hand, Loader2, TriangleAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { getErrorMessage } from '@/lib/pocketbase/errors'
import {
  getCategories,
  isCategoryVisibleForScope,
  type CategoryRecord,
  type CategoryScope,
} from '@/services/categories'
import { updateTicket, type TicketRecord } from '@/services/tickets'

interface MissingCategoryAlertProps {
  ticket: TicketRecord
  /** true: chamado sem captura — após salvar, oferece também "Salvar e capturar". */
  capturePending: boolean
  /** true quando o operador pode editar categoria/subcategoria (tickets_categoria_edit). */
  canEditCategory: boolean
  /** Escopo do chamado: só oferece categorias compatíveis (interno|cliente). */
  ticketScope: CategoryScope
  onCapture: () => Promise<unknown>
  onUpdated: () => void
}

/**
 * Faixa vermelha de CATEGORIA OBRIGATÓRIA (0.0.697): chamado sem Categoria
 * principal e/ou Atividade (subcategoria) NÃO pode ser capturado — o gate no
 * hook A0_ticket_capture recusa, e aqui o operador corrige na ficha: escolher
 * categoria + atividade, salvar, e então capturar/trabalhar normalmente.
 * Reutiliza a permissão existente de edição de categoria (tickets_categoria_edit).
 */
export function MissingCategoryAlert({
  ticket,
  capturePending,
  canEditCategory,
  ticketScope,
  onCapture,
  onUpdated,
}: MissingCategoryAlertProps) {
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [categories, setCategories] = useState<CategoryRecord[]>([])
  const [categoryId, setCategoryId] = useState('')
  const [subcategoryId, setSubcategoryId] = useState('')

  const missing = !ticket.category || !ticket.subcategory

  useEffect(() => {
    if (!missing || categories.length > 0) return
    let isCurrent = true
    setLoading(true)
    getCategories(false)
      .then((list) => {
        if (isCurrent) setCategories(list || [])
      })
      .catch(() => {
        if (isCurrent) setCategories([])
      })
      .finally(() => {
        if (isCurrent) setLoading(false)
      })
    return () => {
      isCurrent = false
    }
  }, [missing, categories.length])

  // Filtro por ESCOPO (0.0.700): só ofertas categorias compatíveis com o chamado
  // — interno só lista escopo interno; cliente (portais) só lista escopo cliente.
  const parents = useMemo(
    () =>
      categories.filter(
        (c) => !c.parent && c.active !== false && isCategoryVisibleForScope(c, ticketScope),
      ),
    [categories, ticketScope],
  )
  const subs = useMemo(
    () => categories.filter((c) => c.parent && c.parent === categoryId && c.active !== false),
    [categories, categoryId],
  )

  const canSubmit = !!categoryId && !!subcategoryId

  const handleSave = async (alsoCapture: boolean) => {
    if (!categoryId || !subcategoryId) return
    setSaving(true)
    setError('')
    try {
      await updateTicket(ticket.id, {
        category: categoryId,
        subcategory: subcategoryId,
      })
      onUpdated()
      setOpen(false)
      if (alsoCapture) {
        try {
          await onCapture()
        } catch (err) {
          // Motivo do gate já aparece no toast da captura; mantém a faixa visível.
          console.error('[MissingCategoryAlert] captura após categorizar falhou:', err)
        }
      }
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  if (!missing) return null

  return (
    <>
      <div
        role="alert"
        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-500/40 bg-red-500/[0.06] px-4 py-3"
      >
        <div className="flex min-w-0 items-start gap-2">
          <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
          <div className="min-w-0">
            <p className="text-sm font-semibold text-red-800 dark:text-red-300">
              Chamado não pode ser capturado sem Categoria e atividade
            </p>
            <p className="text-xs text-red-700/90 dark:text-red-300/80">
              Informe a Categoria principal e a Atividade (subcategoria) — manual ou pela IA — antes
              de capturar
              {canEditCategory
                ? '. Use "Categorizar agora" para classificar e salvar aqui mesmo.'
                : '. Solicite a um perfil com permissão de edição de categoria.'}
            </p>
          </div>
        </div>
        {canEditCategory && (
          <Button
            size="sm"
            variant="outline"
            className="shrink-0 border-red-300 text-red-700 hover:bg-red-50 dark:border-red-900/60 dark:text-red-300 dark:hover:bg-red-950/40"
            onClick={() => setOpen(true)}
          >
            <FolderOpen className="mr-1 h-4 w-4" />
            Categorizar agora
          </Button>
        )}
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Categorizar o chamado {ticket.number}</DialogTitle>
            <DialogDescription>
              Informe a Categoria principal e a Atividade. Após salvar, a captura é liberada.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="missing-cat-parent">Categoria principal</Label>
              <Select
                value={categoryId}
                onValueChange={(v) => {
                  setCategoryId(v)
                  setSubcategoryId('')
                }}
                disabled={loading || saving}
              >
                <SelectTrigger id="missing-cat-parent">
                  <SelectValue placeholder={loading ? 'Carregando…' : 'Selecione a categoria'} />
                </SelectTrigger>
                <SelectContent>
                  {parents.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="missing-cat-sub">Atividade (subcategoria)</Label>
              <Select
                value={subcategoryId}
                onValueChange={setSubcategoryId}
                disabled={loading || saving || !categoryId || subs.length === 0}
              >
                <SelectTrigger id="missing-cat-sub">
                  <SelectValue
                    placeholder={
                      !categoryId
                        ? 'Escolha a categoria primeiro'
                        : subs.length === 0
                          ? 'Sem subatividades cadastradas'
                          : 'Selecione a atividade'
                    }
                  />
                </SelectTrigger>
                <SelectContent>
                  {subs.map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {error && (
              <p role="alert" className="text-xs font-medium text-destructive">
                {error}
              </p>
            )}
          </div>

          <DialogFooter className="flex-wrap gap-2">
            <Button variant="outline" onClick={() => setOpen(false)} disabled={saving}>
              Cancelar
            </Button>
            <Button onClick={() => handleSave(false)} disabled={saving || loading || !canSubmit}>
              {saving ? (
                <Loader2 className="mr-1 h-4 w-4 animate-spin" />
              ) : (
                <FolderOpen className="mr-1 h-4 w-4" />
              )}
              Salvar categoria
            </Button>
            {capturePending && (
              <Button onClick={() => handleSave(true)} disabled={saving || loading || !canSubmit}>
                <Hand className="mr-1 h-4 w-4" />
                Salvar e capturar
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
