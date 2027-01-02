/** What the ribbon and the menus do with variables, protection, visibility and limits. */
import { get } from 'svelte/store'
import { _ } from 'svelte-i18n'
import toast from 'svelte-hot-french-toast'
import type { Editor } from '@tiptap/core'
import { _$_wysiwygEditorsList } from '../stores/editor.store'
import { _$_isReaderPreview, _$_protectionTab } from '../stores/documentView.store'
import { toggleCoveredPopover } from '../extensions/tiptap/coveredText/popover'
import ConditionPopover from '../extensions/tiptap/CustomConditionExtension/components/ConditionPopover.svelte'
import NotePopover from '../extensions/tiptap/CustomProgrammingStyleCommentExtension/components/NotePopover.svelte'
import type { NoteKind } from '../extensions/tiptap/CustomProgrammingStyleCommentExtension/noteKinds'
import {
  listProtected,
  lockAgain,
  needsPassword,
  openedText,
  protectText,
  unprotect,
  type ShieldMethod
} from '../extensions/tiptap/CustomSecuredContentExtension/securedContent'
import { currentAuthor } from './currentAuthor'
import { openPane } from './view/documentView'

/** The text being written: a text box of a slide has its own. */
const textEditor = (): Editor | null =>
  (_$_wysiwygEditorsList.getDisplayedEntry()?.editor as Editor) ?? null

const t = (key: string): string => get(_)(key)
const say = (key: string): void => void toast.error(t(key), { id: 'content-tool' })

export const hasText = (): boolean => {
  const editor = textEditor()
  return Boolean(editor?.isEditable && !editor.state.selection.empty)
}

export function openProtection(tab: 'text' | 'document' = 'text'): void {
  _$_protectionTab.set(tab)
  openPane('protectionPane')
}

/** Covers the selection at once, without a password. */
export async function coverSelection(look: ShieldMethod): Promise<void> {
  const editor = textEditor()
  if (!editor) return
  const scope = editor.state.selection.empty ? 'word' : 'selection'
  const { done } = await protectText(editor, { look, scope, author: currentAuthor() })
  if (!done) say('There is no text to protect here.')
}

/** The protected text that is selected, or next to the cursor. */
function protectedHere(editor: Editor): number | null {
  const { from, to } = editor.state.selection
  const entry = listProtected(editor).find(
    ({ pos, node }) => pos + node.nodeSize >= from && pos <= to
  )
  return entry?.pos ?? null
}

export const isOnProtected = (): boolean => {
  const editor = textEditor()
  return Boolean(editor && protectedHere(editor) !== null)
}

export function removeProtection(): void {
  const editor = textEditor()
  const pos = editor && protectedHere(editor)
  if (!editor || pos === null) return
  const node = editor.state.doc.nodeAt(pos)
  if (node && needsPassword(node) && !openedText(editor, node)) {
    // It asks for the password first.
    ;(editor.view.nodeDOM(pos) as HTMLElement | null)?.click()
    return
  }
  unprotect(editor, pos)
}

export function coverAllAgain(): void {
  const editor = textEditor()
  if (editor) lockAgain(editor)
}

export function hideSelection(): void {
  const editor = textEditor()
  if (!editor?.chain().focus().toggleProgrammingStyleComment().run()) {
    say('Select the text to hide.')
  }
}

export function addNote(kind: NoteKind): void {
  const editor = textEditor()
  if (!editor?.isEditable) return
  const pos = editor.state.selection.to
  if (!editor.chain().focus().addAuthorNote(kind).run()) return
  requestAnimationFrame(() => {
    const dom = editor.view.nodeDOM(pos) as HTMLElement | null
    if (dom) toggleCoveredPopover(NotePopover, dom, { editor, getPos: () => pos })
  })
}

/** Asks when the selection is shown. */
export function askCondition(): void {
  const editor = textEditor()
  if (!editor || editor.state.selection.empty) {
    say('Select the text to show on a condition.')
    return
  }
  const { node } = editor.view.domAtPos(editor.state.selection.from)
  const anchor = node instanceof HTMLElement ? node : node.parentElement
  if (anchor) toggleCoveredPopover(ConditionPopover, anchor, { editor })
}

export const toggleReaderPreview = (): void => _$_isReaderPreview.update((on) => !on)
