import type { Editor } from '@tiptap/core'

/** One page of a show: what the audience sees at once. */
export type ShowPageInfo = {
  width: number
  height: number
  notes?: string
  /** Clicks that play something before the next page. */
  steps: number
  transition?: string | null
  transitionMs?: number
  /** Seconds after which the next page comes by itself. */
  advanceAfter?: number | null
}

export type ShowSource = {
  pages: ShowPageInfo[]
  /**
   * A new element for page `index`. The audience and the presenter get their
   * page from here, so they cannot show different ones. `live` is for the
   * audience: videos and web frames work there and are still elsewhere.
   */
  render: (index: number, live: boolean) => HTMLElement
  /** The page at `y` in the window of the editor. */
  indexAt?: (y: number) => number
}

const DEFAULT_PAGE = { width: 794, height: 1123 }
/** Only useful while editing. */
const EDITING_ONLY =
  'script, .animation-control, .ProseMirror-gapcursor, .ProseMirror-separator, ' +
  '[class*="collaboration-cursor__caret"], [class*="collaboration-carets__caret"], ' +
  '.column-resize-handle, .drag-handle, .handle[data-index]'
const EDITING_CLASSES = ['ProseMirror-selectednode', 'ProseMirror-focused', 'selectedCell']
const NOT_COPIED = 'canvas, input, textarea, select'

type Block = { el: HTMLElement; top: number; bottom: number; edge: number }
type Slice = { start: number; end: number; height: number }
type Step = { el: HTMLElement; page: number; step: number; delay: number }

const DRAWN = '.svelte-renderer, .react-renderer'
const MEDIA = 'webview, iframe, video, audio'
type Measured = {
  sizes: Map<Element, { width: number; height: number }>
  scrolls: Map<Element, string>
}

/**
 * What a copy needs of the layout, asked once. Asked for each page, the whole
 * document was laid out again every time a page was shown.
 */
function measure(root: HTMLElement): Measured {
  const sizes: Measured['sizes'] = new Map()
  const scrolls: Measured['scrolls'] = new Map()
  for (const el of root.querySelectorAll<HTMLElement>(`${DRAWN}, ${MEDIA}`)) {
    sizes.set(el, { width: el.offsetWidth, height: el.offsetHeight })
  }
  // Text does not scroll, only what a component draws.
  for (const el of root.querySelectorAll(':is(.svelte-renderer, .react-renderer) *')) {
    if (el.scrollTop || el.scrollLeft) scrolls.set(el, `${el.scrollLeft},${el.scrollTop}`)
  }
  return { sizes, scrolls }
}

/** Puts in a copy what copying leaves out: drawings, form values, sizes. */
function freeze(source: HTMLElement, copy: HTMLElement, live: boolean, measured: Measured): void {
  const pairs = (selector: string): [HTMLElement, HTMLElement][] => {
    const all = (root: HTMLElement): HTMLElement[] => [
      ...(root.matches(selector) ? [root] : []),
      ...root.querySelectorAll<HTMLElement>(selector)
    ]
    const copies = all(copy)
    return all(source).map((el, i) => [el, copies[i]])
  }
  for (const [from, to] of pairs(NOT_COPIED)) {
    if (from instanceof HTMLCanvasElement && to instanceof HTMLCanvasElement) {
      if (from.width && from.height) to.getContext('2d')?.drawImage(from, 0, 0)
    } else if (from instanceof HTMLSelectElement) {
      ;(to as HTMLSelectElement).selectedIndex = from.selectedIndex
    } else if (from instanceof HTMLTextAreaElement) {
      to.textContent = from.value
    } else if (from instanceof HTMLInputElement) {
      to.setAttribute('value', from.value)
      to.toggleAttribute('checked', from.checked)
    }
  }
  // A node drawn by a component has the size its component gave it.
  for (const [from, to] of pairs(DRAWN)) {
    to.style.boxSizing = 'border-box'
    to.style.height = `${measured.sizes.get(from)?.height ?? 0}px`
  }
  if (measured.scrolls.size > 0) {
    for (const [from, to] of pairs('.svelte-renderer *, .react-renderer *')) {
      const scroll = measured.scrolls.get(from)
      if (scroll) to.dataset.showScroll = scroll
    }
  }
  for (const [from, to] of pairs(live ? 'webview' : MEDIA)) {
    // These start again, or play twice, when they are copied.
    const still = document.createElement('div')
    still.className = 'show-still'
    const { width = 0, height = 0 } = measured.sizes.get(from) ?? {}
    still.style.cssText = `width:${width}px;height:${height}px;background:#e5e7eb`
    const poster = from.getAttribute('poster')
    if (poster) still.style.background = `center/cover no-repeat url("${encodeURI(poster)}")`
    if (to === copy) continue
    to.replaceWith(still)
  }
}

