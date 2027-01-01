/** What a chart reads from a table of the text. */
import type { Editor } from '@tiptap/core'
import type { Node as DocNode } from '@tiptap/pm/model'
import { tablePlace } from '../../CustomTableExtension/tableCommands'
import { cellName } from './sheetFormula'
import { tablesOf } from './sheetRules'
import { valueOf } from './cellValue'
import { readTable } from './tableData'
import { extensionAttributeNames as names } from './utils'

interface TableSelectionRange {
  sheetName: string
  range: string
  tableNode: DocNode
  tablePos: number
}
interface Range {
  sr: number
  sc: number
  er: number
  ec: number
}

/** The selected cells, or the whole table when the cursor is only in one. */
export function getTableSelectionRange(
  editor?: Editor | null,
  sheetName?: string
): TableSelectionRange | null {
  if (!editor) return null
  const place = tablePlace(editor.state)
  const other = place
    ? null
    : tablesOf(editor.state.doc).find(
        ({ node }) => sheetName && node.attrs[names.sheet] === sheetName
      )
  const table = place?.table ?? other?.node
  if (!table) return null
  const { width, height } = readTable(table)
  const { left, top, right, bottom } = place?.rect ?? { left: 0, top: 0, right: 1, bottom: 1 }
  const isOne = right - left <= 1 && bottom - top <= 1
  const from = isOne ? { x: 0, y: 0 } : { x: left, y: top }
  const to = isOne ? { x: width - 1, y: height - 1 } : { x: right - 1, y: bottom - 1 }
  return {
    sheetName: String(table.attrs[names.sheet] ?? sheetName ?? ''),
    range: `${cellName(from)}:${cellName(to)}`,
    tableNode: table,
    tablePos: place?.pos ?? other!.pos
  }
}

export function getTableDataFromEditor(
  editor: Editor | null,
  sheetName: string,
  range: Range | null,
  tableId?: string | null
): (string | number | null)[][] | null {
  if (!editor) return null
  const tables = tablesOf(editor.state.doc)
  const found =
    tables.find(({ node }) => tableId && (node.attrs.uuid || node.attrs.id) === tableId) ??
    tables.find(({ node }) => sheetName && node.attrs[names.sheet] === sheetName)
  return found ? getTableDataFromNode(found.node, editor, range) : null
}

export function getTableDataFromNode(
  table: DocNode,
  _editor: Editor | null,
  range: Range | null
): (string | number | null)[][] {
  const { cells, width, height } = readTable(table)
  const { sr, sc, er, ec } = range ?? { sr: 0, sc: 0, er: height, ec: width }
  return cells.slice(Math.max(0, sr), er + 1).map((row) =>
    row.slice(Math.max(0, sc), ec + 1).map((cell) => {
      const value = cell && valueOf(cell.text)
      return typeof value === 'number' ? value : (cell?.text ?? null)
    })
  )
}
