/** What the status bar and the View tab do with the document in front. */
import { get, type Writable } from 'svelte/store'
import type { Editor } from '@tiptap/core'
import {
  _$_activePrimarySidebarItem,
  _$_activeSecondarySidebarItem,
  _$_currentView,
  _$_leftSidebarVisible,
  _$_primarySidebarVisible,
  _$_rightSidebarVisible,
  _$_secondarySidebarVisible,
  type PrimarySidebarItemId,
  type SecondarySidebarItemId
} from '../../stores/common.store'
import {
  _$_isDarkPage,
  _$_isEyeProtection,
  _$_isFocusMode,
  _$_isReaderPreview,
  _$_isSlideSorter,
  _$_readingView,
  _$_reviewTab,
  _$_slideNotes
} from '../../stores/documentView.store'
import { _$_activeDocKind } from '../../stores/docKind.store'
import { _$_documentEditorsList, _$_wysiwygEditorsList } from '../../stores/editor.store'
import { activeZoom } from '../../components/app/editor/components/display/zoomControlsRegistry'

/** The editor of the whole document: a text box of a slide may be the active one. */
const documentEditor = (): Editor | null =>
  (_$_wysiwygEditorsList.getActiveEntry()?.editor as Editor) ?? null

/** Shows the text on pages, or as one text as wide as the window. */
export function setPaginated(enabled: boolean): void {
  const entry = _$_wysiwygEditorsList.getActiveEntry()
  const options = entry?.paginationOptions
  if (!entry?.editor || !options || options.enabled === enabled) return
  // The editor follows its entry in the list (WysiwygEditor.svelte).
  _$_wysiwygEditorsList.setPaginationOptions(entry.id, { ...options, enabled })
  _$_documentEditorsList.updateDocumentConfig(entry.id, (doc) => {
    doc.config.pagination = { ...doc.config.pagination, ...options, enabled }
  })
}

const isPaneOpen = (item: PrimarySidebarItemId): boolean =>
  get(_$_primarySidebarVisible) && get(_$_activePrimarySidebarItem) === item

export function togglePane(item: PrimarySidebarItemId): void {
  const isOpen = isPaneOpen(item)
  if (!isOpen) _$_activePrimarySidebarItem.set(item)
  _$_primarySidebarVisible.set(!isOpen)
}

/** A panel on the right: shown, whatever was there. */
export function openPane(item: SecondarySidebarItemId): void {
  _$_activeSecondarySidebarItem.set(item)
  _$_rightSidebarVisible.set(true)
  _$_secondarySidebarVisible.set(true)
}

/** The comments: of the slide under it, and those of a text in the review pane. */
export function toggleComments(): void {
  if (get(_$_activeDocKind) === 'slides') {
    _$_slideNotes.update((shown) => (shown === 'comments' ? null : 'comments'))
    return
  }
  const isOpen =
    get(_$_secondarySidebarVisible) &&
    get(_$_activeSecondarySidebarItem) === 'review' &&
    get(_$_reviewTab) === 'comments'
  _$_reviewTab.set('comments')
  _$_activeSecondarySidebarItem.set('review')
  _$_secondarySidebarVisible.set(!isOpen)
}

export function toggleNotes(): void {
  _$_slideNotes.update((shown) => (shown === 'notes' ? null : 'notes'))
}

export function setSlideView(view: 'normal' | 'sorter'): void {
  _$_isSlideSorter.set(view === 'sorter')
}

export function openReading(pages: 1 | 2): void {
  _$_readingView.update((view) => (view?.pages === pages ? null : { pages }))
}

/** A class of the page for each of the looks that are only for the screen. */
const LOOKS: [Writable<boolean>, string][] = [
  [_$_isEyeProtection, 'eye-protection-mode'],
  [_$_isDarkPage, 'dark-page-mode'],
  [_$_isFocusMode, 'focus-mode'],
  [_$_isReaderPreview, 'reader-preview']
]

/** One paper at a time: a dark one has no soft green. */
export function togglePaper(paper: 'green' | 'dark'): void {
  const [store, other] =
    paper === 'green' ? [_$_isEyeProtection, _$_isDarkPage] : [_$_isDarkPage, _$_isEyeProtection]
  store.update((on) => !on)
  other.set(false)
}

const FRAME = [
  _$_leftSidebarVisible,
  _$_rightSidebarVisible,
  _$_primarySidebarVisible,
  _$_secondarySidebarVisible
]
let frameBefore: boolean[] | null = null

/** The document alone on the whole screen, with the status bar to come back. */
export async function setFocusMode(on: boolean): Promise<void> {
  if (on === get(_$_isFocusMode)) return
  _$_isFocusMode.set(on)
  if (on) {
    frameBefore = FRAME.map((store) => get(store))
    FRAME.forEach((store) => store.set(false))
  } else {
    FRAME.forEach((store, index) => store.set(frameBefore?.[index] ?? get(store)))
    frameBefore = null
  }
  try {
    if (on) await document.documentElement.requestFullscreen()
    else if (document.fullscreenElement) await document.exitFullscreen()
  } catch {
    // The window stays as it is; the document still has all of it.
  }
}

export function zoomTo(zoom: number | 'width' | 'page'): boolean {
  const active = activeZoom()
  if (!active) return false
  if (typeof zoom === 'number') active.set(zoom)
  else active.fit(zoom)
  return true
}

/** Keeps the page in step with the stores. Returns the way to stop. */
export function followView(): () => void {
  const stops = LOOKS.map(([store, name]) =>
    store.subscribe((on) => document.body.classList.toggle(name, on))
  )
  // Another document, or the home screen, is shown as usual.
  let shown: unknown
  const reset = (next: unknown): void => {
    if (next === shown) return
    shown = next
    _$_readingView.set(null)
    _$_isSlideSorter.set(false)
  }
  stops.push(
    _$_documentEditorsList.getActive().subscribe((active) => reset(active?.id)),
    _$_currentView.subscribe((view) => {
      if (view === 'editor') return
      _$_readingView.set(null)
      void setFocusMode(false)
    })
  )
  // Escape leaves the full screen without telling anything else.
  const onFullscreen = (): void => {
    if (!document.fullscreenElement) void setFocusMode(false)
  }
  const onKeydown = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape' || event.defaultPrevented || !get(_$_isFocusMode)) return
    // A dialog or a menu closes first.
    if (!document.querySelector('[role="dialog"], [role="menu"]')) void setFocusMode(false)
  }
  document.addEventListener('fullscreenchange', onFullscreen)
  window.addEventListener('keydown', onKeydown)
  return () => {
    stops.forEach((stop) => stop())
    document.removeEventListener('fullscreenchange', onFullscreen)
    window.removeEventListener('keydown', onKeydown)
  }
}
