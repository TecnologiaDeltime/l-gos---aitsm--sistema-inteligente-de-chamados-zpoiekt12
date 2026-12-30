/**
 * URL da integração "Gestão Visitas Técnicas N2".
 *
 * Fonte única: registro key="global" de system_settings, campo
 * integrations_visitas_url. Lida pelo menu (Layout, item abaixo do Nexus) e
 * pela tela de configuração (/integracoes). Fallback fixo para o endereço
 * padrão informado pelo usuário.
 */
import pb from '@/lib/pocketbase/client'

export const VISITAS_URL_FALLBACK = 'https://gestao-visitas-tecnicas-n2-f9660.goskip.app'

/**
 * Lê a URL da integração de system_settings (registro key="global",
 * campo integrations_visitas_url). Fallback fixo para o endereço padrão.
 */
export async function fetchVisitasUrl(): Promise<{ url: string; recordId: string | null }> {
  try {
    const records = await pb.collection('system_settings').getList<any>(1, 1, {
      filter: 'key = "global"',
      requestKey: null,
    })
    const item = records.items[0]
    const raw = (item?.integrations_visitas_url || '').trim()
    if (raw) return { url: raw, recordId: item?.id ?? null }
    return { url: VISITAS_URL_FALLBACK, recordId: item?.id ?? null }
  } catch (e) {
    console.warn('Erro ao ler integrations_visitas_url de system_settings:', e)
    return { url: VISITAS_URL_FALLBACK, recordId: null }
  }
}

/** Normaliza a URL para uso em iframe/âncora (acrescenta https:// se faltar). */
export function normalizeVisitasUrl(raw: string): string {
  const trimmed = (raw || '').trim()
  if (!trimmed) return VISITAS_URL_FALLBACK
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`
}
