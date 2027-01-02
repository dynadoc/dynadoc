/** The messages that were shown in a corner for a moment, to read them again. */
import { writable } from 'svelte/store'

export interface Notice {
  id: string
  text: string
  kind: 'success' | 'error' | 'info'
  at: number
}

const KEPT = 30

export const _$_notices = writable<Notice[]>([])
export const _$_unreadNotices = writable(0)

export function addNotice(notice: Notice): void {
  let isNew = true
  _$_notices.update((notices) => {
    isNew = !notices.some(({ id }) => id === notice.id)
    // A message that waits becomes the one that says how it ended.
    const others = notices.filter(({ id }) => id !== notice.id)
    return [notice, ...others].slice(0, KEPT)
  })
  if (isNew) _$_unreadNotices.update((count) => count + 1)
}

export function clearNotices(): void {
  _$_notices.set([])
  _$_unreadNotices.set(0)
}
