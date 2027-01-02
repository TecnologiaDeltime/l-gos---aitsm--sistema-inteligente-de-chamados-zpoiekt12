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
import { CalendarDays, Clock, Info, Loader2, Save, Send } from 'lucide-react'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import {
  PERIOD_CLOSING_DEFAULT_DAY_END,
  PERIOD_CLOSING_DEFAULT_DAY_START,
  PERIOD_CLOSING_DEFAULT_TIME,
  parsePeriodClosingAutoDay,
  savePeriodClosingAutoTime,
  usePeriodClosingAutoTime,
} from '@/hooks/use-period-closing-auto-time'
import { sendPeriodClosingAlertTest } from '@/services/period-closing-test'
import { getServerValidationMessage } from '@/lib/pocketbase/errors'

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
  const { time, setTime, dayStart, setDayStart, dayEnd, setDayEnd, loading } =
    usePeriodClosingAutoTime()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [dayError, setDayError] = useState<string | null>(null)
  const [testing, setTesting] = useState(false)

  const handleSendTest = async () => {
    if (!canEdit || testing) return
    setTesting(true)
    try {
      const r = await sendPeriodClosingAlertTest()
      const noPhone =
        r.whatsapp_queued === 0 && !r.whatsapp_channel_enabled
          ? ' Canal WhatsApp global está desabilitado — mensagem não sai (veja Conectores).'
          : r.whatsapp_queued === 0 && r.whatsapp_channel_enabled && !r.whatsapp_event_enabled
            ? ' Evento WhatsApp do alerta está desabilitado — mensagem não sai.'
            : r.whatsapp_queued === 0 && r.whatsapp_channel_enabled && r.whatsapp_event_enabled
              ? ' Nenhum destinatário com telefone cadastrado.'
              : ''
      toast({
        title: `Teste enviado: ${r.email_sent} e-mail(s), ${r.whatsapp_queued} WhatsApp(s) em fila`,
        description: `Destinatários reais (admin/gestor + perfis Qualidade, Gestor, Administrador, Supervisão Técnica), com marcação [TESTE].${noPhone}`,
      })
    } catch (e: unknown) {
      const msg =
        getServerValidationMessage(e) ??
        (e instanceof Error ? e.message : 'Falha ao disparar o teste do alerta.')
      toast({ title: 'Erro no teste do alerta', description: msg, variant: 'destructive' })
    } finally {
      setTesting(false)
    }
  }

  const isValid = isValidTime(time)
  const isValidDays =
    parsePeriodClosingAutoDay(dayStart) !== null &&
    parsePeriodClosingAutoDay(dayEnd) !== null &&
    dayStart <= dayEnd
  const dirty =
    time !== PERIOD_CLOSING_DEFAULT_TIME ||
    dayStart !== PERIOD_CLOSING_DEFAULT_DAY_START ||
    dayEnd !== PERIOD_CLOSING_DEFAULT_DAY_END

  const handleSave = async () => {
    if (!canEdit) return
    if (!isValidTime(time)) {
      setError('Informe um horário válido (0–23h, 0–59min).')
      return
    }
    if (
      parsePeriodClosingAutoDay(dayStart) === null ||
      parsePeriodClosingAutoDay(dayEnd) === null
    ) {
      setDayError('Informe dias válidos (1–28).')
      return
    }
    if (dayStart > dayEnd) {
      setDayError('O dia inicial da janela não pode ser maior que o dia final.')
      return
    }
    setSaving(true)
    setError(null)
    setDayError(null)
    try {
      const saved = await savePeriodClosingAutoTime(time, dayStart, dayEnd)
      setTime(saved.time)
      setDayStart(saved.dayStart)
      setDayEnd(saved.dayEnd)
      toast({
        title: 'Disparo automático do Fechamento de Período salvo',
        description: `O disparo passará a respeitar ${saved.time} (UTC), na janela de dias ${saved.dayStart === saved.dayEnd ? saved.dayStart : `${saved.dayStart} a ${saved.dayEnd}`}.`,
      })
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Falha ao salvar a configuração.'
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
            Disparo automático do Fechamento de Período
          </CardTitle>
        </div>
        <CardDescription>
          Define quando o sistema inicia automaticamente o fechamento do mês anterior: a hora (em
          UTC) e os dias do mês em que o disparo pode acontecer.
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

        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor="period-closing-auto-day-start" className="text-sm font-medium">
              Janela de dias do mês
            </Label>
            {!canEdit && <span className="text-xs text-muted-foreground">Somente leitura</span>}
          </div>
          <div className="flex items-center gap-2">
            <Input
              id="period-closing-auto-day-start"
              value={String(dayStart)}
              onChange={(e) => {
                const digits = e.target.value.replace(/\D/g, '').slice(0, 2)
                setDayStart(digits === '' ? 0 : parseInt(digits, 10))
                setDayError(null)
              }}
              onBlur={() => {
                const parsed = parsePeriodClosingAutoDay(dayStart)
                if (parsed !== null) setDayStart(parsed)
                if (parsed === null || dayStart > dayEnd) {
                  setDayError('Informe dias válidos (1–28), com início até o dia final.')
                }
              }}
              placeholder="1"
              inputMode="numeric"
              maxLength={2}
              autoComplete="off"
              disabled={!canEdit || saving}
              aria-invalid={!!dayError}
              aria-describedby="period-closing-auto-day-error period-closing-auto-time-help"
              className={cn('w-20 text-center font-mono', dayError && 'border-red-500')}
            />
            <span className="text-sm text-muted-foreground">até o dia</span>
            <Input
              id="period-closing-auto-day-end"
              value={String(dayEnd)}
              onChange={(e) => {
                const digits = e.target.value.replace(/\D/g, '').slice(0, 2)
                setDayEnd(digits === '' ? 0 : parseInt(digits, 10))
                setDayError(null)
              }}
              onBlur={() => {
                const parsed = parsePeriodClosingAutoDay(dayEnd)
                if (parsed !== null) setDayEnd(parsed)
                if (parsed === null || dayStart > dayEnd) {
                  setDayError('Informe dias válidos (1–28), com início até o dia final.')
                }
              }}
              placeholder="3"
              inputMode="numeric"
              maxLength={2}
              autoComplete="off"
              disabled={!canEdit || saving}
              aria-invalid={!!dayError}
              aria-describedby="period-closing-auto-day-error period-closing-auto-time-help"
              className={cn('w-20 text-center font-mono', dayError && 'border-red-500')}
            />
            <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <CalendarDays className="h-3.5 w-3.5" />
              do mês (1–28)
            </span>
          </div>
          {dayError && (
            <p id="period-closing-auto-day-error" className="text-xs text-red-500">
              {dayError}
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
              O disparo acontece automaticamente dentro da janela de dias configurada (padrão: dias
              1 a 3 do mês), sempre na hora configurada ou logo na primeira checagem de 5 minutos
              depois dela. Se o horário ou a janela forem alterados depois de já disparado no dia,
              nenhuma segunda execução ocorre.
            </p>
          </div>
        </div>
      </CardContent>

      <CardFooter className="border-t border-border/80 p-6">
        <Button
          type="button"
          onClick={handleSave}
          disabled={!canEdit || saving || !isValid || !isValidDays || loading}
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
              Salvar configuração
            </>
          )}
        </Button>
        {dirty && isValid && isValidDays && canEdit && (
          <span className="ml-3 text-xs text-muted-foreground">
            Diferente do padrão ({PERIOD_CLOSING_DEFAULT_TIME}, dias{' '}
            {PERIOD_CLOSING_DEFAULT_DAY_START}–{PERIOD_CLOSING_DEFAULT_DAY_END})
          </span>
        )}
        <TooltipProvider delayDuration={300}>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="outline"
                onClick={handleSendTest}
                disabled={!canEdit || testing}
                className="ml-auto"
              >
                {testing ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Enviando teste...
                  </>
                ) : (
                  <>
                    <Send className="mr-2 h-4 w-4" />
                    Enviar teste do alerta
                  </>
                )}
              </Button>
            </TooltipTrigger>
            <TooltipContent className="max-w-xs">
              Envia a versão de TESTE do alerta “Fechamento de Período NÃO executado” aos
              destinatários reais (e-mail + WhatsApp), para validar ponta a ponta. Não cria
              fechamento e não interfere no alerta real do mês.
            </TooltipContent>
          </Tooltip>
        </TooltipProvider>
      </CardFooter>
    </Card>
  )
}

export default PeriodClosingAutoTimeTab