function clean(root: HTMLElement): void {
  root.querySelectorAll(EDITING_ONLY).forEach((el) => el.remove())
  // A sheet is an element that starts its editor when it is put on a page. A
  // copy keeps what it had drawn, in an element that starts nothing.
  for (const el of root.querySelectorAll<HTMLElement>('*')) {
    if (!el.localName.includes('-') || el.closest('svg')) continue
    const still = document.createElement('span')
    for (const { name, value } of el.attributes) still.setAttribute(name, value)
    still.append(...el.childNodes)
    el.replaceWith(still)
  }
  for (const el of [root, ...root.querySelectorAll<HTMLElement>('*')]) {
    el.removeAttribute('contenteditable')
    el.classList.remove(...EDITING_CLASSES)
    // The editor finds its own elements by ID. Drawings refer to theirs.
    if (!el.closest('svg')) el.removeAttribute('id')
  }
}

const div = (css: string, className = ''): HTMLElement => {
  const el = document.createElement('div')
  el.className = className
  el.style.cssText = css
  return el
}

/** What plays on each click, in the order of the document's animations. */
function planSteps(root: HTMLElement, pageOf: (el: HTMLElement) => number): Step[] {
  const order = (el: HTMLElement): number =>
    Number(el.getAttribute('order') ?? el.dataset.animationOrder ?? 0)
  const byPage = new Map<number, HTMLElement[]>()
  for (const el of root.querySelectorAll<HTMLElement>('[data-animation]')) {
    const page = pageOf(el)
    byPage.set(page, [...(byPage.get(page) ?? []), el])
  }
  const plan: Step[] = []
  for (const [page, elements] of byPage) {
    let [step, delay] = [0, 0]
    // The sort keeps the order of the text for equal numbers.
    for (const el of elements.sort((a, b) => order(a) - order(b))) {
      const start = el.dataset.animationStart || 'on-click'
      const own = Number(el.dataset.animationDelay) || 0
      if (start === 'on-click') [step, delay] = [step + 1, own]
      else if (start === 'with-previous') delay = Math.max(delay, own)
      else delay += (Number(el.dataset.animationDuration) || 0.5) + own
      plan.push({ el, page, step, delay })
    }
  }
  return plan
}

/**
 * The pages of a document, measured in its editor.
 *
 * Every page used to be found at "its number x the height of a page", in a copy
 * of the whole document laid out again in each window. The gap between pages and
 * content that does not survive a copy (sheets, drawings) moved each window to a
 * different place. Here positions come from the editor, and a page is made of
 * the blocks that are on it.
 */
