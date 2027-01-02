/** Applies what "Restrict editing" allows: nothing, comments, or tracked changes. */
import { Extension } from '@tiptap/core'
import { Plugin, PluginKey, type Transaction } from '@tiptap/pm/state'
import { AddMarkStep, RemoveMarkStep } from '@tiptap/pm/transform'
import { isUserEdit } from '../CustomDocumentRestrictionExtension/CustomDocumentRestrictionExtension'
import type { EditingMode } from './editRestriction'

export interface EditRestrictionOptions {
  /** What is allowed in the document now. It changes while it is open. */
  getMode: () => EditingMode
  /** An edit was refused. */
  onRefused: (mode: EditingMode) => void
}

/** Written when the review of changes is settled, which tracked editing does not allow. */
export const REVIEW_DECISION = 'reviewDecision'

const isCommentOnly = (tr: Transaction): boolean =>
  tr.steps.every(
    (step) =>
      (step instanceof AddMarkStep || step instanceof RemoveMarkStep) &&
      step.mark.type.name === 'wordComment'
  )

export const CustomEditRestrictionExtension = Extension.create<EditRestrictionOptions>({
  name: 'editRestriction',

  addOptions() {
    return { getMode: () => 'free' as const, onRefused: () => {} }
  },

  addProseMirrorPlugins() {
    const { getMode, onRefused } = this.options
    const { storage } = this.editor

    return [
      new Plugin({
        key: new PluginKey('editRestriction'),
        filterTransaction(tr) {
          const mode = getMode()
          if (mode === 'free') return true
          const review = (storage as unknown as { review?: { enabled: boolean } }).review
          if (mode === 'suggest' && review) review.enabled = true
          if (!isUserEdit(tr)) return true
          const isAllowed =
            mode === 'suggest'
              ? !tr.getMeta(REVIEW_DECISION)
              : mode === 'comments' && isCommentOnly(tr)
          if (!isAllowed) onRefused(mode)
          return isAllowed
        }
      })
    ]
  }
})
