import { writable } from 'svelte/store'

export type FilePage =
  'recent' | 'new' | 'folder' | 'info' | 'save-as' | 'export' | 'versions' | 'help'

// Controls the WPS-style "File" backstage overlay.
export const _$_fileBackstageOpen = writable(false)
/** The page to show first; null for the one that suits the moment. */
export const _$_fileBackstagePage = writable<FilePage | null>(null)

export function openFileBackstage(page?: unknown): void {
  // Also used as a click handler: an event is not a page.
  _$_fileBackstagePage.set(typeof page === 'string' ? (page as FilePage) : null)
  _$_fileBackstageOpen.set(true)
}

export function closeFileBackstage(): void {
  _$_fileBackstageOpen.set(false)
}

export function toggleFileBackstage(): void {
  _$_fileBackstageOpen.update((v) => !v)
}
