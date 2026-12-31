/**
 * Draws the page numbers in the header and the footer of the pages, and keeps
 * their settings: in the state of the editor, so that undo follows, in the Yjs
 * document for the editors of other people, and through `onChange` in the file.
 */
import { Extension, type Editor } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import { closeHistory } from '@tiptap/pm/history'
import { ySyncPluginKey } from '@tiptap/y-tiptap'
import type { Map as YMap } from 'yjs'
import { fitPageBreaks, pageEdges, pageFinder, readPages } from './pageLayout'
import {
  labelPages,
  NO_PAGE_NUMBERS,
  pageNumberText,
  readPageNumbers,
  sideOf,
  type PageEdge,
  type PageInfo,
  type PageLabel,
  type PageNumberLook,
  type PageNumbers
} from './pageNumbers'
import { PageNumbersStep } from './pageNumbersStep'

export interface PageNumbersStorage {
  numbers: PageNumbers
  /** Of the last layout. */
  pages: PageInfo[]
  labels: PageLabel[]
  onChange: ((numbers: PageNumbers) => void) | null
  /** A number, or the place of one, was double-clicked. */
  onOpen: ((page: number, edge: PageEdge) => void) | null
}

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    pageNumbers: { setPageNumbers: (numbers: PageNumbers) => ReturnType }
  }
  interface Storage {
    pageNumbers: PageNumbersStorage
  }
}

const EDGES: PageEdge[] = ['header', 'footer']
const MAP_NAME = 'pageSettings'
const ENTRY = 'pageNumbers'
/** Marks what this editor writes in the Yjs document, and what it reads from there. */
const OWN = 'page-numbers'
const pluginKey = new PluginKey<PageNumbers>('pageNumbers')

const sharedMap = (editor: Editor): YMap<unknown> | null =>
  ySyncPluginKey.getState(editor.state)?.doc?.getMap(MAP_NAME) ?? null

function styleOf(look: PageNumberLook, page: number): string {
  return [
    `text-align:${sideOf(look.align, page)}`,
    look.font && `font-family:${look.font}`,
    look.size && `font-size:${look.size}pt`,
    look.color && `color:${look.color}`,
    look.bold && 'font-weight:700',
    look.italic && 'font-style:italic'
  ]
    .filter(Boolean)
    .join(';')
}

/** Puts the labels in the pages. */
function paint(dom: HTMLElement, labels: PageLabel[]): void {
  const edges = pageEdges(dom)
  labels.forEach((label, index) => {
    for (const edge of EDGES) {
      const host = edges[index]?.[edge]
      if (!host) continue
      const old = host.querySelector<HTMLElement>(':scope > .page-number')
      const shown = label[edge]
      if (!shown) {
        old?.remove()
        continue
      }
      const line = old ?? document.createElement('div')
      if (!old) {
        line.className = 'page-number'
        line.append(document.createElement('span'))
        host.append(line)
      }
      const style = styleOf(shown.look, index + 1)
      if (line.dataset.look !== style) {
        line.dataset.look = style
        line.style.cssText = style
      }
      const text = line.firstElementChild!
      if (text.textContent !== shown.text) text.textContent = shown.text
    }
  })
}

/** Writes the numbers that are in the text. */
function paintFields(dom: HTMLElement, labels: PageLabel[]): void {
  const fields = dom.querySelectorAll<HTMLElement>('[data-page-field]')
  if (!fields.length) return
  const pageAt = pageFinder(dom)
  for (const field of fields) {
    const page = pageAt(field.getBoundingClientRect().top + 1)
    const value =
      field.dataset.pageField === 'pages' ? labels.length : (labels[page - 1]?.value ?? 1)
    const look: PageNumberLook = { align: 'left', format: field.dataset.format ?? 'decimal' }
    const text = pageNumberText(look, value, labels.length)
    if (field.textContent !== text) field.textContent = text
  }
}

/** The pages were drawn again, without their numbers. */
const hasLostNumbers = (dom: HTMLElement, labels: PageLabel[]): boolean =>
  labels.some(({ header, footer }) => header || footer) && !dom.querySelector('.page-number')

