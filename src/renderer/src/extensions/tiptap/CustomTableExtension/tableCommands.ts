/**
 * What can be done with a table. Each command gives up when the cursor is not in one.
 *
 * `closeHistory`: an undo takes the command back alone, not what was typed just before it.
 */
import { closeHistory } from '@tiptap/pm/history'
import type { Attrs, Node as DocNode } from '@tiptap/pm/model'
import {
  NodeSelection,
  TextSelection,
  type Command,
  type EditorState,
  type Transaction
} from '@tiptap/pm/state'
import { CellSelection, isInTable, selectedRect, TableMap } from '@tiptap/pm/tables'
import { cellName, type Place } from '../CustomExcelTableExtension/utils/sheetFormula'
import { extensionAttributeNames as sheetNames } from '../CustomExcelTableExtension/utils/utils'
import {
  areaOf,
  columnWidths,
  cutCell,
  divide,
  emptyCell,
  insertLines,
  isEmptyCell,
  isInside,
  isTouching,
  linesOf,
  mergeArea,
  readGrid,
  removeLines,
  shiftContent,
  splitEvenly,
  transpose,
  writeGrid,
  type Area,
  type Cell,
  type Grid
} from './tableGrid'

export interface TablePlace {
  table: DocNode
  /** Before the table. */
  pos: number
  /** The rows and columns of the selection, as numbers: `right` and `bottom` are not in it. */
  rect: Area
  widths: number[]
}

/** The table of the cursor, or the one that is selected. */
export function tablePlace(state: EditorState): TablePlace | null {
  const { selection } = state
  if (selection instanceof NodeSelection && selection.node.type.name === 'table') {
    const { width, height } = TableMap.get(selection.node)
    return {
      table: selection.node,
      pos: selection.from,
      rect: { left: 0, top: 0, right: width, bottom: height },
      widths: columnWidths(selection.node)
    }
  }
  if (!isInTable(state)) return null
  const { left, right, top, bottom, table, tableStart } = selectedRect(state)
  return {
    table,
    pos: tableStart - 1,
    rect: { left, right, top, bottom },
    widths: columnWidths(table)
  }
}

const areaIn = ({ rect, widths }: TablePlace): Area => {
  const lines = linesOf(widths)
  return { ...rect, left: lines[rect.left], right: lines[rect.right] }
}

const patch = (tr: Transaction, pos: number, attrs: Attrs): void => {
  tr.setNodeMarkup(pos, undefined, { ...tr.doc.nodeAt(pos)!.attrs, ...attrs })
}

/** Puts the cursor at the start of a cell, or selects from one cell to another one. */
function select(tr: Transaction, from: number, to = from): void {
  if (from !== to) tr.setSelection(CellSelection.create(tr.doc, from, to))
  else tr.setSelection(TextSelection.near(tr.doc.resolve(from + 1)))
}

function replaceTable(
  tr: Transaction,
  { table, pos }: TablePlace,
  grid: Grid,
  selected?: Cell[] | Area,
  attrs: Attrs = {}
): void {
  const { table: next, startOf } = writeGrid(grid)
  if (!next) return removeTable(tr, pos)
  const made = next.type.create({ ...next.attrs, ...attrs }, next.content, next.marks)
  tr.replaceWith(pos, pos + table.nodeSize, made)
  const area = Array.isArray(selected) ? selected : undefined
  const place = Array.isArray(selected) ? null : selected
  const cells = area ?? grid.cells.filter((cell) => place && isInside(cell, place))
  cells.sort((a, b) => a.top - b.top || a.left - b.left)
  const [first, last] = [startOf(cells[0]), startOf(cells[cells.length - 1])]
  if (first !== null && last !== null) select(tr, pos + first, pos + last)
}

function removeTable(tr: Transaction, pos: number): void {
  const table = tr.doc.nodeAt(pos)!
  const { parent } = tr.doc.resolve(pos)
  // A document, and a cell, keep a line to write on.
  if (parent.childCount === 1) {
    tr.replaceWith(pos, pos + table.nodeSize, tr.doc.type.schema.nodes.paragraph.create())
  } else {
    tr.delete(pos, pos + table.nodeSize)
  }
  tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(pos, tr.doc.content.size)), 1))
}

type Change = (place: TablePlace, tr: Transaction, area: Area) => boolean | void

