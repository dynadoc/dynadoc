/**
 * A table, seen as the lines its cells go between.
 *
 * Merged cells make rows and columns hard to change one by one: a cell that is split
 * adds a line that the cells above and below have to go over. With the place of each
 * cell known, every change is a change of places, and the rows are built again.
 */
import type { Attrs, Node as DocNode, NodeType } from '@tiptap/pm/model'
import { TableMap } from '@tiptap/pm/tables'
import { extensionAttributeNames as sheetNames } from '../CustomExcelTableExtension/utils/utils'

/** `left` and `right` are in percent of the table, `top` and `bottom` in rows. */
export interface Area {
  left: number
  right: number
  top: number
  bottom: number
}
export interface Cell extends Area {
  node: DocNode
}
export interface Row {
  top: number
  bottom: number
  attrs: Attrs
}
export interface Grid {
  table: DocNode
  cells: Cell[]
  rows: Row[]
}

export type Axis = 'x' | 'y'
const ENDS = { x: ['left', 'right'], y: ['top', 'bottom'] } as const
const NEAR = 0.01
const isSame = (a: number, b: number): boolean => Math.abs(a - b) < NEAR
const isBefore = (a: number, b: number): boolean => a < b - NEAR

export const isInside = (inner: Area, outer: Area): boolean =>
  !isBefore(inner.left, outer.left) &&
  !isBefore(outer.right, inner.right) &&
  !isBefore(inner.top, outer.top) &&
  !isBefore(outer.bottom, inner.bottom)
export const isTouching = (a: Area, b: Area): boolean =>
  isBefore(a.left, b.right) &&
  isBefore(b.left, a.right) &&
  isBefore(a.top, b.bottom) &&
  isBefore(b.top, a.bottom)

const sum = (values: number[]): number => values.reduce((total, value) => total + value, 0)
const round = (value: number): number => Math.round(value * 1000) / 1000

/** Where each column starts, and where the last one ends. */
export const linesOf = (widths: number[]): number[] =>
  widths.reduce((lines, width) => [...lines, lines[lines.length - 1] + width], [0])

const knownWidths = new WeakMap<DocNode, number[]>()

/** The widths of the columns, in percent. */
export function columnWidths(table: DocNode): number[] {
  let widths = knownWidths.get(table)
  if (!widths) knownWidths.set(table, (widths = readWidths(table)))
  return [...widths]
}

function readWidths(table: DocNode): number[] {
  const { width: count, map } = TableMap.get(table)
  const shares = (widths: number[]): number[] => {
    const total = sum(widths)
    return widths.map((width) => (width / total) * 100)
  }
  const saved = String(table.attrs.columnSize ?? '')
    .split(',')
    .map(Number)
  if (saved.length === count && saved.every((width) => width > 0)) return shares(saved)

  // A table from elsewhere: its cells say how wide they are.
  const found: number[] = []
  const columnOf = new Map<number, number>()
  map.forEach((pos, index) => columnOf.has(pos) || columnOf.set(pos, index % count))
  table.forEach((row, start) =>
    row.forEach((cell, offset) => {
      const column = columnOf.get(start + 1 + offset)
      const widths = cell.attrs.colwidth as number[] | null | undefined
      if (column !== undefined) widths?.forEach((width, i) => (found[column + i] ||= width))
    })
  )
  const isKnown = found.length === count && !Array.from(found).some((width) => !(width > 0))
  return isKnown ? shares(found) : Array<number>(count).fill(100 / count)
}

export function readGrid(table: DocNode): Grid {
  const map = TableMap.get(table)
  const lines = linesOf(columnWidths(table))
  const cells = [...new Set(map.map)]
    // A row that is too short has no cell there. The first cell is at 1.
    .filter((pos) => pos > 0)
    .map((pos) => {
      const { left, right, top, bottom } = map.findCell(pos)
      return { left: lines[left], right: lines[right], top, bottom, node: table.nodeAt(pos)! }
    })
  const rows: Row[] = []
  table.forEach((row, _offset, index) => {
    rows.push({ top: index, bottom: index + 1, attrs: row.attrs })
  })
  return { table, cells, rows }
}

