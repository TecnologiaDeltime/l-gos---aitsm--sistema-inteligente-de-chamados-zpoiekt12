import { useEffect, useMemo, useRef, useState } from 'react'
import { PanelRightOpen } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { KANBAN_COLUMNS } from '@/lib/kanban-constants'
import { DEFAULT_KANBAN_STATUSES } from '@/lib/kanban-columns'
import { cn } from '@/lib/utils'

interface KanbanColumnPickerProps {
  visible: string[]
  onChange: (next: string[]) => void
}

/** Rótulo de coluna do Kanban ("Atribuído" é exibido como "Em aberto"). */
function getStatusDisplayName(status: string): string {
  if (status === 'Atribuído') return 'Em aberto'
  return status
}

/**
 * Seletor de VISIBILIDADE das colunas do Kanban (seleção múltipla). A lista
 * segue a ordem canônica do domínio; a mudança é aplicada na hora e persistida
 * pelo próprio KanbanBoard/kanban-columns (localStorage).
 */
export function KanbanColumnPicker({ visible, onChange }: KanbanColumnPickerProps) {
  const [open, setOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const columns = useMemo(() => KANBAN_COLUMNS as readonly string[], [])
  const selectedCount = visible.length

  const toggle = (status: string, checked: boolean) => {
    if (checked) {
      // Mantém a ordem canônica ao re-adicionar uma coluna.
      const next = columns.filter((s) => visible.includes(s) || s === status)
      onChange(next)
    } else {
      // Nunca deixa o quadro sem nenhuma coluna.
      if (visible.length <= 1) return
      onChange(visible.filter((s) => s !== status))
    }
  }

  const applyDefaults = () => onChange([...DEFAULT_KANBAN_STATUSES])

  const showAll = () => onChange([...columns])

  // Volta o foco ao gatilho ao fechar (Popover sem Trigger controlado).
  const handleOpenChange = (next: boolean) => {
    setOpen(next)
    if (!next) {
      requestAnimationFrame(() => triggerRef.current?.focus())
    }
  }

  // Fecha com Escape mesmo com o foco dentro do conteúdo.
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open])

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>
        <Button
          ref={triggerRef}
          type="button"
          variant="outline"
          size="sm"
          className="h-11 shrink-0 lg:h-9"
          aria-expanded={open}
          aria-haspopup="true"
          aria-label={`Colunas do Kanban — ${selectedCount} de ${columns.length} visíveis`}
          onClick={() => setOpen((v) => !v)}
        >
          <PanelRightOpen className="mr-1 h-3.5 w-3.5" />
          Colunas
          <span className="ml-1 rounded-full bg-muted px-1.5 text-[10px] font-semibold text-muted-foreground">
            {selectedCount}
          </span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72 p-3">
        <p className="mb-2 text-xs font-semibold text-foreground">Colunas visíveis</p>
        <p className="mb-3 text-[11px] leading-snug text-muted-foreground">
          Escolha quais status aparecem no Kanban. A preferência fica salva neste navegador.
        </p>
        <div
          className="max-h-64 space-y-1 overflow-y-auto pr-1"
          role="group"
          aria-label="Status do Kanban"
        >
          {columns.map((status) => {
            const checked = visible.includes(status)
            const isDerived = status === 'Pausado'
            return (
              <div
                key={status}
                className={cn(
                  'flex items-center gap-2 rounded-md px-2 py-1.5 transition-colors',
                  checked ? 'bg-accent/60' : 'hover:bg-accent/30',
                )}
              >
                <Checkbox
                  id={`kanban-col-${status}`}
                  checked={checked}
                  disabled={checked && visible.length <= 1}
                  onCheckedChange={(v) => toggle(status, v === true)}
                />
                <Label
                  htmlFor={`kanban-col-${status}`}
                  className="flex-1 cursor-pointer text-xs font-normal"
                >
                  {getStatusDisplayName(status)}
                  {isDerived && (
                    <span className="ml-1 text-[10px] text-muted-foreground">(SLA pausado)</span>
                  )}
                </Label>
              </div>
            )
          })}
        </div>
        <div className="mt-3 flex items-center justify-between border-t pt-2">
          <Button type="button" variant="ghost" size="sm" className="h-7 text-xs" onClick={showAll}>
            Mostrar todos
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 text-xs"
            onClick={applyDefaults}
          >
            Restaurar padrão
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  )
}
