/** The name put on a comment, a change or a protected text. */
import { get, writable } from 'svelte/store'
import { authStore } from '../stores/auth.store'

const KEY = 'ui:authorName'

const stored = (): string => {
  try {
    return localStorage.getItem(KEY)?.trim() ?? ''
  } catch {
    return ''
  }
}

/** The name chosen on this computer. It is not in the document, which others open too. */
export const _$_authorName = writable(stored())

export function setAuthorName(name: string): void {
  const next = name.trim()
  try {
    if (next) localStorage.setItem(KEY, next)
    else localStorage.removeItem(KEY)
  } catch {
    // Without storage, it holds until the window is closed.
  }
  _$_authorName.set(next)
}

export function currentAuthor(fallback = 'Editor'): string {
  const chosen = get(_$_authorName)
  if (chosen) return chosen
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
