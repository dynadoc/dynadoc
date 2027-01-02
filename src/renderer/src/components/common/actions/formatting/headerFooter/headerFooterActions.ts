import { get } from 'svelte/store'
import type { Editor, JSONContent } from '@tiptap/core'
import {
  isEmptyPart,
  NO_HEADERS_FOOTERS,
  partKey,
  partOf,
  sectionsOf,
  withLink,
  withoutEdge,
  withPart,
  type EdgeObject,
  type EdgePart,
  type FoundPart,
  type HeadersFooters
} from '../../../../../extensions/tiptap/CustomPaginationExtension/headersFooters'
import {
  pageFinder,
  readPages
} from '../../../../../extensions/tiptap/CustomPaginationExtension/pageLayout'
import type {
  PageEdge,
  PageInfo
} from '../../../../../extensions/tiptap/CustomPaginationExtension/pageNumbers'
import {
  isOpenPreset,
  type ShapeKind
} from '../../../../../extensions/tiptap/CustomShapeExtension/geometry/catalogue'
import { rememberShape } from '../../../../../stores/shape.store'
import { _$_wysiwygEditorsList } from '../../../../../stores/editor.store'
import {
  _$_edgeEdit,
  _$_edgeObject,
  _$_edgeTextEditor
} from '../../../../../stores/headersFooters.store'
import { _$_pageNumberEdit } from '../../../../../stores/pageNumbers.store'

export interface EdgeContext {
  editor: Editor
  editorId: string
  settings: HeadersFooters
  pages: PageInfo[]
  /** The one that is being changed, else the header of the page of the cursor. */
  page: number
  edge: PageEdge
}

export function edgeContext(): EdgeContext | null {
  const entry = _$_wysiwygEditorsList.getDisplayedEntry()
  const editor = entry?.editor as Editor | undefined
  if (!entry || !editor || editor.isDestroyed) return null
  const pages = readPages(editor.view.dom, new Set())
  const edit = get(_$_edgeEdit)
  const isOpen = edit?.editorId === entry.id
  let page = isOpen ? edit.page : 1
  if (!isOpen) {
    try {
      const { top } = editor.view.coordsAtPos(editor.state.selection.head)
      page = pageFinder(editor.view.dom)(top + 1)
    } catch {
      // No layout yet: the first page.
    }
  }
  return {
    editor,
    editorId: entry.id,
    settings: editor.storage.headersFooters?.settings ?? NO_HEADERS_FOOTERS,
    pages,
    page: Math.min(page, pages.length),
    edge: isOpen ? edit.edge : 'header'
  }
}

export const foundPart = ({ settings, edge, page, pages }: EdgeContext): FoundPart =>
  partOf(settings, edge, page, pages)

/** `group`: see createPageSetting. */
export const setEdges = ({ editor }: EdgeContext, next: HeadersFooters, group?: string): void => {
  editor.commands.setHeadersFooters(next, group)
}

export function changePart(patch: Partial<EdgePart>, group?: string): void {
  const context = edgeContext()
  if (!context) return
  setEdges(context, withPart(context.settings, foundPart(context).key, patch), group)
}

// ── Opening ──────────────────────────────────────────────────────────────────

export function openEdge(edge: PageEdge, page?: number): void {
  const context = edgeContext()
  if (!context?.editor.isEditable || !context.editor.storage.PaginationPlus?.enabled) return
  _$_pageNumberEdit.set(null)
  _$_edgeObject.set(null)
  _$_edgeEdit.set({ editorId: context.editorId, page: page ?? context.page, edge })
}

export function closeEdge(): void {
  _$_edgeTextEditor.set(null)
  _$_edgeObject.set(null)
  _$_edgeEdit.set(null)
}

export function switchEdge(): void {
  const edit = get(_$_edgeEdit)
  if (edit) openEdge(edit.edge === 'header' ? 'footer' : 'header', edit.page)
}

/** Goes to the next page, or the one before, that has another header or footer. */
export function stepEdge(step: 1 | -1): void {
  const context = edgeContext()
  if (!context) return
  const keyOf = (page: number): string => {
    const { section, kind } = foundPart({ ...context, page })
    return partKey(section, context.edge, kind)
  }
  const here = keyOf(context.page)
  for (let page = context.page + step; page >= 1 && page <= context.pages.length; page += step) {
    if (keyOf(page) !== here) return openEdge(context.edge, page)
  }
}

// ── Settings ─────────────────────────────────────────────────────────────────

export function patchEdges(patch: Partial<Omit<HeadersFooters, 'parts'>>, group?: string): void {
  const context = edgeContext()
  if (context) setEdges(context, { ...context.settings, ...patch }, group)
}

export function removeEdge(edge?: PageEdge): void {
  const context = edgeContext()
  if (!context) return
  closeEdge()
  setEdges(context, withoutEdge(context.settings, edge))
}

export const canLink = (context: EdgeContext): boolean =>
  foundPart(context).section !== sectionsOf(context.pages)[0]

export function linkEdge(isLinked: boolean): void {
  const context = edgeContext()
  if (!context) return
  const { settings, edge, page, pages } = context
  setEdges(context, withLink(settings, edge, page, pages, isLinked))
}

