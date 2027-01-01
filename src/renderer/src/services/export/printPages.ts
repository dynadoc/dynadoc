/**
 * Prints the pages as they are on the screen.
 *
 * On the screen the pages are floats, which no browser prints: it moves them at
 * the end of a sheet. So the text flows from sheet to sheet, each with the space
 * of the header and the footer, and starts a new one where a page starts on the
 * screen. The headers and footers are copied over the sheets (see main.css).
 */
import type { Editor } from '@tiptap/core'
import { Decoration, type EditorView } from '@tiptap/pm/view'
import { pageEdges, pageFinder } from '../../extensions/tiptap/CustomPaginationExtension/pageLayout'
import type { PageEdge } from '../../extensions/tiptap/CustomPaginationExtension/pageNumbers'

const PAGE_START = 'print-page-start'
const PRINTED = 'print-pages'
const SHEETS = 'print-sheets'
/** A sheet takes a little more than its page: a rounding never moves its last line. */
const SLACK = 2

export const hasPages = ({ view: { dom } }: Editor): boolean =>
  dom.matches('.rm-with-pagination:not([rm-pagination-disabled])') && pageEdges(dom).length > 0

/** The top of the first line and that of the last one. The box of a text starts above a page end. */
function lines(dom: HTMLElement): { first: number; last: number } | null {
  const range = document.createRange()
  range.selectNodeContents(dom)
  const rects = [...range.getClientRects()].filter(({ height }) => height)
  if (!rects.length) {
    const { top, height } = dom.getBoundingClientRect()
    return height ? { first: top, last: top } : null
  }
  return { first: rects[0].top, last: rects[rects.length - 1].top }
}

type Heights = Record<PageEdge, number>[]

const heightsOf = (dom: HTMLElement): Heights =>
  pageEdges(dom).map(({ header, footer }) => ({
    header: header?.offsetHeight ?? 0,
    footer: footer?.offsetHeight ?? 0
  }))

/** All sheets have the space of the smallest header or footer. A page adds what it needs more. */
const least = (heights: Heights, edge: PageEdge): number =>
  Math.min(...heights.map((height) => height[edge]))

/** Where the line that starts a page begins, inside a text. */
function lineStart(
  view: EditorView,
  from: number,
  to: number,
  isBefore: (y: number) => boolean
): number {
  while (from < to) {
    const middle = (from + to) >> 1
    if (isBefore(view.coordsAtPos(middle, 1).top + 1)) from = middle + 1
    else to = middle
  }
  return from
}

/**
 * Marks the first block of each page. A page that starts inside a text does so on
 * its own, but not when the headers are of different heights: then its line is marked.
 */
