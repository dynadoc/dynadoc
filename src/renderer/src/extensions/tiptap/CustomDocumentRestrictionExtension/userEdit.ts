import type { Transaction } from '@tiptap/pm/state'
import { ySyncPluginKey } from '@tiptap/y-tiptap'

/**
 * Only what the user does is refused, or tracked. Loading a document, another person's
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
