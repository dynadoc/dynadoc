/**
 * Draws the headers and footers in the pages, and makes room for the high ones.
 *
 * One editor at most is alive, for the header or footer that is being changed
 * (see HeaderFooterEditor.svelte). Every page has a copy of what is drawn once.
 */
import { Extension } from '@tiptap/core'
import { Plugin } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import { drawPart, edgeDistance } from './edgeDrawing'
import {
  hasHeadersFooters,
  isEmptyPart,
  NO_HEADERS_FOOTERS,
  partOf,
  readHeadersFooters,
  type EdgePart,
  type HeadersFooters
} from './headersFooters'
import { pageEdges, readPages } from './pageLayout'
import type { PageEdge, PageInfo } from './pageNumbers'
import { createPageSetting } from './pageSetting'

export interface HeadersFootersStorage {
  settings: HeadersFooters
  onChange: ((settings: HeadersFooters) => void) | null
  /** A header or a footer was double-clicked. */
  onOpen: ((page: number, edge: PageEdge) => void) | null
  /** The one that is being changed: its copy is hidden. */
  live: { page: number; edge: PageEdge } | null
  refresh: (() => void) | null
}

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    headersFooters: {
      setHeadersFooters: (settings: HeadersFooters, group?: string) => ReturnType
    }
  }
  interface Storage {
    headersFooters: HeadersFootersStorage
  }
}

const EDGES: PageEdge[] = ['header', 'footer']
/** Between the header or footer and the text. */
const ROOM = 4
const setting = createPageSetting('headersFooters', readHeadersFooters)
type Host = HTMLElement & { __part?: EdgePart | null }

interface PageBox {
  marginTop: number
  marginBottom: number
  contentMarginTop: number
  contentMarginBottom: number
  enabled?: boolean
  headerLeft: string
  footerLeft: string
  customHeader: Record<number, { headerLeft: string; headerRight: string }>
  customFooter: Record<number, { footerLeft: string; footerRight: string }>
}

/** The height of the margin, before a header or footer needs more. */
export const bandOf = (box: PageBox, edge: PageEdge): number =>
  edge === 'header'
    ? box.marginTop + box.contentMarginTop
    : box.marginBottom + box.contentMarginBottom

const spacer = (height: number): string =>
  height ? `<div class="edge-room" style="height:${height}px"></div>` : ''

export const HeadersFootersExtension = Extension.create<
  { initial: HeadersFooters | null },
  HeadersFootersStorage
