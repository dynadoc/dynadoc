/** Tables that calculate: `=SUM(B2:B5)` in a cell, about any table of the document. */
import { Extension } from '@tiptap/core'
import { isChangeOrigin } from '@tiptap/extension-collaboration'
import type { Node as DocNode } from '@tiptap/pm/model'
import { Plugin, PluginKey, type EditorState, type Transaction } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { TableMap } from '@tiptap/pm/tables'
import { ySyncPluginKey } from '@tiptap/y-tiptap'
import { cursorCell, SHEET_META, SheetEditor, type SheetChange } from './SheetEditor'
import { refsOf } from './utils/sheetFormula'
import { keepRules, sheetsOf } from './utils/sheetRules'
import { readTable } from './utils/tableData'
import type { TableHost } from './utils/tableDocuments'
import { extensionAttributeNames as names, extensionName } from './utils/utils'

const sheetKey = new PluginKey<SheetChange>(extensionName)

/** No more cells than this get a color for one part of a formula. */
const MOST_COLORED = 400

let drawn: { doc: DocNode; pos: number; formula: string; set: DecorationSet } | null = null

/** The cells that the formula of the cursor is about. */
function coloredCells(state: EditorState): DecorationSet {
  const cursor = cursorCell(state)
  const cell = cursor && readTable(cursor.table.node).cells[cursor.y]?.[cursor.x]
  const formula = cell && (cell.text.startsWith('=') ? cell.text : cell.formula)
  if (!formula) return DecorationSet.empty
  const { doc } = state
  if (drawn?.doc === doc && drawn.pos === cursor.pos && drawn.formula === formula) return drawn.set
  const cells: Decoration[] = []
  refsOf(formula).forEach((ref, i) => {
    if (ref.file) return
    const table = ref.table
      ? sheetsOf(doc).find(
          ({ node }) => String(node.attrs[names.sheet]).toLowerCase() === ref.table!.toLowerCase()
        )
      : cursor.table
    if (!table) return
    const { map, width, height } = TableMap.get(table.node)
    const [from, to] = [ref.from, ref.to ?? ref.from]
    const offsets = new Set<number>()
    const last = ref.isColumns ? height - 1 : Math.min(Math.max(from.y, to.y), height - 1)
    for (let y = ref.isColumns ? 0 : Math.min(from.y, to.y); y <= last; y++) {
      for (let x = Math.min(from.x, to.x); x <= Math.min(Math.max(from.x, to.x), width - 1); x++) {
        if (offsets.size < MOST_COLORED) offsets.add(map[y * width + x])
      }
    }
    for (const offset of offsets) {
      const at = table.pos + 1 + offset
      const node = doc.nodeAt(at)
      if (node) cells.push(Decoration.node(at, at + node.nodeSize, { 'data-ref': String(i % 4) }))
    }
  })
  drawn = { doc, pos: cursor.pos, formula, set: DecorationSet.create(doc, cells) }
  return drawn.set
}

/** An undo or a redo, of a text that is shared or of one that is not. */
const isUndoOf = (tr: Transaction): boolean =>
  !!tr.getMeta('history$') ||
  !!(tr.getMeta(ySyncPluginKey) as { isUndoRedoOperation?: boolean } | undefined)
    ?.isUndoRedoOperation

const attribute = (name: string): object => ({
  default: null,
  parseHTML: (element: HTMLElement) => element.getAttribute(name),
  renderHTML: (attrs: Record<string, unknown>) =>
    attrs[name] ? { [name]: String(attrs[name]) } : {}
})

export const CustomExcelTableExtension = Extension.create<{
  editorId: string | null
  hostOf: (editorId: string | null) => TableHost | null
}>({
  name: extensionName,
  // `Enter` after a formula, before what it does in a text.
  priority: 1100,

  addOptions: () => ({ editorId: null, hostOf: () => null }),

  addGlobalAttributes() {
    const { sheet, raw, computed, format, var: variable } = names
    return [
      { types: ['table'], attributes: { [sheet]: attribute(sheet) } },
      {
        types: ['tableCell', 'tableHeader'],
        attributes: {
          [raw]: {
            ...attribute(raw),
            // Earlier versions also kept values there.
            parseHTML: (element: HTMLElement) => {
              const value = element.getAttribute(raw)
              return value?.trim().startsWith('=') ? value : null
            }
          },
          [computed]: attribute(computed),
          [format]: attribute(format),
          [variable]: attribute(variable)
        }
      }
    ]
  },

  addProseMirrorPlugins() {
    const { editorId, hostOf } = this.options
    let sheets: SheetEditor | null = null
    return [
      new Plugin<SheetChange>({
        key: sheetKey,
        state: {
          init: () => ({ isOwn: false, isRemote: false, isUndo: false, last: null }),
          apply: (tr, last) => {
            if (!tr.docChanged) return last
            const isUndo = isUndoOf(tr)
            const isOwn = !!tr.getMeta(SHEET_META)
            const isRemote = isChangeOrigin(tr) && !isUndo
            return { isOwn, isRemote, isUndo, last: isOwn || isRemote ? last.last : tr }
          }
        },
        appendTransaction: (trs, before, state) => {
          const isEdit = trs.some((tr) => tr.docChanged && !tr.getMeta(SHEET_META))
          // Another reader, or an undo, brings the formulas with it.
          if (!isEdit || trs.some((tr) => isChangeOrigin(tr) || isUndoOf(tr))) return null
          return keepRules(trs, before, state)
        },
        props: {
          decorations: coloredCells,
          handleKeyDown: (_view, event) =>
            event.key === 'Enter' && !event.shiftKey && !event.isComposing
              ? (sheets?.pressEnter() ?? false)
              : false
        },
        view: (view) => {
          const host = hostOf(editorId)
          sheets = host && new SheetEditor(view, host)
          return {
            update: (_view, before) => {
              sheets?.update(before, sheetKey.getState(view.state)!)
            },
            destroy: () => sheets?.destroy()
          }
        }
      })
    ]
  }
})