const onTable =
  (change: Change): Command =>
  (state, dispatch) => {
    const place = tablePlace(state)
    if (!place) return false
    const { tr } = state
    if (change(place, tr, areaIn(place)) === false) return false
    dispatch?.(closeHistory(tr).scrollIntoView())
    return true
  }

/** A new table where the cursor is, with the cursor in its first cell. */
export function insertTable(
  tr: Transaction,
  rows: number,
  columns: number,
  hasHeader: boolean
): void {
  const { table, tableRow, tableCell, tableHeader } = tr.doc.type.schema.nodes
  const made = Array.from({ length: Math.max(1, rows) }, (_row, y) =>
    tableRow.create(
      null,
      Array.from({ length: Math.max(1, columns) }, () =>
        (hasHeader && !y ? tableHeader : tableCell).createAndFill()!
      )
    )
  )
  const steps = tr.steps.length
  const { from } = tr.selection
  tr.replaceSelectionWith(table.create(null, made))
  let at: number | null = null
  // Where it went: beside the line of the cursor, or in its place.
  const start = Math.max(0, tr.mapping.slice(steps).map(from, -1) - 1)
  tr.doc.nodesBetween(start, tr.doc.content.size, (node, pos) => {
    if (at === null && node.type === table && pos >= start) at = pos
    return at === null
  })
  if (at !== null) select(tr, at + 2)
  tr.scrollIntoView()
}

/* ---- Rows and columns ---- */

const widthOf = (table: DocNode): number => Number(table.attrs.tableWidth) || 100

export const insertRows = (side: 'before' | 'after', count = 1): Command =>
  onTable((place, tr, area) => {
    const { grid, added } = insertLines(readGrid(place.table), 'y', area, side, count)
    replaceTable(tr, place, grid, { ...added, left: area.left, right: area.right })
  })

export const insertColumns = (side: 'before' | 'after', count = 1): Command =>
  onTable((place, tr, area) => {
    const { grid, added } = insertLines(readGrid(place.table), 'x', area, side, count)
    const tableWidth = Math.min(100, (widthOf(place.table) * areaOf(grid.cells).right) / 100)
    const selected = { ...added, top: area.top, bottom: area.bottom }
    replaceTable(tr, place, grid, selected, { tableWidth })
  })

/** The cell that takes the place of what was removed. */
const cellNear = (grid: Grid, area: Area): Cell[] => {
  if (!grid.cells.length) return []
  const whole = areaOf(grid.cells)
  const left = Math.min(area.left, whole.right - 0.1)
  const top = Math.min(area.top, whole.bottom - 0.1)
  const point = { left, top, right: left + 0.05, bottom: top + 0.05 }
  return grid.cells.filter((cell) => isTouching(cell, point)).slice(0, 1)
}

export const deleteRows: Command = onTable((place, tr, area) => {
  const grid = removeLines(readGrid(place.table), 'y', area)
  replaceTable(tr, place, grid, cellNear(grid, area))
})

export const deleteColumns: Command = onTable((place, tr, area) => {
  const grid = removeLines(readGrid(place.table), 'x', area)
  const left = 100 - (area.right - area.left)
  const tableWidth = Math.max(1, (widthOf(place.table) * left) / 100)
  replaceTable(tr, place, grid, cellNear(grid, area), { tableWidth })
})

export const deleteWholeTable: Command = onTable(({ pos }, tr) => removeTable(tr, pos))

export type CellShift = 'left' | 'up' | 'right' | 'down' | 'row' | 'column'

export const deleteCells = (shift: CellShift): Command => {
  if (shift === 'row') return deleteRows
  if (shift === 'column') return deleteColumns
  return onTable((place, tr, area) => {
    const { grid } = shiftContent(
      readGrid(place.table),
      area,
      shift === 'left' ? 'x' : 'y',
      'close'
    )
    replaceTable(tr, place, grid, cellNear(grid, area))
  })
}

export const insertCells = (shift: CellShift): Command => {
  if (shift === 'row') return insertRows('before')
  if (shift === 'column') return insertColumns('before')
  return onTable((place, tr, area) => {
    const axis = shift === 'right' ? 'x' : 'y'
    let grid = readGrid(place.table)
    // What would be pushed out of the table gets a place of its own.
    if (shiftContent(grid, area, axis, 'open').lost) {
      const count = axis === 'x' ? place.rect.right - place.rect.left : area.bottom - area.top
      grid = insertLines(grid, axis, areaOf(grid.cells), 'after', count).grid
    }
    const next = shiftContent(grid, area, axis, 'open').grid
    replaceTable(tr, place, next, area)
  })
}

