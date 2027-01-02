/**
 * The Format Painter, as in WPS: a click takes the look of the text, and the next
 * text that is selected gets it. A double click keeps it until Escape.
 */
import type { Editor } from '@tiptap/core'
import type { Mark } from '@tiptap/pm/model'
import { TextSelection } from '@tiptap/pm/state'

/** The look of a text: its letters, and its paragraph when all of it was taken. */
export interface TextLook {
  marks: Mark[]
  block?: { type: string; attrs: Record<string, unknown> }
}

/** Gives the look to what was just selected. Says whether there was something. */
type Paint = (target: Element) => boolean

const LOOK_MARKS = ['textStyle', 'highlight']
/** What says which paragraph it is, and not how it looks. */
const isIdentity = (name: string): boolean => /^(id|uuid|dataAttrs|class)$|uuid/i.test(name)

let _paint = $state.raw<Paint | null>(null)
let _isKept = $state(false)

export const isPainting = (): boolean => _paint !== null

export function takeLook(editor: Editor): TextLook {
  const { selection, doc } = editor.state
  const { $from: start, $to: end, empty } = selection
  let marks = empty ? (editor.state.storedMarks ?? start.marks()) : []
  if (!empty) {
    let isFound = false
    doc.nodesBetween(start.pos, end.pos, (node) => {
      if (isFound || !node.isText) return !isFound
      marks = node.marks
      isFound = true
      return false
    })
  }
  const block = start.parent
  const isWhole = empty || (start.parentOffset === 0 && end.pos >= start.end())
  return {
    marks: marks.filter(({ type }) => LOOK_MARKS.includes(type.name)),
    block:
      isWhole && ['paragraph', 'heading'].includes(block.type.name)
        ? {
            type: block.type.name,
            attrs: Object.fromEntries(
              Object.entries(block.attrs).filter(([name]) => !isIdentity(name))
            )
          }
        : undefined
  }
}

/** The word at the cursor: a click on a word paints it. */
function wordRange(editor: Editor): { from: number; to: number } | null {
  const { $from: start } = editor.state.selection
  if (!start.parent.isTextblock) return null
  // Anything that is not text counts as one letter, as it does in the document.
  const text = start.parent.textBetween(0, start.parent.content.size, ' ', ' ')
  const at = start.parentOffset
  const before = /[\p{L}\p{N}_'’-]*$/u.exec(text.slice(0, at))?.[0].length ?? 0
  const after = /^[\p{L}\p{N}_'’-]*/u.exec(text.slice(at))?.[0].length ?? 0
  return before + after ? { from: start.pos - before, to: start.pos + after } : null
}

/** `isAll`: the whole text, of an object that was clicked. */
export function giveLook(editor: Editor, look: TextLook, isAll = false): boolean {
  if (!editor.isEditable) return false
  const { state } = editor
  const { selection, schema } = state
  const word = selection.empty && !isAll ? wordRange(editor) : null
  if (selection.empty && !isAll && !word && !look.block) return false
  const taken = selection.ranges.map((range) => ({ from: range.$from.pos, to: range.$to.pos }))
  const ranges = isAll ? [{ from: 0, to: state.doc.content.size }] : word ? [word] : taken
  const tr = state.tr
  if (look.block) {
    const { type, attrs } = look.block
    for (const { from, to } of ranges) {
      state.doc.nodesBetween(from, to, (node, pos) => {
        if (!['paragraph', 'heading'].includes(node.type.name)) return
        const next = schema.nodes[type] ?? node.type
        // Inside a list or a cell, a heading may not be allowed.
        const place = state.doc.resolve(pos)
        const index = place.index()
        const fits = place.parent.canReplaceWith(index, index + 1, next)
        tr.setNodeMarkup(pos, fits ? next : node.type, { ...node.attrs, ...attrs })
      })
    }
  }
  for (const { from, to } of ranges) {
    if (from === to) continue
    for (const name of LOOK_MARKS)
      if (schema.marks[name]) tr.removeMark(from, to, schema.marks[name])
    for (const mark of look.marks)
      tr.addMark(from, to, schema.marks[mark.type.name].create(mark.attrs))
  }
  if (word) tr.setSelection(TextSelection.create(tr.doc, word.to))
  if (!tr.docChanged) return true
  editor.view.dispatch(tr)
  return true
}

export function stopPainting(): void {
  _paint = null
  _isKept = false
  document.documentElement.classList.remove('is-format-painting')
  window.removeEventListener('mouseup', onMouseup, true)
  window.removeEventListener('keydown', onKeydown, true)
}

/** Painting goes on after each text, until Escape. */
export const keepPainting = (): void => {
  if (_paint) _isKept = true
}

export function startPainting(paint: Paint): void {
  stopPainting()
  _paint = paint
  document.documentElement.classList.add('is-format-painting')
  window.addEventListener('mouseup', onMouseup, true)
  window.addEventListener('keydown', onKeydown, true)
}

function onMouseup(event: MouseEvent): void {
  const target = event.target
  if (event.button || !(target instanceof Element)) return
  // Not the tools: only what can be painted.
  if (!target.closest('.ProseMirror, .fortune-sheet-overlay, .konvajs-content')) return
  // The editor knows the new selection once the event is over.
  setTimeout(() => {
    if (_paint?.(target) && !_isKept) stopPainting()
  }, 30)
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key !== 'Escape') return
  event.preventDefault()
  event.stopPropagation()
  stopPainting()
}