export const PageNumbersExtension = Extension.create<
  { initial: PageNumbers | null },
  PageNumbersStorage
>({
  name: 'pageNumbers',

  addOptions: () => ({ initial: null }),

  addStorage() {
    return {
      numbers: this.options.initial ? readPageNumbers(this.options.initial) : NO_PAGE_NUMBERS,
      pages: [],
      labels: [],
      onChange: null,
      onOpen: null
    }
  },

  addCommands() {
    return {
      setPageNumbers:
        (numbers) =>
        ({ editor, tr, dispatch }) => {
          if (!editor.isEditable) return false
          // Undone on its own, not with the last word typed.
          if (dispatch) closeHistory(tr.step(new PageNumbersStep(this.storage.numbers, numbers)))
          return true
        }
    }
  },

  addProseMirrorPlugins() {
    const { editor, storage, options } = this
    const initial = options.initial ? readPageNumbers(options.initial) : NO_PAGE_NUMBERS
    storage.numbers = initial

    const draw = (view: EditorView): void => {
      if (view.isDestroyed || !editor.storage.PaginationPlus?.enabled) return
      const dom = view.dom as HTMLElement
      // A break that grew moves the text: the pages are counted again.
      if (fitPageBreaks(dom)) view.dispatch(view.state.tr.setMeta('addToHistory', false))

      const levels = new Set(
        storage.numbers.looks.flatMap(({ look }) => (look?.chapter ? [look.chapter.level] : []))
      )
      storage.pages = readPages(dom, levels)
      storage.labels = labelPages(storage.numbers, storage.pages)
      paint(dom, storage.labels)
      paintFields(dom, storage.labels)
    }

    return [
      new Plugin({
        key: pluginKey,
        state: {
          init: () => initial,
          apply: (tr, numbers) =>
            tr.steps.reduce(
              (last, step) => (step instanceof PageNumbersStep ? step.after : last),
              numbers
            )
        },
        view: (view) => {
          let frame = 0
          const later = (): void => {
            cancelAnimationFrame(frame)
            frame = requestAnimationFrame(() => draw(view))
          }

          const map = sharedMap(editor)
          const read = (_event?: unknown, transaction?: { origin: unknown }): void => {
            if (!map?.has(ENTRY) || transaction?.origin === OWN || view.isDestroyed) return
            const step = new PageNumbersStep(storage.numbers, readPageNumbers(map.get(ENTRY)))
            view.dispatch(view.state.tr.step(step).setMeta('addToHistory', false))
          }
          map?.observe(read)
          // Not while the view is being made.
          queueMicrotask(read)
          later()

          return {
            update: (_view, before) => {
              const dom = view.dom as HTMLElement
              const numbers = pluginKey.getState(view.state)!
              if (numbers !== pluginKey.getState(before)) {
                storage.numbers = numbers
                if (map && JSON.stringify(map.get(ENTRY)) !== JSON.stringify(numbers)) {
                  map.doc?.transact(() => map.set(ENTRY, numbers), OWN)
                }
                storage.onChange?.(numbers)
              }
              if (hasLostNumbers(dom, storage.labels)) paint(dom, storage.labels)
              later()
            },
            destroy: () => {
              cancelAnimationFrame(frame)
              map?.unobserve(read)
            }
          }
        },
        props: {
          handleDOMEvents: {
            dblclick: (view, event) => {
              if (!view.editable) return false
              const host = (event.target as HTMLElement).closest<HTMLElement>(
                '.rm-page-header, .rm-page-footer'
              )
              if (!host?.querySelector(':scope > .page-number')) return false
              const edge: PageEdge = host.matches('.rm-page-footer') ? 'footer' : 'header'
              const page = pageEdges(view.dom as HTMLElement).findIndex(
                (edges) => edges[edge] === host
              )
              if (page < 0) return false
              event.preventDefault()
              event.stopPropagation()
              storage.onOpen?.(page + 1, edge)
              return true
            }
          }
        }
      })
    ]
  }
})