export function documentPages(editor: Editor): ShowSource {
  const root = editor.view.dom as HTMLElement
  const options = editor.storage?.PaginationPlus ?? {}
  const box = root.getBoundingClientRect()
  const zoom = box.width / root.offsetWidth || 1
  const at = (y: number): number => (y - box.top) / zoom
  const width = root.offsetWidth || options.pageWidth || DEFAULT_PAGE.width
  const pageHeight = options.pageHeight || DEFAULT_PAGE.height

  const wrapper = root.querySelector<HTMLElement>(':scope > .rm-pages-wrapper')
  const breaks = [...(wrapper?.querySelectorAll<HTMLElement>('.rm-page-break') ?? [])]
  const blocks: Block[] = []
  for (const el of root.children as Iterable<HTMLElement>) {
    if (el === wrapper) continue
    const rect = el.getBoundingClientRect()
    if (!rect.height) continue
    const edge = at(rect.top) - (parseFloat(getComputedStyle(el).marginTop) || 0)
    blocks.push({ el, top: at(rect.top), bottom: at(rect.bottom), edge })
  }

  const slices: Slice[] = []
  const gaps = breaks.map((el) => el.querySelector('.rm-pagination-gap')?.getBoundingClientRect())
  const isPaginated = breaks.length > 0 && options.enabled !== false
  if (isPaginated) {
    let start = 0
    for (const gap of gaps) {
      if (!gap?.height) continue
      slices.push({ start, end: at(gap.top), height: at(gap.top) - start })
      start = at(gap.bottom)
    }
    const height = slices[0]?.height ?? Math.max(pageHeight, root.offsetHeight)
    slices.push({ start, end: start + height, height })
  } else {
    // A text without pages: cut between two blocks, or in a block longer than one.
    let start = 0
    for (const { top, bottom } of blocks) {
      if (bottom <= start + pageHeight) continue
      if (top > start) {
        slices.push({ start, end: top, height: pageHeight })
        start = top
      }
      while (bottom > start + pageHeight) {
        slices.push({ start, end: start + pageHeight, height: pageHeight })
        start += pageHeight
      }
    }
    slices.push({ start, end: start + pageHeight, height: pageHeight })
  }

  const pageAt = (y: number): number =>
    Math.max(
      0,
      slices.findLastIndex(({ start }) => at(y) >= start - 1)
    )
  const pageOf = (el: HTMLElement): number => pageAt(el.getBoundingClientRect().top)
  const plan = planSteps(root, pageOf)
  const hidden = new Set<number>(options.hiddenPages ?? [])
  const shown = slices.map((_, i) => i).filter((i) => !hidden.has(i + 1))
  const numbers = shown.length > 0 ? shown : slices.map((_, i) => i)
  const style = getComputedStyle(root)
  const contentTop = parseFloat(style.paddingTop) + parseFloat(style.borderTopWidth) || 0
  const scope = root.parentElement?.className ?? ''

  const measured = measure(root)
  const breakTops = breaks.map((el) =>
    at(el.querySelector('.breaker')?.getBoundingClientRect().top ?? 0)
  )

  /** The floats that push the text of a paragraph over the end of its page. */
  const pageEdges = (page: number): HTMLElement => {
    const edges = wrapper!.cloneNode(false) as HTMLElement
    if (page > 0) {
      const breaker = breaks[page - 1].querySelector<HTMLElement>('.breaker')!
      const top = breakTops[page - 1] - contentTop
      edges.append(div(`float:left;clear:both;width:0;height:${top}px`))
      const before = breaks[page - 1].cloneNode(false) as HTMLElement
      before.append(breaker.cloneNode(true))
      edges.append(before)
    }
    if (breaks[page]) edges.append(breaks[page].cloneNode(true))
    // The last one is drawn differently: it has no page after it.
    if (page < breaks.length - 1) edges.append(div(''))
    return edges
  }

  const render = (index: number, live: boolean): HTMLElement => {
    const page = numbers[index]
    const { start, end } = slices[page]
    const height = Math.min(slices[page].height, end - start)
    const text = root.cloneNode(false) as HTMLElement
    text.style.minHeight = '0'
    // As if the page breaks left out were there.
    const before = Math.max(0, page - 1)
    text.style.counterReset = `page-number ${before} page-number-plus ${before + 1}`
    if (isPaginated) text.append(pageEdges(page))
    const own = blocks.filter(({ top, bottom }) => bottom > start && top < end)
    if (own.length > 0 && own[0] !== blocks[0]) {
      text.append(div(`height:${Math.max(0, own[0].edge - contentTop)}px`))
    }
    for (const { el } of own) {
      const copy = el.cloneNode(true) as HTMLElement
      freeze(el, copy, live, measured)
      const animated = [el, ...el.querySelectorAll<HTMLElement>('*')]
      const copies = [copy, ...copy.querySelectorAll<HTMLElement>('*')]
      if (animated.length === copies.length) {
        for (const item of plan) {
          const at = item.page === page ? animated.indexOf(item.el) : -1
          if (at < 0) continue
          copies[at].dataset.showStep = String(item.step)
          copies[at].dataset.showDelay = String(item.delay)
        }
      }
      text.append(copy)
    }
    clean(text)
    const shift = div(`position:absolute;left:0;top:${-start}px;width:${width}px`, scope)
    shift.append(text)
    const sheet = div(
      `position:relative;overflow:hidden;width:${width}px;height:${height}px;background:#fff`
    )
    sheet.append(shift)
    return sheet
  }

  return {
    pages: numbers.map((page) => ({
      width,
      height: slices[page].height,
      steps: Math.max(0, ...plan.filter((item) => item.page === page).map((item) => item.step))
    })),
    render,
    indexAt: (y) => Math.max(0, numbers.indexOf(pageAt(y)))
  }
}
