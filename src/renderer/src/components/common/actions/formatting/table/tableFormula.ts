/** The formula of a table that is in no file, as one on a slide: it gives a value once. */
import type { Node as DocNode } from '@tiptap/pm/model'
import {
  loadEngine,
  TableBook
} from '../../../../../extensions/tiptap/CustomExcelTableExtension/utils/TableBook'
import type { Place } from '../../../../../extensions/tiptap/CustomExcelTableExtension/utils/sheetFormula'
import { readTable } from '../../../../../extensions/tiptap/CustomExcelTableExtension/utils/tableData'

export const FUNCTIONS = ['SUM', 'AVERAGE', 'MAX', 'MIN', 'COUNT', 'PRODUCT', 'ROUND', 'IF', 'ABS']

export const isError = (result: string | null): boolean => result === null || result.startsWith('#')

export async function computeFormula(
  node: DocNode,
  place: Place,
  formula: string,
  pattern = ''
): Promise<string> {
  await loadEngine()
  const book = new TableBook({ fileOf: (path) => path, variable: () => null })
  const table = { ...readTable(node), name: 'Table' }
  book.setTables('', [table])
  const result = book.tryFormula({ file: '', table: table.name, ...place }, formula, pattern)
  book.destroy()
  return result
}