export function pageStarts({ view, state: { doc } }: Editor): Decoration[] {
  const pageAt = pageFinder(view.dom)
  const heights = heightsOf(view.dom)
  const [header, footer] = [least(heights, 'header'), least(heights, 'footer')]
  const isUneven = heights.some((page) => page.header !== header || page.footer !== footer)
  const extraOf = (page: number): number => (heights[page - 1]?.header ?? header) - header
  const starts: Decoration[] = []

  /** The block that starts a page, or what it is the first part of: a list item, a row. */
  const startBlock = (pos: number, page: number): void => {
    const $pos = doc.resolve(pos)
    let from = pos
    let row = -1
    let isFirst = true
    for (let depth = $pos.depth; depth > 0; depth--) {
      isFirst &&= $pos.index(depth) === 0
      const isRow = $pos.node(depth).type.spec.tableRole === 'row'
      // A break in a cell would leave the other cells of its row behind.
      if (isRow) [row, isFirst] = [depth, $pos.index(depth - 1) === 0]
      if (isRow || isFirst) from = $pos.before(depth)
      if (isRow && isFirst) row = -1
    }
    const node = doc.nodeAt(from)!
    const extra = extraOf(page)
    const add = (at: number, size: number, attrs: Record<string, string>): void => {
      starts.push(Decoration.node(at, at + size, attrs))
    }
    const dom = view.nodeDOM(from)
    const styleOf = (element: Node | null, name: 'marginTop' | 'paddingTop'): number =>
      element instanceof HTMLElement ? parseFloat(getComputedStyle(element)[name]) || 0 : 0
    // The first page starts on its own: a break there would leave an empty sheet.
    const mark: Record<string, string> = page > 1 ? { class: PAGE_START } : {}
    if (!extra || row >= 0) add(from, node.nodeSize, mark)
    else {
      const margin = `margin-top: ${styleOf(dom, 'marginTop') + extra}px !important`
      add(from, node.nodeSize, { ...mark, style: margin })
    }
    if (!extra || row < 0) return
    // A row has no margin: its cells are higher.
    node.forEach((cell, offset) => {
      const at = from + 1 + offset
      const padding = styleOf(view.nodeDOM(at), 'paddingTop') + extra
      add(at, cell.nodeSize, { style: `padding-top: ${padding}px !important` })
    })
  }

  const startLine = (pos: number, size: number, page: number): void => {
    const at = lineStart(view, pos + 1, pos + size - 1, (y) => pageAt(y) < page)
    const draw = (): HTMLElement => {
      const space = document.createElement('span')
      space.className = PAGE_START
      space.style.height = `${extraOf(page)}px`
      return space
    }
    starts.push(Decoration.widget(at, draw, { side: -1 }))
  }

  // The first page needs a mark for its space only.
  let page = extraOf(1) ? 0 : 1
  doc.descendants((node, pos) => {
    if (!node.isBlock) return false
    if (!node.isTextblock && !node.isAtom) return true
    const dom = view.nodeDOM(pos)
    const place = dom instanceof HTMLElement && lines(dom)
    if (!place) return false
    const [first, last] = [pageAt(place.first), pageAt(place.last)]
    if (first > page) startBlock(pos, first)
    if (isUneven && node.isTextblock) {
      for (let next = first + 1; next <= last; next++) startLine(pos, node.nodeSize, next)
    }
    page = Math.max(page, last)
    return false
  })
  return starts
}

/** Lays the headers and the footers over the sheets. Returns the way back. */
export function addSheets({ view: { dom } }: Editor): () => void {
  const root = document.documentElement
  const size = (name: string): number =>
    parseFloat(getComputedStyle(dom).getPropertyValue(`--rm-page-${name}`))
  const pageHeight = size('height')
  const edges = pageEdges(dom)
  const heights = heightsOf(dom)

  const sheets = document.createElement('div')
  sheets.className = `${SHEETS} rm-with-pagination`
  sheets.setAttribute('aria-hidden', 'true')
  for (const name of dom.style) {
    if (name.startsWith('--')) sheets.style.setProperty(name, dom.style.getPropertyValue(name))
  }
  root.style.setProperty('--print-header', `${least(heights, 'header')}px`)
  root.style.setProperty('--print-footer', `${least(heights, 'footer') - SLACK}px`)

  edges.forEach(({ header, footer }, page) => {
    const top = page * pageHeight
    const add = (edge: HTMLElement | null, y: number, isInMargins = false): void => {
      if (!edge) return
      const box = document.createElement('div')
      box.style.top = `${y}px`
      // The header of the first page is in the text, between the margins.
      if (isInMargins) {
        box.style.left = 'var(--rm-margin-left)'
        box.style.right = 'var(--rm-margin-right)'
      }
      const copy = edge.cloneNode(true) as HTMLElement
      // The one that is being changed is hidden on the screen.
      copy.classList.remove('is-live')
      box.append(copy)
      sheets.append(box)
    }
    add(header, top, page === 0)
    add(footer, top + pageHeight - heights[page].footer - 1)
  })
  // In pixels: a paper rounded to another unit moves the headers a little more on each sheet.
  const paper = document.createElement('style')
  paper.textContent = `@page { size: ${size('width')}px ${pageHeight}px; margin: 0; }`
  sheets.append(paper)
  dom.parentElement?.append(sheets)
  root.classList.add(PRINTED)
  return () => {
    sheets.remove()
    root.classList.remove(PRINTED)
    root.style.removeProperty('--print-header')
    root.style.removeProperty('--print-footer')
  }
}
