import { useState } from 'react'
import { toast } from '@/hooks/use-toast'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Clock, Info, Loader2, Save } from 'lucide-react'
import {
  PERIOD_CLOSING_DEFAULT_TIME,
  savePeriodClosingAutoTime,
  usePeriodClosingAutoTime,
} from '@/hooks/use-period-closing-auto-time'

interface PeriodClosingAutoTimeTabProps {
  canEdit: boolean
}

const TIME_RE = /^([01]?\d|2[0-3]):([0-5]\d)$/

/** Normaliza a digitação para a máscara HH:MM (2 dígitos + ':' + 2 dígitos). */
function maskTimeInput(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 4)
  if (digits.length <= 2) return digits
  return digits.slice(0, 2) + ':' + digits.slice(2)
}

/** Valida HH:MM com limites reais (0–23h, 0–59min). */
function isValidTime(value: string): boolean {
  if (!TIME_RE.test(value)) return false
  const [h, m] = value.split(':').map((p) => parseInt(p, 10))
  return h >= 0 && h <= 23 && m >= 0 && m <= 59
}

/** Converte "HH:MM" UTC para o equivalente no fuso de Brasília (UTC-3). */
function toBrazilTime(hhmm: string): string {
  if (!isValidTime(hhmm)) return '—'
  const [h, m] = hhmm.split(':').map((p) => parseInt(p, 10))
  const total = ((h - 3 + 24) % 24) * 60 + m
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`
}

export function PeriodClosingAutoTimeTab({ canEdit }: PeriodClosingAutoTimeTabProps) {
  const { time, setTime, loading } = usePeriodClosingAutoTime()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const isValid = isValidTime(time)
  const dirty = time !== PERIOD_CLOSING_DEFAULT_TIME

  const handleSave = async () => {
    if (!canEdit) return
    if (!isValidTime(time)) {
      setError('Informe um horário válido (0–23h, 0–59min).')
      return
    }
    setSaving(true)
    setError(null)
    try {
      const saved = await savePeriodClosingAutoTime(time)
      setTime(saved.value)
      toast({
        title: 'Horário do fechamento automático salvo',
        description: `O disparo passará a respeitar ${saved.value} (UTC).`,
      })
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Falha ao salvar o horário.'
      setError(msg)
      toast({ title: 'Erro ao salvar', description: msg, variant: 'destructive' })
    } finally {
      setSaving(false)
    }
  }

  if (loading) {
    return (
      <Card className="itsm-card">
        <CardContent className="p-8 text-center text-sm text-muted-foreground">
          Carregando configuração do fechamento automático...
        </CardContent>
      </Card>
    )
  }

  return (
    <Card className="itsm-card max-w-2xl">
      <CardHeader className="border-b border-border/80">
        <div className="flex items-center gap-2">
          <Clock className="h-4 w-4 text-amber-500" />
          <CardTitle className="text-base font-semibold">
            Horário do disparo automático do Fechamento de Período
          </CardTitle>
        </div>
        <CardDescription>
          Define a hora (em UTC) em que o sistema inicia automaticamente o fechamento do mês
          anterior, entre os dias 1 e 3 de cada mês.
        </CardDescription>
      </CardHeader>

      <CardContent className="p-6 space-y-4">
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor="period-closing-auto-time" className="text-sm font-medium">
              Horário do disparo (HH:MM)
            </Label>
            {!canEdit && (
              <span className="text-xs text-muted-foreground">
                Somente leitura — sem permissão de edição
              </span>
            )}
          </div>
          <Input
            id="period-closing-auto-time"
            value={time}
            onChange={(e) => {
              const masked = maskTimeInput(e.target.value)
              setTime(masked)
              setError(isValidTime(masked) ? null : error)
            }}
            onBlur={() => {
              if (time && !isValidTime(time)) {
                setError('Informe um horário válido (0–23h, 0–59min).')
              }
            }}
            placeholder="06:30"
            inputMode="numeric"
            maxLength={5}
            autoComplete="off"
            disabled={!canEdit || saving}
            aria-invalid={!!error}
            aria-describedby="period-closing-auto-time-error period-closing-auto-time-help"
            className={cn('w-32 font-mono text-center tracking-widest', error && 'border-red-500')}
          />
          {error && (
            <p id="period-closing-auto-time-error" className="text-xs text-red-500">
              {error}
            </p>
          )}
        </div>

        <div
          id="period-closing-auto-time-help"
          className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-600 dark:text-amber-400"
        >
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <div className="space-y-1">
            <p>
              O horário é <strong>UTC</strong> (relógio do servidor). O fuso de Brasília é{' '}
              <strong>UTC-3</strong>: {time || PERIOD_CLOSING_DEFAULT_TIME} UTC ≈{' '}
              <strong>{toBrazilTime(time || PERIOD_CLOSING_DEFAULT_TIME)}</strong> em Brasília.
            </p>
            <p>
              O disparo acontece automaticamente entre os dias 1 e 3 do mês (com catch-up se o
              servidor estiver fora do ar na virada). Se o horário configurado for alterado depois
              de já disparado no dia, nenhuma segunda execução ocorre.
            </p>
          </div>
        </div>
      </CardContent>

      <CardFooter className="border-t border-border/80 p-6">
        <Button
          type="button"
          onClick={handleSave}
          disabled={!canEdit || saving || !isValid || loading}
          className="itsm-btn-secondary"
        >
          {saving ? (
            <>
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Salvando...
            </>
          ) : (
            <>
              <Save className="mr-2 h-4 w-4" />
              Salvar horário
            </>
          )}
        </Button>
        {dirty && isValid && canEdit && (
          <span className="ml-3 text-xs text-muted-foreground">
            Diferente do padrão ({PERIOD_CLOSING_DEFAULT_TIME})
          </span>
        )}
      </CardFooter>
    </Card>
  )
}

export default PeriodClosingAutoTimeTab