>({
  name: 'headersFooters',

  addOptions: () => ({ initial: null }),

  addStorage: () => ({
    settings: NO_HEADERS_FOOTERS,
    onChange: null,
    onOpen: null,
    live: null,
    refresh: null
  }),

  addCommands() {
    return {
      setHeadersFooters:
        (settings, group) =>
        ({ editor, tr, dispatch }) => {
          if (!editor.isEditable) return false
          if (dispatch) setting.change(tr, this.storage.settings, settings, group)
          return true
        }
    }
  },

  addProseMirrorPlugins() {
    const { editor, storage, options } = this
    const initial = options.initial ? readHeadersFooters(options.initial) : NO_HEADERS_FOOTERS
    storage.settings = initial
    const box = (): PageBox => editor.storage.PaginationPlus as unknown as PageBox
    let templates = new WeakMap<EdgePart, HTMLElement>()
    let pages: PageInfo[] = []

    const templateOf = (part: EdgePart, edge: PageEdge): HTMLElement => {
      let template = templates.get(part)
      if (!template) {
        template = drawPart(part, edge, editor.schema)
        templates.set(part, template)
      }
      return template
    }

    /** Puts the copies in the pages that do not have theirs. */
    const paint = (dom: HTMLElement): void => {
      const { settings } = storage
      const edges = pageEdges(dom)
      for (const edge of EDGES) {
        const distance = edgeDistance(settings, edge, bandOf(box(), edge))
        dom.style.setProperty(`--edge-${edge}`, `${distance}px`)
      }
      edges.forEach((page, index) => {
        for (const edge of EDGES) {
          const host = page[edge] as Host | null
          if (!host) continue
          const { live } = storage
          host.classList.toggle('is-live', live?.page === index + 1 && live.edge === edge)
          const { part } = partOf(settings, edge, index + 1, pages)
          const shown = isEmptyPart(part) ? null : part
          const old = host.querySelector(':scope > .edge-part')
          if (host.__part === shown && !!old === !!shown) continue
          host.__part = shown
          old?.remove()
          if (shown) host.append(templateOf(shown, edge).cloneNode(true))
        }
      })
    }

    /** Asks the pages for the height their header or footer needs over the margin. */
    const makeRoom = (view: EditorView): void => {
      const pagination = box()
      const edges = pageEdges(view.dom as HTMLElement)
      const needsOf = (edge: PageEdge): number[] => {
        const band = bandOf(pagination, edge)
        const distance = edgeDistance(storage.settings, edge, band)
        const heights = new Map<EdgePart, number>()
        return edges.map((page) => {
          const host = page[edge] as Host | null
          const part = host?.__part
          if (!host || !part) return 0
          if (!heights.has(part)) {
            const text = host.querySelector<HTMLElement>(':scope > .edge-part > .edge-text')
            const height = text?.offsetHeight ?? 0
            heights.set(part, height ? Math.max(0, Math.ceil(distance + height + ROOM - band)) : 0)
          }
          return heights.get(part)!
        })
      }
      const needs = { header: needsOf('header'), footer: needsOf('footer') }
      // All pages alike have one height. Else each has its own: the pagination
      // gives a wrong height to a page without one beside a page that has one.
      const isEven = EDGES.every((edge) => needs[edge].every((need) => need === needs[edge][0]))
      let hasChanged = false
      for (const edge of EDGES) {
        const usual = needs[edge][1] ?? needs[edge][0] ?? 0
        const custom = isEven
          ? {}
          : Object.fromEntries(
              needs[edge].map((need, index) => [
                index + 1,
                { [`${edge}Left`]: spacer(need), [`${edge}Right`]: '' }
              ])
            )
        const customName = edge === 'header' ? 'customHeader' : 'customFooter'
        const sideName = edge === 'header' ? 'headerLeft' : 'footerLeft'
        if (pagination[sideName] !== spacer(usual)) {
          pagination[sideName] = spacer(usual)
          hasChanged = true
        }
        if (JSON.stringify(pagination[customName]) !== JSON.stringify(custom)) {
          pagination[customName] = custom as never
          hasChanged = true
        }
      }
      if (hasChanged) view.dispatch(view.state.tr.setMeta('addToHistory', false))
    }

    /**
     * The header or footer at a place, also in the margins beside it. The box of a
     * paragraph can reach under it, its text cannot: the place tells, not the target.
     */
    const edgeAt = (
      dom: HTMLElement,
      target: HTMLElement,
      y: number
    ): { page: number; edge: PageEdge } | null => {
      const host = target.closest<HTMLElement>('.rm-page-header, .rm-page-footer')
      const scale = dom.getBoundingClientRect().width / dom.offsetWidth || 1
      for (const [index, page] of pageEdges(dom).entries()) {
        for (const edge of EDGES) {
          const part = page[edge]
          if (!part) continue
          if (host) {
            if (part === host) return { page: index + 1, edge }
            continue
          }
          const { top, bottom } = part.getBoundingClientRect()
          const band = bandOf(box(), edge) * scale
          const from = edge === 'header' ? top : Math.min(top, bottom - band)
          const to = edge === 'header' ? Math.max(bottom, top + band) : bottom
          if (y >= from && y <= to) return { page: index + 1, edge }
        }
      }
      return null
    }

    let hadSome = false
    const draw = (view: EditorView): void => {
      if (view.isDestroyed || !box()?.enabled) return
      const hasSome = hasHeadersFooters(storage.settings)
      if (!hasSome && !hadSome) return
      hadSome = hasSome
      pages = readPages(view.dom as HTMLElement, new Set())
      paint(view.dom as HTMLElement)
      makeRoom(view)
    }

    let frame = 0
    const later = (view: EditorView): void => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => draw(view))
    }

    return [
      new Plugin({
        ...setting.plugin(editor, {
          initial,
          onChange: (settings) => {
            storage.settings = settings
            storage.onChange?.(settings)
          },
          onStart: (view) => {
            // A picture has its height once it is loaded.
            view.dom.addEventListener(
              'load',
              (event) => {
                if ((event.target as Element).closest?.('.edge-text')) later(view)
              },
              true
            )
            storage.refresh = () => !view.isDestroyed && paint(view.dom as HTMLElement)
            later(view)
          },
          onUpdate: (view) => {
            // The pages were made again: without a frame in which they are empty.
            const dom = view.dom as HTMLElement
            if (hadSome && !dom.querySelector('.edge-part')) paint(dom)
            later(view)
          },
          onEnd: () => {
            cancelAnimationFrame(frame)
            templates = new WeakMap()
          }
        }),
        props: {
          handleDOMEvents: {
            dblclick: (view, event) => {
              if (!view.editable) return false
              const target = event.target as HTMLElement
              // Its own controls (PageNumbersExtension).
              if (target.closest('.page-number')) return false
              const place = edgeAt(view.dom as HTMLElement, target, event.clientY)
              if (!place) return false
              event.preventDefault()
              event.stopPropagation()
              storage.onOpen?.(place.page, place.edge)
              return true
            }
          }
        }
      })
    ]
  }
})