/* ---- Merge and split ---- */

export const mergeSelected: Command = onTable((place, tr, area) => {
  const merged = mergeArea(readGrid(place.table), area)
  if (!merged) return false
  replaceTable(tr, place, merged.grid, [merged.cell])
  return true
})

/** Merges each row, or each column, of the selection. */
export const mergeEach = (axis: 'x' | 'y'): Command =>
  onTable((place, tr, area) => {
    let grid = readGrid(place.table)
    let changed = false
    const lines = linesOf(place.widths)
    const { left, right, top, bottom } = place.rect
    const count = axis === 'x' ? bottom - top : right - left
    for (let i = 0; i < count; i++) {
      const part =
        axis === 'x'
          ? { ...area, top: top + i, bottom: top + i + 1 }
          : { ...area, left: lines[left + i], right: lines[left + i + 1] }
      const merged = mergeArea(grid, part)
      if (merged) [grid, changed] = [merged.grid, true]
    }
    if (!changed) return false
    replaceTable(tr, place, grid, area)
    return true
  })

export const splitCells = (columns: number, rows: number, isMerged = false): Command =>
  onTable((place, tr, area) => {
    let grid = readGrid(place.table)
    if (isMerged) grid = mergeArea(grid, area)?.grid ?? grid
    const made: Cell[] = []
    for (const cell of grid.cells.filter((other) => isInside(other, area))) {
      const split = splitEvenly(grid, cell, columns, rows)
      grid = split.grid
      made.push(...split.cells)
    }
    if (columns * rows < 2 && !isMerged) return false
    replaceTable(tr, place, grid, made.slice(0, 1))
    return true
  })

/** Back to the cells there were before they were merged. */
export const unmerge: Command = onTable((place, tr, area) => {
  let grid = readGrid(place.table)
  const lines = linesOf(place.widths)
  const merged = grid.cells.filter(
    (cell) =>
      isInside(cell, area) && ((cell.node.attrs.colspan ?? 1) > 1 || cell.node.attrs.rowspan > 1)
  )
  if (!merged.length) return false
  for (const cell of merged) {
    const x = lines.filter((line) => line > cell.left + 0.01 && line < cell.right - 0.01)
    const y = Array.from({ length: cell.bottom - cell.top - 1 }, (_, i) => cell.top + i + 1)
    grid = cutCell(grid, cell, { x, y }).grid
  }
  replaceTable(tr, place, grid, area)
  return true
})

/** Draws a line through a cell. `at` is a share of its width or height. */
export const drawLine = (pos: number, cellPos: number, axis: 'x' | 'y', at: number): Command =>
  onCell(pos, cellPos, (grid, cell) => {
    const [start, end] = axis === 'x' ? [cell.left, cell.right] : [cell.top, cell.bottom]
    return cutCell(grid, cell, { [axis]: [start + (end - start) * at] })
  })

/** Rubs out a side of a cell: it becomes one with the cell on that side. */
export const eraseSide = (
  pos: number,
  cellPos: number,
  side: 'left' | 'right' | 'top' | 'bottom'
): Command =>
  onCell(pos, cellPos, (grid, cell) => {
    const facing = { left: 'right', right: 'left', top: 'bottom', bottom: 'top' } as const
    const next = grid.cells.filter((other) => {
      const isFacing = Math.abs(other[facing[side]] - cell[side]) < 0.01
      const isX = side === 'left' || side === 'right'
      const isBeside = isX
        ? other.top < cell.bottom && other.bottom > cell.top
        : other.left < cell.right - 0.01 && other.right > cell.left + 0.01
      return isFacing && isBeside
    })
    if (!next.length) return null
    const merged = mergeArea(grid, areaOf([cell, ...next]))
    return merged && { grid: merged.grid, cells: [merged.cell] }
  })

function onCell(
  pos: number,
  cellPos: number,
  change: (grid: Grid, cell: Cell) => { grid: Grid; cells: Cell[] } | null
): Command {
  return ({ doc, tr }, dispatch) => {
    const table = doc.nodeAt(pos)
    if (table?.type.name !== 'table') return false
    const { left, right, top, bottom } = TableMap.get(table).findCell(cellPos - pos - 1)
    const place = { table, pos, rect: { left, right, top, bottom }, widths: columnWidths(table) }
    const grid = readGrid(table)
    const area = areaIn(place)
    const cell = grid.cells.find((other) => isInside(other, area))
    const changed = cell && change(grid, cell)
    if (!changed) return false
    replaceTable(tr, place, changed.grid, changed.cells.slice(0, 1))
    dispatch?.(closeHistory(tr))
    return true
  }
}

