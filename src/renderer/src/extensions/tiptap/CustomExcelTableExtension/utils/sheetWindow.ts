/** The tables of a file as the sheets of a spreadsheet, and what was changed there. */
import { valueOf } from './cellValue'
import { AREA_WORDS, refsOf, type Place } from './sheetFormula'
import { areaOf, type SheetCell, type SheetTable } from './tableData'

interface GridCell {
  v?: string | number | boolean | null
  m?: string | number | null
  f?: string
  mc?: { r: number; c: number; rs?: number; cs?: number }
}
export interface GridSheet {
  id?: string
  name: string
  order?: number
  data?: (GridCell | null)[][]
  celldata?: { r: number; c: number; v: GridCell | null }[]
  config?: object
}
/** What was written in the cells of one table. */
export interface SheetEdit {
  table: string
  name: string
  cells: (Place & { input: string })[]
}

/** The sheet that the grid has first, so it is the one that is shown. */
const FIRST = 'sheet-1'
const EMPTY = { rows: 12, columns: 6 }

/** The formula as a spreadsheet knows it. Null when it is about a variable or another file. */
function gridFormula(formula: string, place: Place, table: SheetTable): string | null {
  if (formula.includes('{') || refsOf(formula).some(({ file }) => file)) return null
  return formula.replace(AREA_WORDS, (all, area) =>
    area ? (areaOf(area.toUpperCase(), place, table) ?? '#REF!') : all
  )
}

function gridCell(cell: SheetCell, place: Place, table: SheetTable): GridCell | null {
  const formula = cell.formula && gridFormula(cell.formula, place, table)
  if (!cell.text && !formula) return null
  const value = valueOf(cell.text)
  const isNumber = typeof value === 'number'
  return {
    v: isNumber ? value : cell.text,
    m: cell.text,
    ...(formula ? { f: formula } : {}),
    ...{ ct: { fa: 'General', t: isNumber ? 'n' : 'g' } }
  }
}

export function gridOf(tables: SheetTable[], active: string): GridSheet[] {
  return tables.map((table, order) => {
    const merge: Record<string, object> = {}
    const rows: (GridCell | null)[][] = Array.from({ length: table.height + EMPTY.rows }, () =>
      Array.from({ length: table.width + EMPTY.columns }, () => null)
    )
    table.cells.forEach((row, r) =>
      row.forEach((cell, c) => {
        if (!cell) return
        let [cs, rs] = [1, 1]
        while (c + cs < table.width && row[c + cs] === null) cs++
        while (r + rs < table.height && table.cells[r + rs][c] === null) rs++
        rows[r][c] = gridCell(cell, { x: c, y: r }, table)
        if (cs === 1 && rs === 1) return
        const mc = { r, c, rs, cs }
        merge[`${r}_${c}`] = mc
        for (let y = r; y < r + rs; y++) {
          for (let x = c; x < c + cs; x++) rows[y][x] = { mc: { r, c } }
        }
        rows[r][c] = { ...gridCell(cell, { x: c, y: r }, table), mc }
      })
    )
    return {
      id: table.name === active ? FIRST : `table-${order}`,
      name: table.name,
      order,
      data: rows,
      config: { merge }
    }
  })
}

const inputOf = (cell: GridCell | null | undefined): string => {
  if (!cell) return ''
  if (cell.f) return cell.f.startsWith('=') ? cell.f : `=${cell.f}`
  return String((typeof cell.v === 'number' ? cell.m : cell.v) ?? cell.v ?? '').trim()
}

const rowsOf = ({ data, celldata }: GridSheet): (GridCell | null)[][] => {
  if (data?.length) return data
  const rows: (GridCell | null)[][] = []
  for (const { r, c, v } of celldata ?? []) (rows[r] ??= [])[c] = v
  return rows
}

/** The cells that are not as they were given. */
export function editsOf(before: GridSheet[], after: GridSheet[]): SheetEdit[] {
  return before.flatMap((sheet) => {
    const now = after.find(({ id }) => id === sheet.id)
    // A sheet that was closed there is still a table here.
    if (!now) return []
    const [old, rows] = [rowsOf(sheet), rowsOf(now)]
    const cells: SheetEdit['cells'] = []
    for (let y = 0; y < Math.max(old.length, rows.length); y++) {
      for (let x = 0; x < Math.max(old[y]?.length ?? 0, rows[y]?.length ?? 0); x++) {
        const input = inputOf(rows[y]?.[x])
        if (input !== inputOf(old[y]?.[x])) cells.push({ x, y, input })
      }
    }
    return cells.length || now.name !== sheet.name
      ? [{ table: sheet.name, name: now.name, cells }]
      : []
  })
}
