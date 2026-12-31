/** What is on which page, read from the layout of the editor. */
import { FIRST_SECTION, type PageEdge, type PageInfo } from './pageNumbers'

const top = (element: Element): number => element.getBoundingClientRect().top
const bottom = (element: Element): number => element.getBoundingClientRect().bottom

/** The end of each page: the footer of a page, the gap and the header of the next one. */
const pageEnds = (dom: HTMLElement): HTMLElement[] => [
  ...dom.querySelectorAll<HTMLElement>('[data-rm-pagination] > .rm-page-break > .breaker')
]

/** The page at a height of the window, counted from 1. `ends` go down. */
function pageAt(ends: number[], y: number): number {
  let low = 0
  let high = ends.length
  while (low < high) {
    const middle = (low + high) >> 1
    if (ends[middle] <= y) low = middle + 1
    else high = middle
  }
  return Math.min(low + 1, Math.max(1, ends.length))
}

/** Gives the page of a height of the window. The layout is read once, for all the calls. */
export function pageFinder(dom: HTMLElement): (y: number) => number {
  const ends = pageEnds(dom).map(top)
  return (y) => pageAt(ends, y)
}

/** The header and the footer of every page. */
export function pageEdges(dom: HTMLElement): Record<PageEdge, HTMLElement | null>[] {
  const ends = pageEnds(dom)
  return ends.map((end, i) => ({
    header: i
      ? ends[i - 1].querySelector<HTMLElement>('.rm-page-header')
      : dom.querySelector<HTMLElement>('.rm-first-page-header'),
    footer: end.querySelector<HTMLElement>('.rm-page-footer')
  }))
}

/**
 * Section breaks and headings give each page its section and its chapters.
 * `levels` are the heading levels a number asks for: none, and no heading is read.
 */
export function readPages(dom: HTMLElement, levels: Set<number>): PageInfo[] {
  const ends = pageEnds(dom).map(top)
  const pages: PageInfo[] = Array.from({ length: Math.max(1, ends.length) }, () => ({
    section: FIRST_SECTION
  }))

  dom.querySelectorAll('[data-page-break="section"]').forEach((element, index) => {
    const id = element.getAttribute('data-section') || `section-${index + 2}`
    // A section starts on the page after its break.
    for (let i = pageAt(ends, top(element) + 1); i < pages.length; i++) pages[i].section = id
  })

  for (const level of levels) {
    const starts = [...dom.querySelectorAll(`h${level}`)]
      .filter(
        (heading) =>
          heading.textContent?.trim() &&
          !heading.closest('[data-rm-pagination], .rm-first-page-header')
      )
      .map((heading) => pageAt(ends, top(heading) + 1))
    pages.forEach((page, i) => {
      // The first heading of the page, else the last one before it.
      const before = starts.filter((start) => start <= i).length
      const chapter = starts.includes(i + 1) ? before + 1 : before
      page.chapters = { ...page.chapters, [level]: chapter }
    })
  }
  return pages
}

/** The borders and the margins of a page break, which its height does not count. */
const BREAK_BORDERS = 6

/**
 * A page break fills the rest of its page, whatever is typed above it. Going
 * down, as a break moves the ones below it. Returns whether one changed.
 */
export function fitPageBreaks(dom: HTMLElement): boolean {
  const breaks = dom.querySelectorAll<HTMLElement>('[data-page-break]')
  if (!breaks.length) return false
  const ends = pageEnds(dom)
  const scale = dom.offsetWidth ? dom.getBoundingClientRect().width / dom.offsetWidth : 1
  let hasChanged = false
  for (const element of breaks) {
    const start = top(element)
    const end = ends.find((candidate) => top(candidate) > start)
    if (!end) continue
    let height = (top(end) - start) / scale
    if (element.dataset.pageBreak === 'blank') {
      const next = ends[ends.indexOf(end) + 1]
      height = ((next ? top(next) : bottom(end)) - start) / scale
    }
    const wanted = Math.max(0, Math.floor(height) - BREAK_BORDERS)
    if (Math.abs(parseFloat(element.style.height || '0') - wanted) < 1.5) continue
    element.style.height = `${wanted}px`
    hasChanged = true
  }
  return hasChanged
}