/** What a cell is, and not how it looks: another cell is one on its own, without a formula. */
const OWN = {
  colspan: 1,
  rowspan: 1,
  colwidth: null,
  [sheetNames.raw]: null,
  [sheetNames.computed]: null,
  [sheetNames.format]: null,
  [sheetNames.var]: null
}

/** A cell that looks as another one, with nothing in it. */
export function emptyCell(like: DocNode): DocNode {
  const line = like.firstChild
  const text = line?.isTextblock ? line.type.create({ ...line.attrs, uuid: null }) : null
  return like.type.createAndFill({ ...like.attrs, ...OWN }, text)!
}

export const isEmptyCell = (cell: DocNode): boolean =>
  cell.childCount === 1 && !!cell.firstChild?.isTextblock && cell.firstChild.content.size === 0

function uniqueLines(values: number[]): number[] {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted.filter((value, index) => index === 0 || !isSame(value, sorted[index - 1]))
}

/** The row between two lines: what it had, and as high as the parts it is made of. */
function rowAttrs(rows: Row[], top: number, bottom: number): Attrs | null {
  let height = 0
  let first: Attrs | null = null
  for (const row of rows) {
    const share = Math.min(bottom, row.bottom) - Math.max(top, row.top)
    if (share < NEAR) continue
    first ??= row.attrs
    height += ((row.attrs.height as number) || 0) * (share / (row.bottom - row.top))
  }
  return first && { ...first, height: height ? Math.round(height) : null }
}

/** The table of these cells. Without a cell there is none. */
export function writeGrid({ table, cells, rows }: Grid): {
  table: DocNode | null
  /** Where a cell starts, from the start of the table. */
  startOf: (cell: Cell | undefined) => number | null
} {
  const starts = new Map<Cell, number>()
  const startOf = (cell: Cell | undefined): number | null => (cell && starts.get(cell)) ?? null
  if (!cells.length) return { table: null, startOf }

  const columns = uniqueLines(cells.flatMap((cell) => [cell.left, cell.right]))
  const lines = uniqueLines(cells.flatMap((cell) => [cell.top, cell.bottom]))
  const indexIn = (all: number[], value: number): number => all.findIndex((x) => isSame(x, value))
  const [width, height] = [columns.length - 1, lines.length - 1]
  const taken = Array.from({ length: height }, () => Array<Cell | null>(width).fill(null))
  const spans = new Map<Cell, { colspan: number; rowspan: number }>()
  for (const cell of cells) {
    const [left, right] = [indexIn(columns, cell.left), indexIn(columns, cell.right)]
    const [top, bottom] = [indexIn(lines, cell.top), indexIn(lines, cell.bottom)]
    spans.set(cell, { colspan: right - left, rowspan: bottom - top })
    for (let y = top; y < bottom; y++) taken[y].fill(cell, left, right)
  }

  const rowType: NodeType = table.type.schema.nodes.tableRow
  let pos = 1
  const made = taken.map((places, y) => {
    pos += 1
    const inRow: DocNode[] = []
    places.forEach((cell, x) => {
      if (cell && (places[x - 1] === cell || taken[y - 1]?.[x] === cell)) return
      // A hole is filled, for a table has as many cells in each row.
      const node = cell
        ? cell.node.type.create(
            { ...cell.node.attrs, ...spans.get(cell), colwidth: null },
            cell.node.content,
            cell.node.marks
          )
        : emptyCell(cells[0].node)
      if (cell) starts.set(cell, pos)
      inRow.push(node)
      pos += node.nodeSize
    })
    pos += 1
    return rowType.create(rowAttrs(rows, lines[y], lines[y + 1]), inRow)
  })
  const total = columns[width] - columns[0]
  const widths = columns.slice(1).map((x, i) => round(((x - columns[i]) / total) * 100))
  const attrs = { ...table.attrs, columnSize: widths.join(',') }
  return { table: table.type.create(attrs, made, table.marks), startOf }
}