export const splitTable = (axis: 'x' | 'y'): Command =>
  onTable((place, tr, area) => {
    const at = axis === 'y' ? area.top : area.left
    if (at < 0.01) return false
    const [first, second] = divide(readGrid(place.table), axis, at).map(
      (grid) => writeGrid(grid).table!
    )
    const { schema } = tr.doc.type
    const share = axis === 'x' ? at / 100 : 1
    const whole = widthOf(place.table)
    const sized = (table: DocNode, width: number, attrs: Attrs = {}): DocNode =>
      table.type.create({ ...table.attrs, tableWidth: width, ...attrs }, table.content)
    const { nodeSize } = sized(first, whole)
    tr.replaceWith(place.pos, place.pos + place.table.nodeSize, [
      sized(first, whole * share),
      schema.nodes.paragraph.create(),
      sized(second, whole * (axis === 'x' ? 1 - share : 1), { uuid: null })
    ])
    tr.setSelection(TextSelection.near(tr.doc.resolve(place.pos + nodeSize + 1)))
    return true
  })

/* ---- Sizes ---- */

export const setTableAttrs = (attrs: Attrs): Command =>
  onTable(({ pos }, tr) => patch(tr, pos, attrs))

const tidy = (widths: number[]): string =>
  widths.map((width) => Math.round(width * 1000) / 1000).join(',')

/** Widths in the same unit as `page`, the width that the table may take. */
export function sizeColumns(tr: Transaction, pos: number, widths: number[], page: number): void {
  const total = widths.reduce((all, width) => all + width, 0)
  const tableWidth = Math.min(100, (total / page) * 100)
  patch(tr, pos, {
    columnSize: tidy(widths.map((width) => (width / total) * 100)),
    tableWidth: Math.round(tableWidth * 1000) / 1000
  })
}

export const setColumnWidth = (width: number, page: number): Command =>
  onTable(({ pos, table, widths, rect }, tr) => {
    const whole = (page * widthOf(table)) / 100
    const next = widths.map((share, i) =>
      i >= rect.left && i < rect.right ? width : (share * whole) / 100
    )
    // The others give way when the page has no room for it.
    const isOther = (i: number): boolean => i < rect.left || i >= rect.right
    const rest = next.reduce((all, value, i) => all + (isOther(i) ? value : 0), 0)
    const room = page - (next.reduce((all, value) => all + value, 0) - rest)
    if (rest > 0 && room > 0 && rest > room) {
      next.forEach((value, i) => isOther(i) && (next[i] = (value * room) / rest))
    }
    sizeColumns(tr, pos, next, page)
  })

export const distributeColumns: Command = onTable(({ pos, widths, rect }, tr) => {
  const isAll = rect.right - rect.left < 2
  const [left, right] = isAll ? [0, widths.length] : [rect.left, rect.right]
  const total = widths.slice(left, right).reduce((all, width) => all + width, 0)
  const next = widths.map((width, i) => (i >= left && i < right ? total / (right - left) : width))
  patch(tr, pos, { columnSize: tidy(next) })
})

function eachRow(
  tr: Transaction,
  { table, pos, rect }: TablePlace,
  attrs: Attrs | ((index: number) => Attrs),
  isAll = false
): void {
  table.forEach((_row, offset, index) => {
    if (!isAll && (index < rect.top || index >= rect.bottom)) return
    patch(tr, pos + 1 + offset, typeof attrs === 'function' ? attrs(index) : attrs)
  })
}

export const setRowAttrs = (attrs: Attrs): Command =>
  onTable((place, tr) => eachRow(tr, place, attrs))

/** `heights` are the ones the rows have on the page. */
export const distributeRows = (heights: number[]): Command =>
  onTable((place, tr) => {
    const isAll = place.rect.bottom - place.rect.top < 2
    const { top, bottom } = isAll ? { top: 0, bottom: heights.length } : place.rect
    const height = Math.max(...heights.slice(top, bottom))
    eachRow(tr, place, { height: Math.round(height) }, isAll)
  })

