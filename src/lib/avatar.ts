/**
 * URL da foto de perfil (campo `avatar`, file, da coleção users) no padrão de
 * arquivos do PocketBase, já usado em NewTicketToast e OperatorChatPage:
 * `${VITE_POCKETBASE_URL}/api/files/users/<id>/<avatar>`
 */
export function getUserAvatarUrl(user: { id: string; avatar?: string }): string {
  if (!user?.avatar) return ''
  const base = (import.meta.env.VITE_POCKETBASE_URL || '').replace(/\/$/, '')
  return `${base}/api/files/users/${user.id}/${user.avatar}`
}
