import type { Editor } from '@tiptap/core'
import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { addSheets, hasPages, pageStarts } from './printPages'

const OUTSIDE_SELECTION = 'print-outside-selection'
const SELECTION_ONLY = 'print-selection-only'
const WATERMARK = 'print-watermark'

export interface PrintSetup {
  selectionOnly?: boolean
  /** On a sheet of another size than the page, the text flows on its own. */
  isPageSize?: boolean
  watermarkText?: string
  watermarkOpacity?: number
}

/** Marks what is not selected: whole blocks, and the ends of the partly selected ones. */
function outsideSelection(editor: Editor): DecorationSet {
  const { doc, selection } = editor.state
  const ranges = selection.ranges.map(({ $from, $to }) => ({ from: $from.pos, to: $to.pos }))
  const touches = (from: number, to: number): boolean =>
    ranges.some((r) => r.from < to && r.to > from)
  const attributes = { class: OUTSIDE_SELECTION }
  const marks: Decoration[] = []

  const visit = (node: ProseMirrorNode, pos: number): boolean => {
    const end = pos + node.nodeSize
    if (node.isText) {
      let start = pos
      for (const range of ranges.filter((r) => r.from < end && r.to > pos)) {
        if (range.from > start) marks.push(Decoration.inline(start, range.from, attributes))
        start = Math.max(start, range.to)
      }
      if (start < end) marks.push(Decoration.inline(start, end, attributes))
      return false
    }
    // Without one of its cells, a row would move the others to the wrong column.
    const isCell = ['cell', 'header_cell'].includes(node.type.spec.tableRole)
    if (touches(pos, end) || isCell) return true
    marks.push(Decoration.node(pos, end, attributes))
    return false
  }
  doc.descendants(visit)
  return DecorationSet.create(doc, marks)
}

function addWatermark(text: string, opacity = 0.15): HTMLElement {
  const mark = document.createElement('div')
  mark.className = WATERMARK
  mark.setAttribute('aria-hidden', 'true')
  mark.style.setProperty('--print-watermark-opacity', String(opacity))
  // A long text is made smaller, to stay on the page.
  mark.style.setProperty('--print-watermark-size', `${Math.min(12, 110 / text.length)}vw`)
  mark.append(text)
  document.body.append(mark)
  return mark
}

/**
 * Sets the live document up for one print. Nothing changes on the screen: the
 * rules of these classes are print rules (see main.css). Returns the way back,
 * and whether the sheets are the pages of the screen, which have their margins.
 */
export function setUpPrint(
  editor: Editor,
  setup: PrintSetup
): { restore: () => void; isPaged: boolean } {
  const root = document.documentElement
  const { view } = editor
  const hasSelection = Boolean(setup.selectionOnly && !editor.state.selection.empty)
  const isPaged = Boolean(setup.isPageSize && !hasSelection && hasPages(editor))
  const { decorations } = view.props
  let removeSheets: (() => void) | undefined
  if (hasSelection) {
    const outside = outsideSelection(editor)
    root.classList.add(SELECTION_ONLY)
    view.setProps({ decorations: () => outside })
  } else if (isPaged) {
    const starts = DecorationSet.create(editor.state.doc, pageStarts(editor))
    removeSheets = addSheets(editor)
    view.setProps({ decorations: () => starts })
  }
  const watermark = setup.watermarkText
    ? addWatermark(setup.watermarkText, setup.watermarkOpacity)
    : null
  const restore = (): void => {
    watermark?.remove()
    removeSheets?.()
    root.classList.remove(SELECTION_ONLY)
    if ((hasSelection || isPaged) && !view.isDestroyed) view.setProps({ decorations })
  }
  return { restore, isPaged }
}
