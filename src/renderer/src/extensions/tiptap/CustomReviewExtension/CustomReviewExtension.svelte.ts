/**
 * Tracked changes: the marks that hold them, the tracking of what is edited,
 * and how they look. `changes.ts` explains how they are stored.
 */
import { Node } from '@tiptap/core'
import type { Node as PMNode } from '@tiptap/pm/model'
import { Plugin, PluginKey, type Transaction } from '@tiptap/pm/state'
import { _$_wysiwygEditorsList } from '../../../stores/editor.store'
import { currentAuthor } from '../../../services/currentAuthor'
import { attachEditorModeBar } from '../EditorModeBar/mountEditorModeBar.svelte'
import { isUserEdit } from '../CustomDocumentRestrictionExtension/userEdit'
import { markType, type ChangeKind } from './changes'
import { changeExtensions } from './changeMarks'
import { trackingPlugin } from './trackingPlugin'
import { reviewLookPlugin, type ReviewFilter } from './reviewLook'

export interface ReviewOptions {
  toolbarHTMLContainerRoot: HTMLElement | null
}

export interface ReviewStorage {
  enabled: boolean
  /** The changes that are shown as such, on this screen only. */
  filter: ReviewFilter
  hideResolvedComments: boolean
}

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    review: {
      /** Turns the tracking of changes on or off. */
      setReviewMode: (enabled: boolean) => ReturnType
      setReviewFilter: (filter: ReviewFilter) => ReturnType
    }
  }
  interface Storage {
    review: ReviewStorage
  }
}

/** Documents from before had a node around each change: it becomes a mark. */
function upgrade(tr: Transaction): boolean {
  const found: { node: PMNode; pos: number }[] = []
  tr.doc.descendants((node, pos) => {
    if (node.type.name === 'review') found.push({ node, pos })
  })
  for (const { node, pos } of found.reverse()) {
    const kind: ChangeKind = node.attrs.mode === 'delete' ? 'delete' : 'insert'
    const type = markType(tr.doc.type.schema, kind)
    const mark = type?.create({
      id: node.attrs.id || crypto.randomUUID(),
      author: node.attrs.author || '',
      at: Number(node.attrs.timestamp) || Date.now()
    })
    const from = tr.mapping.map(pos)
    tr.replaceWith(from, from + node.nodeSize, node.content)
    if (mark && node.content.size) tr.addMark(from, from + node.content.size, mark)
  }
  return found.length > 0
}

export const CustomReviewExtension = Node.create<ReviewOptions, ReviewStorage>({
  name: 'review',
  group: 'inline',
  inline: true,
  content: 'inline*',

  addOptions() {
    return { toolbarHTMLContainerRoot: null }
  },

  addStorage() {
    return { enabled: false, filter: {}, hideResolvedComments: false }
  },

  addExtensions() {
    return changeExtensions
  },

  // Only read from the documents from before: nothing makes one any more.
  addAttributes() {
    const names = ['mode', 'author', 'id', 'color', 'timestamp']
    return Object.fromEntries(names.map((name) => [name, { default: null, rendered: false }]))
  },

  renderHTML() {
    return ['span', 0]
  },

  onCreate({ editor }) {
    const { tr } = editor.state
    if (upgrade(tr)) editor.view.dispatch(tr.setMeta('addToHistory', false))

    const root =
      this.options.toolbarHTMLContainerRoot ||
      _$_wysiwygEditorsList.getActiveEntry?.()?.editorHTMLContainerRoot
    if (root) attachEditorModeBar(editor, root, 'review')
  },

  addCommands() {
    return {
      setReviewMode:
        (enabled) =>
        ({ tr, dispatch }) => {
          this.storage.enabled = enabled
          dispatch?.(tr)
          return true
        },
      setReviewFilter:
        (filter) =>
        ({ tr, dispatch }) => {
          this.storage.filter = filter
          dispatch?.(tr.setMeta(reviewLookPlugin.key, true))
          return true
        }
    }
  },

  addProseMirrorPlugins() {
    return [
      trackingPlugin({ isOn: () => this.storage.enabled, getAuthor: () => currentAuthor() }),
      reviewLookPlugin(() => this.storage.filter, this.editor),
      new Plugin({
        key: new PluginKey('reviewUpgrade'),
        appendTransaction(transactions, _old, { tr }) {
          // What the user types is never one of these.
          const isLoaded = transactions.some((one) => one.docChanged && !isUserEdit(one))
          return isLoaded && upgrade(tr) ? tr.setMeta('addToHistory', false) : null
        }
      })
    ]
  }
})