/** All that is at or after a line moves. What the line goes through gets longer. */
function openAt<T extends Area | Row>(items: T[], axis: Axis, at: number, size: number): T[] {
  const [start, end] = ENDS[axis]
  return items.map((item) => {
    const place = item as unknown as Record<string, number>
    if (!isBefore(at, place[end])) return item
    const from = isBefore(place[start], at) ? place[start] : place[start] + size
    return { ...item, [start]: from, [end]: place[end] + size }
  })
}

/** New rows or columns next to an area, that look as the one they are next to. */
export function insertLines(
  grid: Grid,
  axis: Axis,
  area: Area,
  side: 'before' | 'after',
  count: number
): { grid: Grid; added: Area } {
  const [start, end] = ENDS[axis]
  const at = side === 'before' ? area[start] : area[end]
  const edge = side === 'before' ? start : end
  const next = grid.cells.filter((cell) => isSame(cell[edge], at))
  // The narrowest is one column: the others may be merged.
  const size = axis === 'y' ? 1 : Math.min(...next.map((cell) => cell.right - cell.left))
  const added: Cell[] = []
  for (const cell of next) {
    for (let i = 0; i < count; i++) {
      const place = { [start]: at + i * size, [end]: at + (i + 1) * size }
      added.push({ ...cell, ...place, node: emptyCell(cell.node) })
    }
  }
  const rows = openAt(grid.rows, 'y', axis === 'y' ? at : Infinity, count)
  if (axis === 'y') {
    const like = grid.rows.find((row) => isSame(row[edge as 'top' | 'bottom'], at))!
    const attrs = { ...like.attrs, repeatHeader: false }
    for (let i = 0; i < count; i++) rows.push({ top: at + i, bottom: at + i + 1, attrs })
  }
  const whole = areaOf(grid.cells)
  return {
    grid: { ...grid, rows, cells: [...openAt(grid.cells, axis, at, count * size), ...added] },
    added: { ...whole, [start]: at, [end]: at + count * size }
  }
}

/** Takes away what is between two lines. */
export function removeLines(grid: Grid, axis: Axis, area: Area): Grid {
  const [start, end] = ENDS[axis]
  const [from, to] = [area[start], area[end]]
  const moved = (at: number): number =>
    isBefore(at, from) ? at : isBefore(at, to) ? from : at - (to - from)
  const close = <T extends Area | Row>(items: T[]): T[] =>
    items.flatMap((item) => {
      const place = item as unknown as Record<string, number>
      const [a, b] = [moved(place[start]), moved(place[end])]
      return isSame(a, b) ? [] : [{ ...item, [start]: a, [end]: b }]
    })
  return { ...grid, cells: close(grid.cells), rows: axis === 'y' ? close(grid.rows) : grid.rows }
}

export function areaOf(cells: Area[]): Area {
  return {
    left: Math.min(...cells.map((cell) => cell.left)),
    right: Math.max(...cells.map((cell) => cell.right)),
    top: Math.min(...cells.map((cell) => cell.top)),
    bottom: Math.max(...cells.map((cell) => cell.bottom))
  }
}

/** One cell of all those in an area, with what is in them. */
export function mergeArea(grid: Grid, area: Area): { grid: Grid; cell: Cell } | null {
  const inside = grid.cells.filter((cell) => isInside(cell, area))
  const isCut = grid.cells.some((cell) => isTouching(cell, area) && !isInside(cell, area))
  if (inside.length < 2 || isCut) return null
  const ordered = inside.sort((a, b) => a.top - b.top || a.left - b.left)
  const filled = ordered.filter((cell) => !isEmptyCell(cell.node))
  const { node } = ordered[0]
  const content = (filled.length ? filled : [ordered[0]]).flatMap((cell) => [
    ...cell.node.content.content
  ])
  const cell: Cell = { ...areaOf(inside), node: node.type.create(node.attrs, content) }
  return {
    grid: { ...grid, cells: [...grid.cells.filter((other) => !inside.includes(other)), cell] },
    cell
  }
}

