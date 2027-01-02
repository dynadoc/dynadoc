import type { Editor } from '@tiptap/core'
import { writable } from 'svelte/store'

/** The shapes of the text that are selected. The last one is that of the selection of the editor. */
export const _$_shapeSelection = writable<{ editor: Editor; ids: string[] } | null>(null)

/** The shape one is writing in. */
export const _$_shapeWriting = writable<string | null>(null)

/** The kind of shape the next drag draws, or the next click puts in the page. */
export const _$_shapeTool = writable<string | null>(null)

/** The shapes used last, the newest first. */
const RECENT = 'ui:recentShapes'
const MOST = 12
function readRecent(): string[] {
  try {
    const list = JSON.parse(localStorage.getItem(RECENT) ?? '[]')
    return Array.isArray(list) ? list.filter((id) => typeof id === 'string').slice(0, MOST) : []
  } catch {
    return []
  }
}
export const _$_recentShapes = writable<string[]>(readRecent())
export function rememberShape(id: string): void {
  _$_recentShapes.update((list) => {
    const next = [id, ...list.filter((other) => other !== id)].slice(0, MOST)
    try {
      localStorage.setItem(RECENT, JSON.stringify(next))
    } catch {
      // A private window: the list lasts as long as the page.
    }
    return next
  })
}

/** The "Shape Options" dialog is open. */
export const _$_shapeDialog = writable(false)