export const setRowHeights = (pos: number, heights: Map<number, number>): Command => {
  return ({ doc, tr }, dispatch) => {
    const table = doc.nodeAt(pos)
    if (table?.type.name !== 'table') return false
    table.forEach((_row, offset, index) => {
      const height = heights.get(index)
      if (height) patch(tr, pos + 1 + offset, { height: Math.round(height) })
    })
    dispatch?.(closeHistory(tr))
    return true
  }
}

export const transposeTable: Command = onTable((place, tr) => {
  const grid = transpose(readGrid(place.table))
  replaceTable(tr, place, grid, grid.cells.filter((cell) => !cell.top && !cell.left).slice(0, 1))
})

/** The first rows are shown again on each page. */
export const toggleRepeatHeader: Command = onTable((place, tr) => {
  const isOn = !!place.table.firstChild?.attrs.repeatHeader
  const last = isOn ? place.table.childCount : place.rect.bottom
  if (!isOn && place.rect.top > 0) return false
  eachRow(tr, place, (index) => ({ repeatHeader: !isOn && index < last }), true)
  return true
})

/* ---- What cells look like ---- */

/** The cells of the selection, with their place. */
export function selectedCells(place: TablePlace): { pos: number; node: DocNode; rect: Area }[] {
  const map = TableMap.get(place.table)
  return map.cellsInRect(place.rect).map((offset) => ({
    pos: place.pos + 1 + offset,
    node: place.table.nodeAt(offset)!,
    rect: map.findCell(offset)
  }))
}

export const setCellAttrs = (attrs: Attrs): Command =>
  onTable((place, tr) => selectedCells(place).forEach(({ pos }) => patch(tr, pos, attrs)))

export type Side = 'top' | 'right' | 'bottom' | 'left'
export type Borders = Partial<Record<Side, string>>
/** The sides of the selection a choice is about. */
export type BorderPlace =
  Side | 'none' | 'all' | 'outside' | 'inside' | 'insideHorizontal' | 'insideVertical'

const FACING: Record<Side, Side> = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' }

export const setBorders = (where: BorderPlace, line: string): Command =>
  onTable((place, tr) => {
    const map = TableMap.get(place.table)
    const area = place.rect
    const next = new Map<number, Borders>()
    const value = where === 'none' ? 'none' : line
    const draw = (offset: number, side: Side): void => {
      const known = next.get(offset) ?? (place.table.nodeAt(offset)!.attrs.borders as Borders) ?? {}
      next.set(offset, { ...known, [side]: value })
    }
    for (const offset of map.cellsInRect(area)) {
      const rect = map.findCell(offset)
      for (const side of Object.keys(FACING) as Side[]) {
        const isEdge = rect[side] === area[side]
        const isAcross = side === 'top' || side === 'bottom'
        const isWanted =
          where === 'all' ||
          where === 'none' ||
          (isEdge ? where === 'outside' || where === side : where === 'inside') ||
          (!isEdge && where === (isAcross ? 'insideHorizontal' : 'insideVertical'))
        if (!isWanted) continue
        draw(offset, side)
        // Two cells share a line: it is the same for both.
        const [dx, dy] = [side === 'left' ? -1 : 1, side === 'top' ? -1 : 1]
        const steps = isAcross ? rect.right - rect.left : rect.bottom - rect.top
        for (let i = 0; i < steps; i++) {
          const x = isAcross ? rect.left + i : dx < 0 ? rect.left - 1 : rect.right
          const y = isAcross ? (dy < 0 ? rect.top - 1 : rect.bottom) : rect.top + i
          if (x < 0 || y < 0 || x >= map.width || y >= map.height) continue
          draw(map.map[y * map.width + x], FACING[side])
        }
      }
    }
    next.forEach((borders, offset) => patch(tr, place.pos + 1 + offset, { borders }))
  })

/** Empties the cells that are selected. They stay. */
export const clearCells: Command = onTable((place, tr) => {
  for (const { pos, node } of selectedCells(place).reverse()) {
    if (isEmptyCell(node)) continue
    const start = tr.mapping.map(pos)
    tr.replaceWith(start + 1, start + node.nodeSize - 1, emptyCell(node).content)
  }
})

/** Backspace: whole rows, whole columns and a whole table go away, other cells are emptied. */
export const deleteSelectedCells: Command = (state, dispatch) => {
  const place = tablePlace(state)
  if (!place) return false
  const { width, height } = TableMap.get(place.table)
  const isWide = place.rect.right - place.rect.left === width
  const isHigh = place.rect.bottom - place.rect.top === height
  const command =
    isWide && isHigh ? deleteWholeTable : isWide ? deleteRows : isHigh ? deleteColumns : clearCells
  return command(state, dispatch)
}