export const hasEdge = (edge: PageEdge): boolean => {
  const parts = edgeContext()?.settings.parts ?? {}
  return Object.entries(parts).some(
    ([key, part]) => key.includes(`/${edge}/`) && !isEmptyPart(part)
  )
}

// ── Text ─────────────────────────────────────────────────────────────────────

export function insertInEdge(content: JSONContent | JSONContent[]): void {
  get(_$_edgeTextEditor)?.chain().focus().insertContent(content).run()
}

const field = (name: 'page' | 'pages'): JSONContent => ({
  type: 'pageField',
  attrs: { field: name }
})

/** Texts with the number of the page. `%` is the page, `$` how many there are. */
export function insertAutoText(pattern: string): void {
  insertInEdge(
    pattern
      .split(/([%$])/)
      .filter(Boolean)
      .map((part) =>
        part === '%' ? field('page') : part === '$' ? field('pages') : { type: 'text', text: part }
      )
  )
}

// ── Shapes, text boxes and pictures ──────────────────────────────────────────

const objectsHere = (context: EdgeContext): EdgeObject[] => foundPart(context).part?.objects ?? []

export const selectedObject = (): EdgeObject | undefined => {
  const context = edgeContext()
  const id = get(_$_edgeObject)
  return context && id ? objectsHere(context).find((object) => object.id === id) : undefined
}

export function addObject(object: Partial<EdgeObject> & { width: number; height: number }): void {
  let context = edgeContext()
  if (!context) return
  if (!get(_$_edgeEdit)) {
    openEdge('header')
    context = edgeContext()
    if (!context) return
  }
  const { pageWidth, pageHeight, marginLeft, marginTop, marginBottom } = context.editor.storage
    .PaginationPlus as unknown as Record<string, number>
  const y =
    context.edge === 'header'
      ? Math.max(8, marginTop / 2)
      : pageHeight - Math.max(8, marginBottom / 2) - object.height
  // One after another, they do not cover each other.
  const shift = (objectsHere(context).length % 6) * 14
  const next: EdgeObject = {
    id: crypto.randomUUID(),
    shape: 'rectangle',
    x: object.text ? marginLeft + shift : Math.round((pageWidth - object.width) / 2) + shift,
    y: Math.round(y) + (context.edge === 'header' ? shift : -shift),
    ...object
  }
  changePart({ objects: [...objectsHere(context), next] })
  _$_edgeObject.set(next.id)
}

/** The lines of a header lie in the middle of their box. */
const EDGE_LINES: Record<string, string> = {
  line: 'line',
  arrow: 'arrow',
  doubleArrow: 'double-arrow'
}

export function addShape(kind: ShapeKind): void {
  const line = EDGE_LINES[kind.id]
  const [width, height] = kind.size ?? [96, 96]
  const scale = Math.min(1, 56 / height)
  rememberShape(kind.id)
  addObject({
    shape: line ?? kind.preset,
    width: line ? 160 : Math.round(width * scale),
    height: line ? 12 : Math.round(height * scale),
    stroke: '#1f6f68',
    strokeWidth: 1,
    fill: line || isOpenPreset(kind.preset) ? undefined : '#d5f2ee',
    start: line ? undefined : kind.start,
    end: line ? undefined : kind.end
  })
}

export function changeObject(id: string, patch: Partial<EdgeObject>, group?: string): void {
  const context = edgeContext()
  if (!context) return
  changePart(
    {
      objects: objectsHere(context).map((object) =>
        object.id === id ? { ...object, ...patch } : object
      )
    },
    group && `${group}:${id}`
  )
}

export function removeObject(id: string): void {
  const context = edgeContext()
  if (!context) return
  _$_edgeObject.set(null)
  changePart({ objects: objectsHere(context).filter((object) => object.id !== id) })
}

export function duplicateObject(object: EdgeObject): void {
  addObject({
    ...structuredClone(object),
    id: crypto.randomUUID(),
    x: object.x + 14,
    y: object.y + 14
  })
}

/** Larger than what a page shows, a picture would only make the document heavy. */
const MOST_PIXELS = 1600

export async function addPicture(file: Blob): Promise<void> {
  const url = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    const { naturalWidth: width, naturalHeight: height } = image
    if (!width || !height) return
    const scale = Math.min(1, MOST_PIXELS / Math.max(width, height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(width * scale)
    canvas.height = Math.round(height * scale)
    canvas.getContext('2d')?.drawImage(image, 0, 0, canvas.width, canvas.height)
    const type = file.type === 'image/jpeg' ? 'image/jpeg' : 'image/png'
    const shown = Math.min(1, 160 / width, 90 / height)
    addObject({
      picture: canvas.toDataURL(type, 0.88),
      width: Math.max(12, Math.round(width * shown)),
      height: Math.max(12, Math.round(height * shown)),
      strokeWidth: 0
    })
  } finally {
    URL.revokeObjectURL(url)
  }
}

export function pickPicture(): void {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = 'image/png,image/jpeg,image/gif,image/webp,image/bmp,image/svg+xml'
  input.onchange = () => {
    const file = input.files?.[0]
    if (file) void addPicture(file).catch((error) => console.warn('Picture not read', error))
  }
  input.click()
}
