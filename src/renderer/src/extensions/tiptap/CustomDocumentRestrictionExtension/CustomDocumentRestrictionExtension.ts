import { Extension } from '@tiptap/core'
import { Plugin, PluginKey, type Transaction } from '@tiptap/pm/state'
import { ySyncPluginKey } from '@tiptap/y-tiptap'
import { countContent, type ContentCounts } from './utils/countContent'

export type LimitRules = Record<string, { min?: number; max?: number | null } | unknown>

export interface DocumentRestrictionOptions {
  /** The limits of the document now. They change while it is open. */
  getRules: () => LimitRules | null | undefined
  /** The counts, a moment after the last change. */
  onCounts: (counts: ContentCounts, dom: HTMLElement) => void
  /** How many pages there are now: known once the text is on the screen. */
  getPages: () => number
  /** An edit was refused: it would go over the maximum of `key`. */
  onRefused: (key: string, max: number) => void
  onClosed: () => void
}

const COUNT_DELAY_MS = 300

/** The maximum of a rule, or null without one. JSON stores "no limit" as null. */
export function maximumOf(rule: unknown): number | null {
  const max = (rule as { max?: unknown } | null | undefined)?.max
  return typeof max === 'number' && Number.isFinite(max) ? max : null
}

/**
 * Only what the user adds is refused. Loading a document, another person's
 * edit, undo, and what the editor does by itself must always go through: this
 * copy would no longer be the same as the file or as theirs.
 */
export function isUserEdit(tr: Transaction): boolean {
  return (
    tr.docChanged &&
    tr.getMeta(ySyncPluginKey) === undefined &&
    tr.getMeta('history$') === undefined &&
    tr.getMeta('preventUpdate') === undefined &&
    tr.getMeta('appendedTransaction') === undefined &&
    tr.getMeta('addToHistory') !== false
  )
}

/** Applies the maximums of the "Document limits" pane, and counts for it. */
export const CustomDocumentRestrictionExtension = Extension.create<DocumentRestrictionOptions>({
  name: 'nodeLimit',

  addOptions() {
    return {
      getRules: () => null,
      onCounts: () => {},
      getPages: () => 0,
      onRefused: () => {},
      onClosed: () => {}
    }
  },

  addProseMirrorPlugins() {
    const { getRules, getPages, onCounts, onRefused, onClosed } = this.options

    return [
      new Plugin({
        key: new PluginKey('nodeLimit'),

        filterTransaction(tr, state) {
          if (!isUserEdit(tr)) return true
          const limits = Object.entries(getRules() ?? {}).flatMap(([key, rule]) => {
            const max = maximumOf(rule)
            return max === null ? [] : [{ key, max }]
          })
          if (!limits.length) return true

          const before = countContent(state.doc)
          const after = countContent(tr.doc)
          // A document already over a limit can still be edited and made shorter.
          const passed = limits.find(
            ({ key, max }) => (after[key] ?? 0) > max && (after[key] ?? 0) > (before[key] ?? 0)
          )
          // A page too many is seen after it is there: then nothing more is added.
          const pages = limits.find(({ key }) => key === 'pages')
          if (
            !passed &&
            pages &&
            getPages() > pages.max &&
            ((after.characters ?? 0) > (before.characters ?? 0) ||
              (after.nodeCount ?? 0) > (before.nodeCount ?? 0))
          ) {
            onRefused(pages.key, pages.max)
            return false
          }
          if (!passed) return true
          onRefused(passed.key, passed.max)
          return false
        },

        view(view) {
          let timer: ReturnType<typeof setTimeout> | undefined
          const countSoon = (): void => {
            clearTimeout(timer)
            timer = setTimeout(
              () => onCounts(countContent(view.state.doc), view.dom),
              COUNT_DELAY_MS
            )
          }
          countSoon()
          return {
            update: (_view, previous) => {
              if (previous.doc !== view.state.doc) countSoon()
            },
            destroy: () => {
              clearTimeout(timer)
              onClosed()
            }
          }
        }
      })
    ]
  }
})
