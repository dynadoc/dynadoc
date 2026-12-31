import { get } from 'svelte/store'
import { _ } from 'svelte-i18n'
import type { Editor } from '@tiptap/core'
import type { MarkerFont } from '../../../../../extensions/tiptap/CustomListStyleExtension/listLevels'
import { pageFinder } from '../../../../../extensions/tiptap/CustomPaginationExtension/pageLayout'
import {
  FIRST_SECTION,
  formatOf,
  labelPages,
  lookAt,
  NO_PAGE_NUMBERS,
  startAt,
  WHOLE_DOCUMENT,
  withLook,
  withoutNumbers,
  withStart,
  type PageEdge,
  type PageInfo,
  type PageNumberAlign,
  type PageNumberLook,
  type PageNumbers,
  type PageScope
} from '../../../../../extensions/tiptap/CustomPaginationExtension/pageNumbers'
import { _$_wysiwygEditorsList } from '../../../../../stores/editor.store'
import { _$_pageNumberEdit } from '../../../../../stores/pageNumbers.store'

/** What a change is for, as asked in the dialog and on the page. */
export type Reach = 'document' | 'from' | 'section'
export type Removal = 'page' | 'document' | 'until' | 'from' | 'section'

export const POSITIONS: { edge: PageEdge; align: PageNumberAlign; name: string }[] = [
  { edge: 'header', align: 'left', name: 'Header left' },
  { edge: 'header', align: 'center', name: 'Header center' },
  { edge: 'header', align: 'right', name: 'Header right' },
  { edge: 'header', align: 'inside', name: 'Header inside' },
  { edge: 'header', align: 'outside', name: 'Header outside' },
  { edge: 'footer', align: 'left', name: 'Footer left' },
  { edge: 'footer', align: 'center', name: 'Footer center' },
  { edge: 'footer', align: 'right', name: 'Footer right' },
  { edge: 'footer', align: 'inside', name: 'Footer inside' },
  { edge: 'footer', align: 'outside', name: 'Footer outside' }
]

export interface PageNumberContext {
  editor: Editor
  editorId: string
  numbers: PageNumbers
  pages: PageInfo[]
  /** The page of the number being changed, else that of the cursor. */
  page: number
}

export function pageNumberContext(): PageNumberContext | null {
  const entry = _$_wysiwygEditorsList.getDisplayedEntry()
  const editor = entry?.editor as Editor | undefined
  if (!entry || !editor || editor.isDestroyed) return null
  const { numbers, pages } = editor.storage.pageNumbers ?? { numbers: NO_PAGE_NUMBERS, pages: [] }
  const edit = get(_$_pageNumberEdit)
  let page = 1
  if (edit?.editorId === entry.id) page = edit.page
  else {
    try {
      page = pageFinder(editor.view.dom)(
        editor.view.coordsAtPos(editor.state.selection.head).top + 1
      )
    } catch {
      // No layout yet: the first page.
    }
  }
  return {
    editor,
    editorId: entry.id,
    numbers,
    pages: pages.length ? pages : [{ section: FIRST_SECTION }],
    page: Math.min(page, Math.max(1, pages.length))
  }
}

export const lookOf = (
  { numbers, pages, page }: PageNumberContext,
  edge: PageEdge
): ReturnType<typeof lookAt> => lookAt(numbers, edge, page, pages[page - 1])

/** The words of a format are written in the language of the person who picks it. */
export const formatText = (format: string): string => get(_)(formatOf(format).text)

export function withFormat(look: PageNumberLook, format: string): PageNumberLook {
  const text = formatText(format)
  return { ...look, format, text: text === formatOf(format).text ? undefined : text }
}

export const fontOf = ({ size, bold, italic, color }: PageNumberLook): MarkerFont => ({
  size: size ? `${size}pt` : undefined,
  bold,
  italic,
  color
})

export function withFont(look: PageNumberLook, patch: Partial<MarkerFont>): PageNumberLook {
  const { size, ...rest } = patch
  return {
    ...look,
    ...rest,
    ...('size' in patch ? { size: size ? parseFloat(size) : undefined } : {})
  }
}

export const newLook = (align: PageNumberAlign): PageNumberLook => ({ align, format: 'decimal' })

const scopeOf = (context: PageNumberContext, reach: Reach): PageScope =>
  reach === 'document'
    ? WHOLE_DOCUMENT
    : reach === 'from'
      ? { page: context.page }
      : { section: context.pages[context.page - 1].section }

export interface PageNumberChange {
  edge: PageEdge
  look: PageNumberLook
  reach: Reach
  /** The number at the other end of the page moves here, and does not stay there. */
  movedFrom?: PageEdge
  /** A number to start with; null: go on from the pages before. */
  start?: number | null
}

export function changePageNumbers(context: PageNumberContext, change: PageNumberChange): void {
  const scope = scopeOf(context, change.reach)
  let next = withLook(context.numbers, scope, change.edge, change.look)
  if (change.movedFrom && change.movedFrom !== change.edge) {
    next = withLook(next, scope, change.movedFrom, null)
  }
  if (change.start !== undefined) next = withStart(next, scope, change.start, context.pages)
  context.editor.commands.setPageNumbers(next)
}

/** The page starts with `value`, or goes on from the one before it. */
export function renumberPage(context: PageNumberContext, value: number | null): void {
  context.editor.commands.setPageNumbers(
    withStart(context.numbers, { page: context.page }, value, context.pages)
  )
}

export function removePageNumbers(context: PageNumberContext, removal: Removal): void {
  const { page } = context
  const next =
    removal === 'document'
      ? NO_PAGE_NUMBERS
      : withoutNumbers(
          context.numbers,
          removal === 'page'
            ? { page, to: page }
            : removal === 'until'
              ? { page: 1, to: page }
              : scopeOf(context, removal)
        )
  context.editor.commands.setPageNumbers(next)
}

/** The number of the page, and the one it was told to start with. */
export function countOf(context: PageNumberContext): { value: number; start?: number } {
  const { numbers, pages, page } = context
  return {
    value: labelPages(numbers, pages)[page - 1].value,
    start: startAt(numbers, page, pages)
  }
}

/** A click in the menu: the number is added to every page, and shown. */
export function placePageNumber(edge: PageEdge, align: PageNumberAlign): void {
  const context = pageNumberContext()
  if (!context) return
  const look = lookOf(context, edge) ?? lookOf(context, edge === 'header' ? 'footer' : 'header')
  changePageNumbers(context, {
    edge,
    look: { ...(look ?? newLook(align)), align },
    reach: 'document'
  })
  _$_pageNumberEdit.set({ editorId: context.editorId, page: context.page, edge })
}

export function insertPageField(field: 'page' | 'pages'): boolean {
  const context = pageNumberContext()
  return !!context?.editor
    .chain()
    .focus()
    .insertContent({ type: 'pageField', attrs: { field } })
    .run()
}
