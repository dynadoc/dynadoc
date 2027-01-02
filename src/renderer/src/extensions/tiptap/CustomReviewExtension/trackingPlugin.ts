/** Tracks what the person here edits, while "Track changes" is on. */
import { Fragment, Slice, type Node as PMNode } from '@tiptap/pm/model'
import { Plugin, PluginKey, type EditorState, type Transaction } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import { isUserEdit } from '../CustomDocumentRestrictionExtension/userEdit'
import { markType, REVIEW_DECISION, type BlockChange } from './changes'
import { track, type Edit } from './tracking'

export interface TrackingOptions {
  isOn: () => boolean
  getAuthor: () => string
}

export const trackingKey = new PluginKey('trackChanges')
/** Written on what comes from the tracking itself. */
const TRACKED = 'trackedChange'

/** What is copied goes as it will be: the deleted text stays here, the rest is plain. */
function asFinal(fragment: Fragment): Fragment {
  const nodes: PMNode[] = []
  fragment.forEach((node) => {
    const { schema } = node.type
    const deletion = markType(schema, 'delete')
    if (deletion?.isInSet(node.marks)) return
    const change = node.attrs.change as BlockChange | null
    if (change?.kind === 'delete' && !node.isTextblock) return
    const marks = node.marks.filter(
      ({ type }) => !(['insert', 'format'] as const).some((kind) => markType(schema, kind) === type)
    )
    if (node.isText) {
      nodes.push(node.mark(marks))
      return
    }
    const attrs = change ? { ...node.attrs, change: null } : node.attrs
    nodes.push(node.type.create(attrs, asFinal(node.content), marks))
  })
  return Fragment.from(nodes)
}

export function trackingPlugin({ isOn, getAuthor }: TrackingOptions): Plugin {
  let view: EditorView | null = null
  let isForward = false
  // A word being composed (Japanese, accents) is tracked when it is finished:
  // changing the text around it would end the composition.
  let waiting: { before: EditorState; edits: Edit[] } | null = null

  return new Plugin({
    key: trackingKey,
    view(editorView) {
      view = editorView
      return { destroy: () => void (view = null) }
    },

    appendTransaction(transactions, oldState, newState) {
      if (transactions.some((tr) => tr.getMeta(TRACKED))) return null
      const edits = transactions
        .filter((tr) => tr.docChanged)
        .map((tr) => ({
          tr: tr as Transaction,
          isTracked: isOn() && isUserEdit(tr) && !tr.getMeta(REVIEW_DECISION)
        }))
      if (waiting) waiting.edits.push(...edits)
      else if (edits.some((edit) => edit.isTracked)) waiting = { before: oldState, edits }
      if (!waiting || view?.composing) return null

      const { before } = waiting
      const tr = track({
        before,
        edits: waiting.edits,
        after: newState,
        author: getAuthor(),
        now: Date.now(),
        newId: () => crypto.randomUUID(),
        isForward
      })
      waiting = null
      isForward = false
      // The text comes back, so there is nothing to warn about.
      return tr?.setMeta(TRACKED, true).setMeta('bypassWarning', true) ?? null
    },

    props: {
      handleKeyDown(_view, event) {
        isForward = event.key === 'Delete'
        return false
      },
      handleDOMEvents: {
        compositionend(editorView) {
          // After the editor has read the last of the composed text.
          setTimeout(() => {
            if (waiting && view === editorView && !view.composing) view.dispatch(view.state.tr)
          }, 80)
          return false
        }
      },
      transformPasted(slice) {
        const content = asFinal(slice.content)
        const most = Slice.maxOpen(content)
        return new Slice(
          content,
          Math.min(slice.openStart, most.openStart),
          Math.min(slice.openEnd, most.openEnd)
        )
      }
    }
  })
}