/* ---- Select ---- */

export const selectPart = (part: 'cell' | 'row' | 'column' | 'table'): Command =>
  onTable(({ table, pos, rect }, tr) => {
    const map = TableMap.get(table)
    const area = { ...rect }
    if (part === 'row' || part === 'table') [area.left, area.right] = [0, map.width]
    if (part === 'column' || part === 'table') [area.top, area.bottom] = [0, map.height]
    const at = (x: number, y: number): number => pos + 1 + map.map[y * map.width + x]
    const [from, to] = [at(area.left, area.top), at(area.right - 1, area.bottom - 1)]
    tr.setSelection(CellSelection.create(tr.doc, from, to))
  })

/* ---- What cells hold ---- */

export interface SortKey {
  column: number
  isDescending: boolean
  type: 'text' | 'number' | 'date'
}

const DATE = /^(\d{1,4})([-/.])(\d{1,2})\2(\d{1,4})(?:[\sT,]+(\d{1,2}):(\d{2}))?$/

/**
 * Reads the dates of one column. `03/02` alone is the second or the third month: another
 * date of the column can tell, such as `15/01`. Else it is as `isDayFirst` says.
 */
export function dateReader(texts: string[], isDayFirst: boolean): (text: string) => number {
  const parts = texts.map((text) => DATE.exec(text)).filter((part) => part && part[1].length < 3)
  const isDay = parts.some((part) => Number(part![1]) > 12)
  const isMonth = parts.some((part) => Number(part![3]) > 12)
  const dayFirst = isDay === isMonth ? isDayFirst : isDay
  return (text) => {
    const part = DATE.exec(text)
    if (!part) return /\d/.test(text) ? Date.parse(text) : NaN
    const [one, two, three, hours, minutes] = [1, 3, 4, 5, 6].map((i) => Number(part[i] ?? 0))
    const isYearFirst = part[1].length > 2
    const [day, month] = isYearFirst ? [three, two] : dayFirst ? [one, two] : [two, one]
    const year = isYearFirst ? one : part[4].length > 2 ? three : 2000 + three
    const date = new Date(year, month - 1, day, hours, minutes)
    // The 31st of a month that has 30 days is not a date.
    return date.getMonth() === month - 1 && date.getDate() === day ? date.getTime() : NaN
  }
}

export const numberIn = (text: string): number => {
  // A date or a time is not one number.
  if (/\d[/:]\d/.test(text)) return NaN
  const isNegative = /^\s*\(.*\)\s*$/.test(text)
  const digits = text.replace(/[^\d.,-]/g, '')
  if (!/\d/.test(digits)) return NaN
  // The last of the two marks is the one before the decimals.
  const decimal = digits.lastIndexOf(',') > digits.lastIndexOf('.') ? ',' : '.'
  // `1,200` is in thousands, and `1.200.000`. `1.200` is not: it has decimals.
  const isGroup = /^-?\d{1,3}(?:(?:,\d{3})+|(?:\.\d{3}){2,})$/.test(digits)
  const plain = isGroup
    ? digits.replace(/[.,]/g, '')
    : digits.replace(decimal === ',' ? /\./g : /,/g, '').replace(',', '.')
  const value = Number(plain)
  return isNegative ? -value : value
}

const CURRENCY = '(?:\\p{Sc}|円|元|EUR|USD|GBP|CHF|JPY|CNY|CAD|AUD|XOF|XAF|F?CFA)'
/** A number, with its currency or a short unit: `10 kg`. A title such as `Sales 2026` is a text. */
const AMOUNT = new RegExp(
  `^[\\s(+-]*${CURRENCY}?[\\s(+-]*[\\d.,'’][\\d\\s.,'’]*(?:${CURRENCY}|\\p{L}{1,3}[²³]?)?\\s*%?\\s*\\)?$`,
  'u'
)
const amountIn = (text: string): number => (AMOUNT.test(text) ? numberIn(text) : NaN)

