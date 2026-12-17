import { useEffect, useState } from 'react'
import { Maximize2, X } from 'lucide-react'
import { pb } from '@/lib/pocketbase/client'
import { cn } from '@/lib/utils'

/**
 * Galeria de imagens de uma log (interação) e visualização ampliada (lightbox).
 * As imagens são os anexos da interação em ticket_attachments (campo `file`,
 * ligados por `interaction`). Renderiza miniaturas em grade e abre a imagem
 * ampliada ao clicar, com navegação por teclado (Esc fecha, setas navegam).
 */

export interface InteractionImage {
  id: string
  file: string
  file_name?: string
}

/** URL de download da imagem do anexo (autenticado via token do usuário). */
export function interactionImageUrl(rec: InteractionImage, thumb = false) {
  return pb.files.getURL(
    { collectionIdOrId: 'ticket_attachments', id: rec.id } as any,
    rec.file,
    thumb ? { thumb: '300x300' } : {},
  )
}

interface InteractionImagesProps {
  images: InteractionImage[]
  /** Grade de miniaturas (padrão da timeline) ou linha única compacta. */
  layout?: 'grid' | 'row'
}

export function InteractionImages({ images, layout = 'grid' }: InteractionImagesProps) {
  const [openIdx, setOpenIdx] = useState<number | null>(null)

  useEffect(() => {
    if (openIdx === null) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenIdx(null)
      if (e.key === 'ArrowRight') setOpenIdx((i) => ((i ?? 0) + 1) % images.length)
      if (e.key === 'ArrowLeft') setOpenIdx((i) => ((i ?? 0) - 1 + images.length) % images.length)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [openIdx, images.length])

  if (!images.length) return null

  return (
    <>
      <div
        className={cn(
          'mt-2',
          layout === 'grid' ? 'flex flex-wrap gap-2' : 'flex gap-2 overflow-x-auto pb-1',
        )}
      >
        {images.map((img, i) => (
          <button
            key={img.id}
            type="button"
            className="group relative overflow-hidden rounded-md border border-border/70 bg-muted/40 transition-transform hover:scale-[1.03] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onClick={() => setOpenIdx(i)}
            aria-label={`Ampliar imagem ${img.file_name || i + 1}`}
            title={img.file_name || 'Ampliar imagem'}
          >
            <img
              src={interactionImageUrl(img, true)}
              alt={img.file_name || 'Imagem da log'}
              width={96}
              height={96}
              loading="lazy"
              className="h-24 w-24 object-cover"
            />
            <span className="absolute right-1 top-1 rounded bg-black/45 p-0.5 opacity-0 transition-opacity group-hover:opacity-100">
              <Maximize2 className="h-3 w-3 text-white" aria-hidden="true" />
            </span>
          </button>
        ))}
      </div>

      {/* Lightbox */}
      {openIdx !== null && images[openIdx] && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/85 p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`Visualização ampliada de ${images[openIdx].file_name || 'imagem'}`}
          onClick={() => setOpenIdx(null)}
          onKeyDown={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            aria-label="Fechar visualização"
            onClick={() => setOpenIdx(null)}
            className="absolute right-4 top-4 rounded-full bg-white/10 p-2 text-white transition-colors hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
          {images.length > 1 && (
            <>
              <button
                type="button"
                aria-label="Imagem anterior"
                onClick={(e) => {
                  e.stopPropagation()
                  setOpenIdx((i) => ((i ?? 0) - 1 + images.length) % images.length)
                }}
                className="absolute left-4 top-1/2 -translate-y-1/2 rounded-full bg-white/10 p-2 text-white hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
              >
                <ChevronLeft />
              </button>
              <button
                type="button"
                aria-label="Próxima imagem"
                onClick={(e) => {
                  e.stopPropagation()
                  setOpenIdx((i) => ((i ?? 0) + 1) % images.length)
                }}
                className="absolute right-4 top-1/2 -translate-y-1/2 rounded-full bg-white/10 p-2 text-white hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
              >
                <ChevronRight />
              </button>
              <span className="absolute bottom-4 left-1/2 -translate-x-1/2 rounded-full bg-black/60 px-3 py-1 text-xs text-white tabular-nums">
                {openIdx + 1} / {images.length}
              </span>
            </>
          )}
          <img
            src={interactionImageUrl(images[openIdx])}
            alt={images[openIdx].file_name || 'Imagem da log ampliada'}
            className="max-h-[85dvh] max-w-full rounded-lg object-contain shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </>
  )
}

function ChevronLeft() {
  return (
    <span className="text-2xl leading-none" aria-hidden="true">
      ‹
    </span>
  )
}
function ChevronRight() {
  return (
    <span className="text-2xl leading-none" aria-hidden="true">
      ›
    </span>
  )
}
