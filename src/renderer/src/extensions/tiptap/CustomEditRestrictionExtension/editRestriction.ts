/**
 * "Restrict editing", in the settings of the document.
 *
 * It guides the people who write in dynadoc. It does not encrypt anything, and
 * the pane says so.
 */
import { get } from 'svelte/store'
import { _ } from 'svelte-i18n'
import toast from 'svelte-hot-french-toast'
import type { DocumentModel } from '../../../models/Document'
import { _$_documentEditorsList } from '../../../stores/editor.store'
import { openTexts, sealTexts } from '../CustomSecuredContentExtension/securedCrypto'
import { CustomEditRestrictionExtension } from './CustomEditRestrictionExtension'

export type EditingMode = 'free' | 'suggest' | 'comments' | 'read'

export interface EditingRule {
  mode: EditingMode
  /** A word sealed with the password that lifts the rule. */
  seal?: string
}

/** What the rule lets people do, for the pane and the mode bar. */
export const EDITING_MODES: { id: EditingMode; label: string; note: string; icon: string }[] = [
  {
    id: 'free',
    label: 'Everything',
    note: 'Anyone who can open it can edit.',
    icon: 'ph-pencil-simple'
  },
  {
    id: 'suggest',
    label: 'Suggestions only',
    note: 'Every change is tracked, for you to accept.',
    icon: 'ph-chat-centered-text'
  },
  {
    id: 'comments',
    label: 'Comments only',
    note: 'The text stays as it is.',
    icon: 'ph-chat-circle'
  },
  { id: 'read', label: 'Reading only', note: 'Nothing can be changed.', icon: 'ph-eye' }
]

const WORD = 'dynadoc'

export const editingRule = (document: DocumentModel | null | undefined): EditingRule =>
  document?.config?.security?.editing ?? { mode: 'free' }

function save(editorId: string, editing: EditingRule): void {
  _$_documentEditorsList.updateDocumentConfig(editorId, (doc) => {
    doc.config.security = { ...doc.config.security, editing }
  })
}

/** Returns false when the rule has another password. */
export async function setEditingRule(
  editorId: string,
  mode: EditingMode,
  passwords: { current?: string; next?: string } = {}
): Promise<boolean> {
  const rule = editingRule(_$_documentEditorsList.getItem(editorId)?.document)
  if (rule.seal) {
    const [word] = await openTexts([rule.seal], passwords.current ?? '')
    if (word !== WORD) return false
  }
  if (mode === 'free' || !passwords.next) save(editorId, { mode })
  else save(editorId, { mode, seal: (await sealTexts([WORD], passwords.next))[0] })
  return true
}

/** The rule of the document that holds this text, a translation included. */
export const editRestriction = (
  editorId: string
): ReturnType<typeof CustomEditRestrictionExtension.configure> =>
  CustomEditRestrictionExtension.configure({
    getMode: () =>
      editingRule(
        (_$_documentEditorsList.getItem(editorId) ?? _$_documentEditorsList.getActiveSync())
          ?.document
      ).mode,
    onRefused: (mode, isDecision) => {
      toast.error(
        get(_)(
          mode === 'comments'
            ? 'Only comments can be added to this document.'
            : mode !== 'suggest'
              ? 'Editing is restricted in this document.'
              : isDecision
                ? 'Only the person who restricted editing can settle changes.'
                : 'This edit cannot be tracked, so it is not allowed here.'
        ),
        { id: 'edit-restriction', position: 'bottom-center' }
      )
    }
  })
