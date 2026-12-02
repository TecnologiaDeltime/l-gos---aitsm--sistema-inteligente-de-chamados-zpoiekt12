import { useEffect, useRef, useState } from 'react'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Label } from '@/components/ui/label'
import { useToast } from '@/hooks/use-toast'
import { useTheme } from '@/hooks/use-theme'
import {
  uploadContextLogo,
  removeContextLogo,
  getDisplayLogoUrl,
  validateLogoFile,
  type LogoContext,
} from '@/services/design-settings'
import {
  Loader2,
  Upload,
  Trash2,
  PanelLeft,
  PanelTop,
  LogIn,
  Moon,
  Sun,
  Users,
  Building2,
} from 'lucide-react'

const CONTEXTS: Array<{
  id: LogoContext
  label: string
  description: string
  Icon: typeof PanelLeft
}> = [
  {
    id: 'menu',
    label: 'Menu principal',
    description: 'Logo exibido no topo da barra lateral (menu de navegação).',
    Icon: PanelLeft,
  },
  {
    id: 'topbar',
    label: 'Barra superior',
    description: 'Logo exibido no cabeçalho superior do sistema.',
    Icon: PanelTop,
  },
  {
    id: 'login',
    label: 'Login do sistema',
    description: 'Logo exibido na tela de entrada de operadores.',
    Icon: LogIn,
  },
  {
    id: 'portal_colab',
    label: 'Portal do Colaborador',
    description: 'Logo exibido na tela de login do Portal do Colaborador (/portal/colaborador).',
    Icon: Users,
  },
  {
    id: 'portal_focal',
    label: 'Portal do Ponto Focal',
    description: 'Logo exibido na tela de login do Portal do Ponto Focal (/cliente).',
    Icon: Building2,
  },
]

const THEMES: Array<{ id: 'light' | 'dark'; label: string; Icon: typeof Sun }> = [
  { id: 'light', label: 'Modo Claro', Icon: Sun },
  { id: 'dark', label: 'Modo Escuro', Icon: Moon },
]

