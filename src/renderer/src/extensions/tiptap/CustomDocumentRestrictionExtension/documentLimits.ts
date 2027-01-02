import { get } from 'svelte/store'
import { _ } from 'svelte-i18n'
import toast from 'svelte-hot-french-toast'
import { _$_documentEditorsList } from '../../../stores/editor.store'
import { pageEdges } from '../CustomPaginationExtension/pageLayout'
import { CustomDocumentRestrictionExtension } from './CustomDocumentRestrictionExtension'
import { nodeCounts } from './stores/restriction.store'
import { documentRestrictionRulesLabels } from './utils/restriction.defaults'

// A kind that is gone from the document is 0, not its last count.
const NONE = Object.fromEntries(
  Object.keys(documentRestrictionRulesLabels)
    .filter((key) => key !== 'pages')
    .map((key) => [key, 0])
)

/** The pages are made after the text. */
const PAGES_DELAY_MS = 500

/** The limits of the document that holds this text, a translation included. */
export const documentLimits = (
  editorId: string
): ReturnType<typeof CustomDocumentRestrictionExtension.configure> => {
  let timer: ReturnType<typeof setTimeout> | undefined
  const countPages = (dom: HTMLElement): void => {
    const isPaginated = dom.matches('.rm-with-pagination:not([rm-pagination-disabled])')
    const pages = isPaginated ? pageEdges(dom).length : 0
    if (dom.isConnected) nodeCounts.updateEditor(editorId, () => ({ pages }))
  }
  return CustomDocumentRestrictionExtension.configure({
    getRules: () => {
      const rules = (
        _$_documentEditorsList.getItem(editorId) ?? _$_documentEditorsList.getActiveSync()
      )?.document?.config?.restrictionRules
      return rules?.onlyWarn ? null : rules
    },
    getPages: () => get(nodeCounts)[editorId]?.pages ?? 0,
    onCounts: (counts, dom) => {
      nodeCounts.updateEditor(editorId, () => ({ ...NONE, ...counts }))
      clearTimeout(timer)
      timer = setTimeout(() => countPages(dom), PAGES_DELAY_MS)
    },
    onRefused: (key, max) => {
      const label = get(_)(documentRestrictionRulesLabels[key] ?? key)
      // One message, however many keys are pressed.
      toast.error(get(_)('documentLimitReached', { values: { label, max } }), {
        id: 'document-limit',
        position: 'bottom-center'
      })
    },
    onClosed: () => {
      clearTimeout(timer)
      nodeCounts.removeEditor(editorId)
    }
  })
}
