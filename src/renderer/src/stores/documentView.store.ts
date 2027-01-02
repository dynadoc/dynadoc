/** How the document in front is shown: what the status bar and the View tab switch. */
import { writable } from 'svelte/store'

/** Pages to read, without the cursor: one, or two side by side. */
export type ReadingView = { pages: 1 | 2 }

export const _$_readingView = writable<ReadingView | null>(null)
export const _$_isSlideSorter = writable(false)
/** The notes or the comments of the slide, under it. */
export const _$_slideNotes = writable<'notes' | 'comments' | null>(null)
export const _$_isEyeProtection = writable(false)
export const _$_isDarkPage = writable(false)
/** Without the notes and the texts that readers do not get. */
export const _$_isReaderPreview = writable(false)
export const _$_isFocusMode = writable(false)
export const _$_isWordCount = writable(false)
export const _$_isZoomDialog = writable(false)
/** What the review pane opens with. */
export const _$_reviewTab = writable<'changes' | 'comments'>('changes')
/** What the protection pane opens with. */
export const _$_protectionTab = writable<'text' | 'document'>('text')
