/** The name put on a comment, a change or a protected text. */
import { get } from 'svelte/store'
import { authStore } from '../stores/auth.store'

export function currentAuthor(fallback = 'Editor'): string {
  const user = get(authStore)?.user as Record<string, string | undefined> | null | undefined
  if (!user) return fallback
  return (
    user.displayName ||
    user.name ||
    [user.firstName, user.lastName].filter(Boolean).join(' ') ||
    user.username ||
    fallback
  )
}