function ContextThemeLogoSlot({
  context,
  theme,
}: {
  context: LogoContext
  theme: 'light' | 'dark'
}) {
  const { toast } = useToast()
  const { designSettings, refreshDesignSettings } = useTheme()
  const [uploading, setUploading] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const themeLabel = theme === 'light' ? 'Modo Claro' : 'Modo Escuro'
  const inputId = `${context}-logo-${theme}`

  const currentUrl =
    theme === 'light'
      ? designSettings[`${context}_logo_light_url`]
      : designSettings[`${context}_logo_dark_url`]
  const otherUrl =
    theme === 'light'
      ? designSettings[`${context}_logo_dark_url`]
      : designSettings[`${context}_logo_light_url`]
  const displayUrl = getDisplayLogoUrl(designSettings, context, theme)

  useEffect(() => {
    return () => {
      if (currentUrl?.startsWith('blob:')) URL.revokeObjectURL(currentUrl)
    }
  }, [currentUrl])

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return

    const validation = validateLogoFile(file)
    if (!validation.valid) {
      toast({
        title: 'Arquivo não aceito',
        description: validation.error,
        variant: 'destructive',
      })
      if (inputRef.current) inputRef.current.value = ''
      return
    }

    setUploading(true)
    try {
      await uploadContextLogo(file, context, theme)
      await refreshDesignSettings()
      toast({
        title: 'Logotipo atualizado!',
        description: `Logo ${themeLabel} do contexto salvo com sucesso.`,
      })
    } catch (err: any) {
      toast({
        title: 'Erro ao enviar logotipo',
        description: err?.message || 'Falha na comunicação com o servidor.',
        variant: 'destructive',
      })
    } finally {
      setUploading(false)
      if (inputRef.current) inputRef.current.value = ''
    }
  }

  const handleRemove = async () => {
    if (
      !confirm(
        `Deseja remover o logotipo ${themeLabel} deste contexto? O sistema volta ao fallback (logo do outro tema, logo principal ou marca textual).`,
      )
    ) {
      return
    }
    setUploading(true)
    try {
      await removeContextLogo(context, theme)
      await refreshDesignSettings()
      toast({
        title: 'Logotipo removido',
        description: 'O contexto voltou a usar o logo do fallback configurado.',
      })
    } catch (err: any) {
      toast({
        title: 'Erro ao remover logotipo',
        description: err?.message || 'Falha ao processar solicitação.',
        variant: 'destructive',
      })
    } finally {
      setUploading(false)
    }
  }

  return (
    <div className="space-y-2">
      <Label htmlFor={inputId} className="text-xs font-medium text-foreground">
        Logotipo — {themeLabel}
      </Label>

      <div
        className={`h-20 rounded-lg border border-dashed flex items-center justify-center p-2 overflow-hidden ${
          theme === 'light' ? 'bg-white border-slate-300' : 'bg-[#17181C] border-white/25'
        }`}
      >
        {currentUrl ? (
          <img
            src={currentUrl}
            alt={`Logotipo — ${themeLabel}`}
            className="max-h-full max-w-full object-contain"
          />
        ) : displayUrl ? (
          <div className="text-center space-y-0.5">
            <img
              src={displayUrl}
              alt={`Logo de fallback (${otherUrl ? 'outro tema' : 'logo principal'})`}
              className="max-h-10 max-w-full object-contain mx-auto opacity-60"
            />
            <p className="text-[9px] text-muted-foreground">
              (Fallback: {otherUrl ? 'logo do outro tema' : 'logo principal'})
            </p>
          </div>
        ) : (
          <p className="text-[10px] text-muted-foreground">(Marca textual padrão)</p>
        )}
      </div>

      <input
        ref={inputRef}
        id={inputId}
        type="file"
        accept="image/png,image/jpeg,image/svg+xml,image/webp"
        className="hidden"
        onChange={handleUpload}
        disabled={uploading}
      />
      <div className="flex gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="flex-1 text-xs h-8 border-primary/30 text-primary hover:bg-primary/10"
          onClick={() => inputRef.current?.click()}
          disabled={uploading}
        >
          {uploading ? (
            <>
              <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
              Enviando...
            </>
          ) : (
            <>
              <Upload className="h-3.5 w-3.5 mr-1.5" />
              {currentUrl ? 'Modificar' : 'Inserir'}
            </>
          )}
        </Button>
        {currentUrl && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="text-xs h-8 text-rose-400 hover:text-rose-300 hover:bg-rose-500/10 border-rose-500/30"
            onClick={handleRemove}
            disabled={uploading}
            aria-label={`Remover logotipo ${themeLabel}`}
            title="Remover e voltar ao fallback"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        )}
      </div>
    </div>
  )
}

export function ContextLogosSection() {
  return (
    <Card className="itsm-card">
      <CardHeader className="border-b border-border/80 pb-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <CardTitle className="text-base font-semibold text-foreground flex items-center gap-2">
              <PanelLeft className="h-5 w-5 text-primary" />
              Logotipos por Contexto e Modo
            </CardTitle>
            <CardDescription className="text-xs text-muted-foreground mt-1">
              Diferencie o logotipo para o Modo Claro e o Modo Escuro em cada contexto. Sem logo do
              tema, o sistema usa o do outro tema e, por fim, o logotipo principal do sistema.
            </CardDescription>
          </div>
          <Badge
            variant="outline"
            className="text-[10px] font-mono border-primary/30 text-primary self-start sm:self-auto"
          >
            Formatos: PNG, JPG, SVG, WEBP (Máx 2MB)
          </Badge>
        </div>
      </CardHeader>

      <CardContent className="p-6">
        <div className="grid grid-cols-1 lg:grid-cols-3 xl:grid-cols-5 gap-6">
          {CONTEXTS.map(({ id, label, description, Icon }) => (
            <div
              key={id}
              className="p-4 rounded-xl border border-border/80 bg-secondary/20 space-y-4"
            >
              <div className="flex items-center gap-2">
                <Icon className="h-4 w-4 text-primary" />
                <Label className="text-sm font-semibold text-foreground">{label}</Label>
              </div>
              <p className="text-[11px] text-muted-foreground leading-relaxed">{description}</p>
              <div className="space-y-4">
                {THEMES.map(({ id: themeId, label: themeLabel, Icon: ThemeIcon }) => (
                  <div key={themeId} className="space-y-2">
                    <span className="text-[10px] font-mono text-muted-foreground uppercase tracking-wider flex items-center gap-1.5">
                      <ThemeIcon className="h-3 w-3" />
                      {themeLabel}
                    </span>
                    <ContextThemeLogoSlot context={id} theme={themeId} />
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  )
}