/** Cuts a cell at some lines. What is in it stays in the first part. */
export function cutCell(
  grid: Grid,
  cell: Cell,
  at: { x?: number[]; y?: number[] }
): { grid: Grid; cells: Cell[] } {
  const xs = [cell.left, ...(at.x ?? []), cell.right]
  const ys = [cell.top, ...(at.y ?? []), cell.bottom]
  const cells: Cell[] = []
  ys.slice(1).forEach((bottom, y) =>
    xs.slice(1).forEach((right, x) => {
      const node = x || y ? emptyCell(cell.node) : cell.node
      cells.push({ left: xs[x], right, top: ys[y], bottom, node })
    })
  )
  return {
    grid: { ...grid, cells: [...grid.cells.filter((other) => other !== cell), ...cells] },
    cells
  }
}

/** Cuts a cell in equal parts. Lines that are there already are used. */
export function splitEvenly(
  grid: Grid,
  cell: Cell,
  columns: number,
  rows: number
): { grid: Grid; cells: Cell[] } {
  const parts = (from: number, to: number, count: number, axis: Axis): number[] => {
    const [start] = ENDS[axis]
    const known = uniqueLines(grid.cells.map((other) => other[start])).filter(
      (line) => isBefore(from, line) && isBefore(line, to)
    )
    if (known.length === count - 1) return known
    return Array.from({ length: count - 1 }, (_, i) => from + ((to - from) * (i + 1)) / count)
  }
  return cutCell(grid, cell, {
    x: parts(cell.left, cell.right, columns, 'x'),
    y: parts(cell.top, cell.bottom, rows, 'y')
  })
}

/** The two tables on both sides of a line. A cell the line goes through is cut. */
export function divide(grid: Grid, axis: Axis, at: number): [Grid, Grid] {
  const [start, end] = ENDS[axis]
  const cut = grid.cells.filter((cell) => isBefore(cell[start], at) && isBefore(at, cell[end]))
  const whole = cut.reduce((all, cell) => cutCell(all, cell, { [axis]: [at] }).grid, grid)
  const side = (isFirst: boolean): Grid => ({
    ...whole,
    cells: whole.cells.filter((cell) => isBefore(cell[start], at) === isFirst)
  })
  return [side(true), side(false)]
}

/** The rows become the columns. */
export function transpose(grid: Grid): Grid {
  const lines = uniqueLines(grid.cells.flatMap((cell) => [cell.left, cell.right]))
  const { bottom: count } = areaOf(grid.cells)
  const column = (at: number): number => lines.findIndex((line) => isSame(line, at))
  const cells = grid.cells.map((cell) => ({
    node: cell.node,
    left: (cell.top / count) * 100,
    right: (cell.bottom / count) * 100,
    top: column(cell.left),
    bottom: column(cell.right)
  }))
  const attrs = { ...grid.rows[0].attrs, height: null, repeatHeader: false }
  const rows = lines.slice(1).map((_, i) => ({ top: i, bottom: i + 1, attrs }))
  return { ...grid, cells, rows }
}

/**
 * Moves what is in the cells along their rows or columns, to close the area or to open it.
 * The cells stay: only what they hold goes to another one.
 */
export function shiftContent(
  grid: Grid,
  area: Area,
  axis: Axis,
  way: 'close' | 'open'
): { grid: Grid; lost: boolean } {
  const [start, end] = ENDS[axis]
  const other = ENDS[axis === 'x' ? 'y' : 'x'][0]
  const lanes = new Map<number, Cell[]>()
  for (const cell of grid.cells) {
    const isInLane = isTouching(cell, { ...area, [start]: area[start], [end]: Infinity })
    if (!isInLane || isBefore(cell[start], area[start])) continue
    const key = round(cell[other])
    lanes.set(key, [...(lanes.get(key) ?? []), cell])
  }
  const next = new Map<Cell, DocNode>()
  let lost = false
  for (const lane of lanes.values()) {
    lane.sort((a, b) => a[start] - b[start])
    const count = lane.filter((cell) => isBefore(cell[start], area[end])).length
    const step = way === 'close' ? count : -count
    lane.forEach((cell, index) => {
      const from = lane[index + step]
      next.set(cell, from ? from.node : emptyCell(cell.node))
    })
    if (way === 'open') lost ||= lane.slice(-count).some((cell) => !isEmptyCell(cell.node))
  }
  const cells = grid.cells.map((cell) => ({ ...cell, node: next.get(cell) ?? cell.node }))
  return { grid: { ...grid, cells }, lost }
}
