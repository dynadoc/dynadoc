// The keys of a block of code in the page, as in an editor for programmers.

import type { Editor, KeyboardShortcutCommand } from '@tiptap/core'
import { Selection, TextSelection } from '@tiptap/pm/state'

const INDENT = '  '

/** The lines the selection touches: where each one starts in its block. */
function touchedLines(text: string, from: number, to: number): number[] {
  const starts = [text.lastIndexOf('\n', from - 1) + 1]
  for (
    let at = text.indexOf('\n', starts[0]);
    at >= 0 && at < to;
    at = text.indexOf('\n', at + 1)
  ) {
    starts.push(at + 1)
  }
  return starts
}

export function codeBlockKeys(name: string): Record<string, KeyboardShortcutCommand> {
  const inCode =
    (run: (editor: Editor) => boolean): KeyboardShortcutCommand =>
    ({ editor }) => {
      const { $from, $to } = editor.state.selection
      return $from.parent.type.name === name && $from.sameParent($to) && run(editor)
    }

  const indent = (editor: Editor): boolean => {
    const { state, view } = editor
    const { $from, $to, from, empty } = state.selection
    const text = $from.parent.textContent
    const lines = touchedLines(text, $from.parentOffset, $to.parentOffset)
    const tr = state.tr
    if (empty || lines.length === 1) tr.insertText(INDENT, from, $to.pos)
    else for (const line of lines.reverse()) tr.insertText(INDENT, $from.start() + line)
    view.dispatch(tr.scrollIntoView())
    return true
  }

  const outdent = (editor: Editor): boolean => {
    const { state, view } = editor
    const { $from, $to } = state.selection
    const text = $from.parent.textContent
    const tr = state.tr
    for (const line of touchedLines(text, $from.parentOffset, $to.parentOffset).reverse()) {
      const spaces = /^(\t| {1,2})/.exec(text.slice(line))?.[0].length ?? 0
      if (spaces) tr.delete($from.start() + line, $from.start() + line + spaces)
    }
    view.dispatch(tr)
    return true
  }

  /** The new line starts below the first letter of the one before. */
  const newLine = (editor: Editor): boolean => {
    const { state, view } = editor
    const { $from, from, to } = state.selection
    const before = $from.parent.textContent.slice(0, $from.parentOffset)
    const line = before.slice(before.lastIndexOf('\n') + 1)
    const spaces = /^\s*/.exec(line)?.[0] ?? ''
    const deeper = /[{([:]\s*$/.test(line) ? INDENT : ''
    view.dispatch(state.tr.insertText(`\n${spaces}${deeper}`, from, to).scrollIntoView())
    return true
  }

  const selectCode = (editor: Editor): boolean => {
    const { state, view } = editor
    const { $from, from, to } = state.selection
    const start = $from.start()
    const end = $from.end()
    // Once more selects the whole document.
    if (start === end || (from === start && to === end)) return false
    view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, start, end)))
    return true
  }

  /** Down from the last line: there is always a place to write after the code. */
  const leaveBelow = (editor: Editor): boolean => {
    const { state, view } = editor
    const { $from, empty } = state.selection
    if (!empty || $from.parentOffset !== $from.parent.content.size) return false
    const after = $from.after()
    if (state.doc.nodeAt(after)) {
      view.dispatch(
        state.tr.setSelection(Selection.near(state.doc.resolve(after))).scrollIntoView()
      )
      return true
    }
    return editor.commands.exitCode()
  }

  return {
    Tab: inCode(indent),
    'Shift-Tab': inCode(outdent),
    Enter: inCode(newLine),
    'Mod-Enter': inCode((editor) => editor.commands.exitCode()),
    'Mod-a': inCode(selectCode),
    ArrowDown: inCode(leaveBelow),
    Backspace: inCode((editor) => {
      const { $from, empty } = editor.state.selection
      return empty && !$from.parent.content.size && editor.commands.clearNodes()
    })
  }
}
