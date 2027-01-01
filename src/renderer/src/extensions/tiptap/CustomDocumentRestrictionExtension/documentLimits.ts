import { get } from 'svelte/store'
import { _ } from 'svelte-i18n'
import toast from 'svelte-hot-french-toast'
import { _$_documentEditorsList } from '../../../stores/editor.store'
import { CustomDocumentRestrictionExtension } from './CustomDocumentRestrictionExtension'
import { nodeCounts } from './stores/restriction.store'
import { documentRestrictionRulesLabels } from './utils/restriction.defaults'

// A kind that is gone from the document is 0, not its last count.
const NONE = Object.fromEntries(Object.keys(documentRestrictionRulesLabels).map((key) => [key, 0]))

/** The limits of the document that holds this text, a translation included. */
export const documentLimits = (
  editorId: string
): ReturnType<typeof CustomDocumentRestrictionExtension.configure> =>
  CustomDocumentRestrictionExtension.configure({
    getRules: () =>
      (_$_documentEditorsList.getItem(editorId) ?? _$_documentEditorsList.getActiveSync())?.document
        ?.config?.restrictionRules,
    onCounts: (counts) => nodeCounts.updateEditor(editorId, () => ({ ...NONE, ...counts })),
    onRefused: (key, max) => {
      const label = get(_)(documentRestrictionRulesLabels[key] ?? key)
      // One message, however many keys are pressed.
      toast.error(get(_)('documentLimitReached', { values: { label, max } }), {
        id: 'document-limit',
        position: 'bottom-center'
      })
    },
    onClosed: () => nodeCounts.removeEditor(editorId)
  })