/** `isDayFirst`: how a date is read when its column does not tell. */
export const sortRows = (keys: SortKey[], hasHeader: boolean, isDayFirst = true): Command =>
  onTable((place, tr) => {
    const { table, pos } = place
    // A cell over two rows cannot follow both.
    let isMerged = false
    table.descendants((node) => {
      if (node.attrs.rowspan > 1) isMerged = true
      return node.type.name === 'tableRow'
    })
    if (isMerged) return false
    const { top, bottom } = place.rect
    const isPart = bottom - top > 1
    const first = (isPart ? top : 0) + (hasHeader ? 1 : 0)
    const last = isPart ? bottom : table.childCount
    const rows = table.content.content.map((row, index) => ({ row, index }))
    const map = TableMap.get(table)
    const textAt = (index: number, column: number): string =>
      table.nodeAt(map.map[index * map.width + column])?.textContent.trim() ?? ''
    const sortedRows = rows.slice(first, last)
    const readers = keys.map(({ column, type }) =>
      type === 'date'
        ? dateReader(
            sortedRows.map(({ index }) => textAt(index, column)),
            isDayFirst
          )
        : numberIn
    )
    const compare = (a: number, b: number): number => {
      for (const [i, { column, isDescending, type }] of keys.entries()) {
        const [one, two] = [textAt(a, column), textAt(b, column)]
        // Empty cells stay below.
        if (!one || !two) {
          if (one || two) return one ? -1 : 1
          continue
        }
        const [x, y] = [readers[i](one), readers[i](two)]
        const order =
          type !== 'text' && !Number.isNaN(x) && !Number.isNaN(y)
            ? x - y
            : one.localeCompare(two, undefined, { numeric: true, sensitivity: 'base' })
        if (order) return isDescending ? -order : order
      }
      return a - b
    }
    const sorted = [
      ...rows.slice(0, first),
      ...sortedRows.sort((a, b) => compare(a.index, b.index)),
      ...rows.slice(last)
    ].map(({ row }) => row)
    const next = table.type.create(table.attrs, sorted, table.marks)
    if (next.eq(table)) return true
    tr.replaceWith(pos, pos + table.nodeSize, next)
    select(tr, pos + 2)
    return true
  })

/** Writes a text in a cell, as the text that was there. */
export function writeCell(tr: Transaction, pos: number, text: string): void {
  const cell = tr.doc.nodeAt(pos)!
  const line = cell.firstChild!
  const { schema } = tr.doc.type
  let marks = line.firstChild?.marks ?? []
  if (!line.isTextblock) marks = []
  const type = line.isTextblock ? line.type : schema.nodes.paragraph
  const node = type.create(
    line.isTextblock ? line.attrs : null,
    text ? schema.text(text, marks) : null
  )
  tr.replaceWith(pos + 1, pos + cell.nodeSize - 1, node)
}

export type Calculation = 'sum' | 'average' | 'max' | 'min'
const CALCULATE: Record<Calculation, (values: number[]) => number> = {
  sum: (values) => values.reduce((all, value) => all + value, 0),
  average: (values) => values.reduce((all, value) => all + value, 0) / values.length,
  max: (values) => Math.max(...values),
  min: (values) => Math.min(...values)
}
const asText = (value: number): string => String(Math.round(value * 1e6) / 1e6)

const FUNCTION: Record<Calculation, string> = {
  sum: 'SUM',
  average: 'AVERAGE',
  max: 'MAX',
  min: 'MIN'
}

/**
 * The result goes after the numbers: to the right of one row, below more rows.
 * In a table that calculates it is a formula.
 */
