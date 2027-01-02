/**
 * Cut, copy and paste in a text, from a button or a menu. They go through the
 * events of the editor, as the keys do: a table, a list, a variable or a comment
 * is copied the same way from everywhere.
 */
import type { Editor } from '@tiptap/core'
import { pasteEventOf, type ClipboardContent, type PasteMode } from './clipboardData'
import EditorCommonUtils from '../../utils/common.utils'

let asked: PasteMode | null = null
/** The mode a menu asked for, while it pastes. */
export const askedPasteMode = (): PasteMode | null => asked

const isMac = (): boolean => /mac/i.test(navigator.platform)

/** The protection of what is in the selection asks on the key: a menu has to ask too. */
function pressKey(editor: Editor, key: string): boolean {
  const mac = isMac()
  const event = new KeyboardEvent('keydown', { key, metaKey: mac, ctrlKey: !mac })
  return !!editor.view.someProp('handleKeyDown', (handle) => handle(editor.view, event))
}

function runOnSelection(editor: Editor, command: 'copy' | 'cut'): boolean {
  editor.view.focus()
  try {
    return document.execCommand(command)
  } catch {
    return false
  }
}

export async function copyFrom(editor: Editor): Promise<boolean> {
  if (editor.state.selection.empty) return false
  if (runOnSelection(editor, 'copy')) return true
  // The browser did not see a click: the same content, given to it directly.
  const { dom, text } = editor.view.serializeForClipboard(editor.state.selection.content())
  await EditorCommonUtils.copyToClipboard({ html: dom.innerHTML, text })
  return true
}

export async function cutFrom(editor: Editor): Promise<boolean> {
  if (editor.state.selection.empty || !editor.isEditable) return false
  if (pressKey(editor, 'x')) return true
  if (runOnSelection(editor, 'cut')) return true
  await copyFrom(editor)
  return editor.commands.deleteSelection()
}

/** Without a mode, the default one. */
export function pasteInto(
  editor: Editor,
  content: ClipboardContent,
  mode: PasteMode | null = null
): boolean {
  if (!editor.isEditable) return false
  const { html, text } = content
  if (!html && !text && !content.files?.length) return false
  const { view } = editor
  view.focus()
  asked = mode
  try {
    if (mode === 'text') {
      const page = new DOMParser().parseFromString(html ?? '', 'text/html')
      const plain = text || page.body.innerText
      return plain ? view.pasteText(plain, pasteEventOf({ text: plain })) : false
    }
    view.dom.dispatchEvent(pasteEventOf(content))
  } finally {
    asked = null
  }
  view.dispatch(view.state.tr.scrollIntoView())
  return true
}
