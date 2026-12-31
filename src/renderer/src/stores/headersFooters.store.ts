import type { Editor } from '@tiptap/core'
import { writable } from 'svelte/store'
import type { PageEdge } from '../extensions/tiptap/CustomPaginationExtension/pageNumbers'

/** The header or footer that is being changed, on its page. */
export const _$_edgeEdit = writable<{ editorId: string; page: number; edge: PageEdge } | null>(null)

/** The editor of its text, or of the text of a shape: the ribbon formats what is in it. */
export const _$_edgeTextEditor = writable<Editor | null>(null)

/** The shape that is selected in it. */
export const _$_edgeObject = writable<string | null>(null)

/** The "Header and Footer Options" dialog is open. */
export const _$_edgeDialog = writable(false)