export const calculate = (what: Calculation): Command =>
  onTable((place, tr) => {
    const { rect, pos } = place
    let { table } = place
    const isOne = rect.bottom - rect.top === 1
    const isCursor = isOne && rect.right - rect.left === 1
    let map = TableMap.get(table)
    const at = (x: number, y: number): number => map.map[y * map.width + x]
    const read = (x: number, y: number): string => table.nodeAt(at(x, y))!.textContent.trim()
    const write = (x: number, y: number, values: number[], from: Place, to: Place): void => {
      if (!values.length) return
      const cell = pos + 1 + at(x, y)
      writeCell(tr, cell, asText(CALCULATE[what](values)))
      if (!table.attrs[sheetNames.sheet]) return
      const formula = `=${FUNCTION[what]}(${cellName(from)}:${cellName(to)})`
      tr.setNodeAttribute(cell, sheetNames.raw, formula)
      tr.setNodeAttribute(cell, sheetNames.computed, null)
    }
    const numbers = (texts: string[]): number[] =>
      texts.map(amountIn).filter((value) => !Number.isNaN(value))
    const range = (from: number, to: number): number[] =>
      Array.from({ length: Math.max(0, to - from) }, (_, i) => from + i)

    if (isCursor) {
      // The numbers above, else the ones on the left.
      const { left: x, top: y } = rect
      const above = numbers(range(0, y).map((row) => read(x, row)))
      const values = above.length ? above : numbers(range(0, x).map((column) => read(column, y)))
      if (!values.length) return false
      if (above.length) write(x, y, values, { x, y: 0 }, { x, y: y - 1 })
      else write(x, y, values, { x: 0, y }, { x: x - 1, y })
      return true
    }
    const isIn = (axis: 'x' | 'y'): boolean =>
      axis === 'x'
        ? range(rect.top, rect.bottom).every((y) => !read(rect.right - 1, y))
        : range(rect.left, rect.right).every((x) => !read(x, rect.bottom - 1))
    const axis = isOne ? 'x' : 'y'
    const isEmptyLast = isIn(axis)
    const line = (axis === 'x' ? rect.right : rect.bottom) - (isEmptyLast ? 1 : 0)
    if (line >= (axis === 'x' ? map.width : map.height)) {
      const grid = insertLines(readGrid(table), axis, areaIn(place), 'after', 1).grid
      const next = writeGrid(grid).table!
      tr.replaceWith(pos, pos + table.nodeSize, next)
      table = next
      map = TableMap.get(table)
    }
    if (axis === 'x') {
      const y = rect.top
      const values = numbers(range(rect.left, line).map((x) => read(x, y)))
      write(line, y, values, { x: rect.left, y }, { x: line - 1, y })
    } else {
      // From the end: what is written moves what follows it.
      const values = range(rect.left, rect.right).map((x) =>
        numbers(range(rect.top, line).map((y) => read(x, y)))
      )
      for (const x of range(rect.left, rect.right).reverse()) {
        write(x, line, values[x - rect.left], { x, y: rect.top }, { x, y: line - 1 })
      }
    }
    return true
  })

export const tableToText = (separator: string): Command =>
  onTable(({ table, pos }, tr) => {
    const { schema } = tr.doc.type
    const blocks: DocNode[] = []
    const paragraph = schema.nodes.paragraph
    table.forEach((row) => {
      if (separator === '\n') {
        row.forEach((cell) => cell.forEach((block) => void blocks.push(block)))
        return
      }
      const inline: DocNode[] = []
      row.forEach((cell, _offset, index) => {
        if (index) inline.push(schema.text(separator))
        const start = inline.length
        cell.descendants((node) => {
          // The lines of a cell go on one line.
          if (node.isTextblock && node.childCount && inline.length > start) {
            inline.push(schema.text(' '))
          }
          if (node.isInline) inline.push(node)
          return !node.isInline
        })
      })
      blocks.push(paragraph.create(null, inline))
    })
    tr.replaceWith(pos, pos + table.nodeSize, blocks)
    tr.setSelection(TextSelection.near(tr.doc.resolve(pos + 1)))
  })

/** The lines that are selected, each one a row. */
export const textToTable =
  (separator: string, columns = 0): Command =>
  (state, dispatch) => {
    const { schema, selection, tr } = state
    const { $from, $to } = selection
    const range = $from.blockRange($to)
    if (isInTable(state) || !range) return false
    const texts: string[] = []
    state.doc.nodesBetween(range.start, range.end, (node) => {
      if (node.isTextblock) texts.push(node.textContent)
      return !node.isTextblock
    })
    let rows = texts.map((text) => (separator === '\n' ? [text] : text.split(separator)))
    if (separator === '\n' && columns > 1) {
      rows = texts.flatMap((_, i) => (i % columns ? [] : [texts.slice(i, i + columns)]))
    }
    const width = Math.max(columns, ...rows.map((row) => row.length))
    const { table, tableRow, tableCell, paragraph } = schema.nodes
    const made = table.create(
      null,
      rows.map((row) =>
        tableRow.create(
          null,
          Array.from({ length: width }, (_, i) => {
            const text = row[i]?.trim()
            return tableCell.create(null, paragraph.create(null, text ? schema.text(text) : null))
          })
        )
      )
    )
    tr.replaceWith(range.start, range.end, made)
    select(tr, range.start + 2)
    dispatch?.(closeHistory(tr).scrollIntoView())
    return true
  }
