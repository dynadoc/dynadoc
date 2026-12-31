import { writable } from 'svelte/store'
import type { PageEdge } from '../extensions/tiptap/CustomPaginationExtension/pageNumbers'

/** The page number that is being changed on its page. */
export const _$_pageNumberEdit = writable<{
  editorId: string
  page: number
  edge: PageEdge
} | null>(null)

/** The "Page Number" dialog is open, for this page. */
export const _$_pageNumberDialog = writable<{ page: number; edge: PageEdge | null } | null>(null)
