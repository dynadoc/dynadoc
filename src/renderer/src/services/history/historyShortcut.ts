// Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z and Ctrl/Cmd+Y for the title bar's history.
//
// The title bar listens for these keys on `window` so that the canvases
// (Design, slides), which have no keymap of their own, get undo and redo from
// the keyboard. A text editor already handles them: the Tiptap Collaboration
// extension binds Mod-z, Shift-Mod-z and Mod-y, runs the command on keydown and
// prevents the default, but lets the event bubble. Acting on that event again
// at `window` undid or redid a second step for a single keystroke.
//
// No Svelte, store or DOM import here: the matching logic is plain so the
// smoke test can load this file on its own.

export type HistoryShortcutAction = 'undo' | 'redo'

type TargetLike = {
  tagName?: string
  /** Of an <input>: "text", "checkbox"… */
  type?: string
  isContentEditable?: boolean
  closest?: (selector: string) => unknown
} | null

type KeyLike = {
  key?: string
  ctrlKey?: boolean
  metaKey?: boolean
  shiftKey?: boolean
  defaultPrevented?: boolean
  isComposing?: boolean
  target?: unknown
}

// Inputs without text in them. They have no undo of their own, and they keep the
// focus after a click: Ctrl+Z after ticking a box of the ribbon is meant for what
// the box changed in the document.
const INPUTS_WITHOUT_TEXT = new Set([
  'button',
  'checkbox',
  'color',
  'file',
  'image',
  'radio',
  'range',
  'reset',
  'submit'
])

/**
 * True when the key belongs to a native text field (an input, a textarea, or
 * an editable element that is not a ProseMirror editor), whose own undo must
 * not be replaced by the document's.
 */
function isNativeTextTarget(target: TargetLike): boolean {
  if (!target) return false
  const tag = String(target.tagName || '').toUpperCase()
  if (tag === 'TEXTAREA') return true
  if (tag === 'INPUT') return !INPUTS_WITHOUT_TEXT.has(String(target.type || '').toLowerCase())
  if (!target.isContentEditable) return false
  return !target.closest?.('.ProseMirror')
}

/**
 * Which history action a keydown that reached `window` asks for, or null.
 *
 * Null when something before us already handled the key (`defaultPrevented`,
 * set by the editor's keymap), during IME composition, and in native text
 * fields.
 */
export function matchHistoryShortcut(event: KeyLike): HistoryShortcutAction | null {
  if (!event || !(event.ctrlKey || event.metaKey)) return null
  if (event.defaultPrevented || event.isComposing) return null
  const key = String(event.key || '').toLowerCase()
  let action: HistoryShortcutAction | null = null
  if (key === 'z') action = event.shiftKey ? 'redo' : 'undo'
  else if (key === 'y') action = 'redo'
  if (!action) return null
  if (isNativeTextTarget((event.target as TargetLike) ?? null)) return null
  return action
}
