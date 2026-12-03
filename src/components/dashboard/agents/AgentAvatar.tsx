import { useMemo } from 'react'
import { cn } from '@/lib/utils'

// ============================================================================
// Avatar determinístico por hash do nome — SVG puro (funciona offline, sem
// imagem externa). Mesmo nome => sempre a mesma combinação de cores/forma.
// ============================================================================

const PALETTES: Array<{ bg: string; fg: string; ring: string }> = [
  { bg: 'bg-amber-500/20', fg: 'text-amber-600 dark:text-amber-400', ring: 'ring-amber-500/40' },
  {
    bg: 'bg-orange-500/20',
    fg: 'text-orange-600 dark:text-orange-400',
    ring: 'ring-orange-500/40',
  },
  {
    bg: 'bg-emerald-500/20',
    fg: 'text-emerald-600 dark:text-emerald-400',
    ring: 'ring-emerald-500/40',
  },
  { bg: 'bg-sky-500/20', fg: 'text-sky-600 dark:text-sky-400', ring: 'ring-sky-500/40' },
  {
    bg: 'bg-violet-500/20',
    fg: 'text-violet-600 dark:text-violet-400',
    ring: 'ring-violet-500/40',
  },
  {
    bg: 'bg-rose-500/20',
    fg: 'text-rose-600 dark:text-rose-400',
    ring: 'ring-rose-500/40',
  },
  { bg: 'bg-teal-500/20', fg: 'text-teal-600 dark:text-teal-400', ring: 'ring-teal-500/40' },
  {
    bg: 'bg-fuchsia-500/20',
    fg: 'text-fuchsia-600 dark:text-fuchsia-400',
    ring: 'ring-fuchsia-500/40',
  },
]

/** Formas simples desenhadas em SVG para diferenciar agentes visualmente. */
type ShapeKind = 'hex' | 'triangle' | 'gear' | 'chip' | 'orb'

const SHAPES: ShapeKind[] = ['hex', 'triangle', 'gear', 'chip', 'orb']

function hashString(name: string): number {
  let h = 5381
  for (let i = 0; i < name.length; i++) {
    h = ((h << 5) + h + name.charCodeAt(i)) >>> 0
  }
  return h
}

function initials(name: string): string {
  const clean = name.replace(/[^\p{L}\p{N}\s]/gu, ' ').trim()
  if (!clean) return '??'
  const parts = clean.split(/\s+/)
  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase()
  }
  return (parts[0][0] + parts[1][0]).toUpperCase()
}

function ShapeGlyph({ kind, className }: { kind: ShapeKind; className?: string }) {
  const common = { className, fill: 'none', stroke: 'currentColor', strokeWidth: 1.6 }
  switch (kind) {
    case 'hex':
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true" {...common}>
          <path d="M12 2.5 20.2 7v10L12 21.5 3.8 17V7L12 2.5Z" strokeLinejoin="round" />
          <circle cx="12" cy="12" r="2.4" fill="currentColor" stroke="none" />
        </svg>
      )
    case 'triangle':
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true" {...common}>
          <path d="M12 3 21 19.5H3L12 3Z" strokeLinejoin="round" />
          <circle cx="12" cy="14" r="2" fill="currentColor" stroke="none" />
        </svg>
      )
    case 'gear':
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true" {...common}>
          <circle cx="12" cy="12" r="3.2" />
          <path d="M12 2.6v3M12 18.4v3M21.4 12h-3M5.6 12h-3M18.6 5.4l-2.1 2.1M7.5 16.5l-2.1 2.1M18.6 18.6l-2.1-2.1M7.5 7.5 5.4 5.4" />
        </svg>
      )
    case 'chip':
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true" {...common}>
          <rect x="6.5" y="6.5" width="11" height="11" rx="2" />
          <path d="M9.5 3.5v3M14.5 3.5v3M9.5 17.5v3M14.5 17.5v3M3.5 9.5h3M3.5 14.5h3M17.5 9.5h3M17.5 14.5h3" />
        </svg>
      )
    case 'orb':
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true" {...common}>
          <circle cx="12" cy="12" r="8.5" />
          <ellipse cx="12" cy="12" rx="8.5" ry="3.4" />
        </svg>
      )
  }
}

export function AgentAvatar({
  name,
  size = 'md',
  online,
  className,
}: {
  name: string
  size?: 'sm' | 'md' | 'lg'
  online?: boolean
  className?: string
}) {
  const { palette, shape } = useMemo(() => {
    const h = hashString(name)
    return {
      palette: PALETTES[h % PALETTES.length],
      shape: SHAPES[Math.floor(h / 7) % SHAPES.length],
    }
  }, [name])

  const box = size === 'lg' ? 'h-14 w-14' : size === 'sm' ? 'h-8 w-8' : 'h-11 w-11'
  const text = size === 'lg' ? 'text-base' : size === 'sm' ? 'text-[10px]' : 'text-xs'
  const glyph = size === 'lg' ? 'h-7 w-7' : size === 'sm' ? 'h-4 w-4' : 'h-5 w-5'

  return (
    <div className={cn('relative shrink-0', box, className)}>
      <div
        className={cn(
          'flex h-full w-full items-center justify-center rounded-full ring-2 font-bold select-none',
          palette.bg,
          palette.fg,
          palette.ring,
          text,
        )}
        aria-hidden="true"
      >
        {initials(name)}
      </div>
      <ShapeGlyph
        kind={shape}
        className={cn('absolute -right-0.5 -top-0.5 rounded-full bg-card p-0.5', palette.fg, glyph)}
      />
      {online !== undefined && (
        <span
          className={cn(
            'absolute -bottom-0.5 -left-0.5 h-3 w-3 rounded-full border-2 border-card',
            online ? 'bg-emerald-500' : 'bg-zinc-400',
          )}
          role="img"
          aria-label={online ? 'Agente ligado' : 'Agente desligado'}
        />
      )}
      <span className="sr-only">{name}</span>
    </div>
  )
}
