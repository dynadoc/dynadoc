import { _$_documentEditorsList, _$_wysiwygEditorsList } from '../../../../../stores/editor.store'

const ZOOM_CONTAINER_BASE_CLASS = 'zoom-controls-container'
const zoomControlContainers = new Map<string, HTMLElement>()
/** What changes the zoom of an editor, for the View tab and its dialog. */
export interface Zoom {
  get: () => number
  set: (percent: number) => void
  /** The width of the page, or the whole page, fills the window. */
  fit: (what: 'width' | 'page') => void
}
const zooms = new Map<string, Zoom>()

/** The zoom of the editor in front. */
export const activeZoom = (): Zoom | null => zooms.get(resolveActiveZoomKey() ?? '') ?? null
let visibleZoomContainerKey: string | null = null
let zoomObserversReady = false
let stopEditorsObserver: (() => void) | null = null
let stopActiveEditorObserver: (() => void) | null = null
let stopActiveTranslationObserver: (() => void) | null = null

const getZoomKey = (value: unknown): string => String(value ?? '')

function resolveActiveZoomKey(): string | null {
  // An editor is known by its file, or by its id while it has none.
  const displayed = _$_wysiwygEditorsList.getDisplayedEntry()
  const ids = [displayed?.filePath, displayed?.id].map(getZoomKey)
  const known = ids.find((id) => zoomControlContainers.has(id))
  if (known) return known

  const activeTranslation = _$_documentEditorsList.getActiveTranslationSync?.()
  if (activeTranslation?.path) return getZoomKey(activeTranslation.path)

  const activeDoc = _$_documentEditorsList.getActiveSync?.()
  if (!activeDoc) return null

  return getZoomKey(activeDoc.id) || getZoomKey(activeDoc.document?.getMainFilePath?.()) || null
}

function setVisibleZoomContainer(nextKey: string | null) {
  // Editors remain mounted while their tabs are inactive, so do not rely on
  // the previously visible key alone. Reconcile the complete registry on
  // every tab change to guarantee that exactly one control can be visible.
  for (const [key, container] of zoomControlContainers) {
    const isActive = key === nextKey
    container.classList.toggle('hidden', !isActive)
    container.style.display = isActive ? '' : 'none'
  }

  visibleZoomContainerKey = nextKey
}

function syncVisibleZoomContainer() {
  setVisibleZoomContainer(resolveActiveZoomKey())
}

function ensureZoomVisibilityObservers() {
  if (zoomObserversReady) return
  zoomObserversReady = true
  // An editor joins the list after its zoom controls.
  stopEditorsObserver = _$_wysiwygEditorsList.subscribe(() => {
    syncVisibleZoomContainer()
  })
  stopActiveEditorObserver = _$_documentEditorsList.getActive().subscribe(() => {
    syncVisibleZoomContainer()
  })
  stopActiveTranslationObserver = _$_documentEditorsList.getActiveTranslation().subscribe(() => {
    syncVisibleZoomContainer()
  })
}

function cleanupZoomVisibilityObserversIfIdle() {
  if (zoomControlContainers.size > 0) return
  stopEditorsObserver?.()
  stopEditorsObserver = null
  stopActiveEditorObserver?.()
  stopActiveTranslationObserver?.()
  stopActiveEditorObserver = null
  stopActiveTranslationObserver = null
  zoomObserversReady = false
  visibleZoomContainerKey = null
}

export function registerZoomControls(zoomKey: unknown, container: HTMLElement, zoom: Zoom) {
  const key = getZoomKey(zoomKey)
  if (!key) return
  zooms.set(key, zoom)
  container.classList.add(ZOOM_CONTAINER_BASE_CLASS, 'hidden')
  container.style.display = 'none'
  container.dataset.zoomKey = key
  zoomControlContainers.set(key, container)
  ensureZoomVisibilityObservers()
  syncVisibleZoomContainer()
}

export function unregisterZoomControls(zoomKey: unknown, container?: HTMLElement) {
  const key = getZoomKey(zoomKey)
  if (!key) return
  // Do not unregister a newer control that happens to use the same key.
  if (!container || zoomControlContainers.get(key) === container) {
    zoomControlContainers.delete(key)
    zooms.delete(key)
  }
  if (visibleZoomContainerKey === key) {
    visibleZoomContainerKey = null
  }
  if (container) {
    container.classList.remove(ZOOM_CONTAINER_BASE_CLASS, 'hidden')
    container.style.display = ''
  }
  cleanupZoomVisibilityObserversIfIdle()
  syncVisibleZoomContainer()
}

export function forceZoomControlsVisibilitySync() {
  syncVisibleZoomContainer()
}
