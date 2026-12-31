/**
 * Prints the pages as they are on the screen.
 *
 * On the screen the pages are floats, which no browser prints: it moves them at
 * the end of a sheet. So the text flows from sheet to sheet, each with the space
 * of the header and the footer, and starts a new one where a page starts on the
 * screen. The headers and footers are copied over the sheets (see main.css).
 */
import type { Editor } from '@tiptap/core'
import { Decoration } from '@tiptap/pm/view'
import { pageEdges, pageFinder } from '../../extensions/tiptap/CustomPaginationExtension/pageLayout'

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

/** Marks the first block of each page, unless the page starts inside a text. */
export function pageStarts({ view, state: { doc } }: Editor): Decoration[] {
  const pageAt = pageFinder(view.dom)
  const starts: Decoration[] = []
  let page = 1
  doc.descendants((node, pos) => {
    if (!node.isBlock) return false
    if (!node.isTextblock && !node.isAtom) return true
    const dom = view.nodeDOM(pos)
    const place = dom instanceof HTMLElement && lines(dom)
    if (!place) return false
    if (pageAt(place.first) > page) {
      // A break in a cell would leave the other cells of its row behind.
      const $pos = doc.resolve(pos)
      let [from, to] = [pos, pos + node.nodeSize]
      for (let depth = $pos.depth; depth > 0; depth--) {
        if ($pos.node(depth).type.spec.tableRole !== 'row') continue
        ;[from, to] = [$pos.before(depth), $pos.after(depth)]
      }
      starts.push(Decoration.node(from, to, { class: PAGE_START }))
    }
    page = Math.max(page, pageAt(place.last))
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
  const heightOf = (edge: 'header' | 'footer'): number => edges[0][edge]?.offsetHeight ?? 0

  const sheets = document.createElement('div')
  sheets.className = `${SHEETS} rm-with-pagination`
  sheets.setAttribute('aria-hidden', 'true')
  for (const name of dom.style) {
    if (name.startsWith('--')) sheets.style.setProperty(name, dom.style.getPropertyValue(name))
  }
  root.style.setProperty('--print-header', `${heightOf('header')}px`)
  root.style.setProperty('--print-footer', `${heightOf('footer') - SLACK}px`)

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
      box.append(edge.cloneNode(true))
      sheets.append(box)
    }
    add(header, top, page === 0)
    add(footer, top + pageHeight - heightOf('footer') - 1)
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
