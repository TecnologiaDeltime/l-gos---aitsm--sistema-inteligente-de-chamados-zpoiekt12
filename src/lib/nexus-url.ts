/**
 * URL do Sistema Nexus (Integração Nexus).
 *
 * Fonte única: registro key="global" de system_settings, campo
 * integrations_nexus_url. Lida pelo menu (Layout, item Nexus) e pela tela de
 * configuração (/integracoes). Fallback fixo para o endereço padrão.
 */
import pb from '@/lib/pocketbase/client'

export const NEXUS_URL_FALLBACK = 'https://nexus.deltime.com.br'

/**
 * Lê a URL do Sistema Nexus de system_settings (registro key="global",
 * campo integrations_nexus_url). Fallback fixo para o endereço padrão.
 */
export async function fetchNexusUrl(): Promise<{ url: string; recordId: string | null }> {
  try {
    const records = await pb.collection('system_settings').getList<any>(1, 1, {
      filter: 'key = "global"',
      requestKey: null,
    })
    const item = records.items[0]
    const raw = (item?.integrations_nexus_url || '').trim()
    if (raw) return { url: raw, recordId: item?.id ?? null }
    return { url: NEXUS_URL_FALLBACK, recordId: item?.id ?? null }
  } catch (e) {
    console.warn('Erro ao ler integrations_nexus_url de system_settings:', e)
    return { url: NEXUS_URL_FALLBACK, recordId: null }
  }
}

/** Normaliza a URL do Nexus para uso em iframe/âncora (acrescenta https:// se faltar). */
export function normalizeNexusUrl(raw: string): string {
  const trimmed = (raw || '').trim()
  if (!trimmed) return NEXUS_URL_FALLBACK
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`
}
