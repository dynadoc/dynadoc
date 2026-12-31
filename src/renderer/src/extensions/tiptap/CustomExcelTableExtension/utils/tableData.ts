/** The cells of a table, as an array of rows. Read once for each version of a table. */
import type { Node as DocNode } from '@tiptap/pm/model'
import { TableMap } from '@tiptap/pm/tables'
import { extensionAttributeNames as names } from './utils'
import { cellName, type Move, type Place } from './sheetFormula'

export interface SheetCell {
  text: string
  /** `=SUM(A1:A3)`, or null for a value. */
  formula: string | null
  format: string
  /** The variable that has the value of this cell. */
  variable: string | null
  /** What the formula last wrote. */
  computed: string | null
}
export interface SheetTable {
  name: string
  width: number
  height: number
  /** A place that a merged cell covers is null. */
  cells: (SheetCell | null)[][]
}
export interface DocTable extends SheetTable {
  /** Of each place, from the start of the table. */
  offsets: number[]
  /** The contents, that stay the same thing while they are moved. */
  contents: (object | null)[][]
}

const isFormula = (value: unknown): value is string =>
  typeof value === 'string' && value.trim().length > 1 && value.trim().startsWith('=')

const read = new WeakMap<DocNode, DocTable>()
export function readTable(table: DocNode): DocTable {
  const known = read.get(table)
  if (known) return known
  const { map, width, height } = TableMap.get(table)
  const cells: (SheetCell | null)[][] = []
  const contents: (object | null)[][] = []
  for (let y = 0; y < height; y++) {
    cells.push([])
    contents.push([])
    for (let x = 0; x < width; x++) {
      const offset = map[y * width + x]
      const isCovered =
        (x > 0 && map[y * width + x - 1] === offset) ||
        (y > 0 && map[(y - 1) * width + x] === offset)
      const node = isCovered ? null : table.nodeAt(offset)
      contents[y].push(node?.content ?? null)
      cells[y].push(
        node && {
          text: textOf(node),
          formula: isFormula(node.attrs[names.raw]) ? node.attrs[names.raw].trim() : null,
          format: node.attrs[names.format] ?? '',
          variable: node.attrs[names.var] ?? null,
          computed: node.attrs[names.computed] ?? null
        }
      )
    }
  }
  const data = {
    name: String(table.attrs[names.sheet] ?? ''),
    width,
    height,
    cells,
    contents,
    offsets: map
  }
  read.set(table, data)
  return data
}

const textOf = (cell: DocNode): string => {
  const text =
    cell.childCount === 1 ? cell.textContent : cell.textBetween(0, cell.content.size, ' ')
  return text.trim()
}

/** The tables of a file that is not open. */
export function readHtmlTables(html: string): SheetTable[] {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  return [...doc.querySelectorAll<HTMLTableElement>(`table[${names.sheet}]`)].map((table) => {
    const cells: (SheetCell | null)[][] = Array.from(table.rows, () => [])
    ;[...table.rows].forEach((row, y) => {
      let x = 0
      for (const cell of row.cells) {
        while (cells[y][x] !== undefined) x++
        for (let down = 0; down < cell.rowSpan && y + down < cells.length; down++) {
          for (let right = 0; right < cell.colSpan; right++) cells[y + down][x + right] = null
        }
        const formula = cell.getAttribute(names.raw)
        cells[y][x] = {
          text: (cell.textContent ?? '').trim(),
          formula: isFormula(formula) ? formula.trim() : null,
          format: cell.getAttribute(names.format) ?? '',
          variable: cell.getAttribute(names.var),
          computed: cell.getAttribute(names.computed)
        }
      }
    })
    const width = Math.max(0, ...cells.map((row) => row.length))
    return { name: table.getAttribute(names.sheet)!, width, height: cells.length, cells }
  })
}

/** Where the cells of a table went, or null when they are where they were. */
export function moveOf(before: DocTable, after: DocTable): Move | null {
  const isSameSize = before.width === after.width && before.height === after.height
  if (isSameSize) {
    let changed = 0
    before.contents.forEach((row, y) =>
      row.forEach((content, x) => {
        if (content !== after.contents[y][x]) changed++
      })
    )
    if (changed <= 1) return null
  }
  const places = new Map<object, Place>()
  after.contents.forEach((row, y) =>
    row.forEach((content, x) => {
      if (content) places.set(content, { x, y })
    })
  )
  const rows = Array.from({ length: before.height }, () => new Map<number, number>())
  const columns = Array.from({ length: before.width }, () => new Map<number, number>())
  let [found, turned, still] = [0, 0, 0]
  const vote = (votes: Map<number, number>, at: number): void =>
    void votes.set(at, (votes.get(at) ?? 0) + 1)
  before.contents.forEach((row, y) =>
    row.forEach((content, x) => {
      const place = content && (after.contents[y]?.[x] === content ? { x, y } : places.get(content))
      if (!place) return
      found++
      if (place.x === y && place.y === x) turned++
      if (place.x === x && place.y === y) still++
      vote(rows[y], place.y)
      vote(columns[x], place.x)
    })
  )
  if (!found) return null
  if (turned === found && still < found && before.width === after.height) {
    return { x: [], y: [], isTurned: true }
  }
  const x = elect(columns, after.width)
  const y = elect(rows, after.height)
  const isStill = (axis: (number | null)[]): boolean => axis.every((place, i) => place === i)
  return isStill(x) && isStill(y) ? null : { x, y, isTurned: false }
}

/** Where each line went: where most of its cells are. */
function elect(lines: Map<number, number>[], size: number): (number | null)[] {
  const places = lines.map((votes) => {
    let best: number | null = null
    for (const [at, count] of votes) if (best === null || count > votes.get(best)!) best = at
    return best
  })
  const taken = new Set(places)
  // A line where every cell was changed is still between the same two lines.
  places.forEach((place, i) => {
    if (place !== null) return
    const previous = i > 0 ? places[i - 1] : -1
    if (previous === null || previous + 1 >= size || taken.has(previous + 1)) return
    const next = places.slice(i).findIndex((other) => other !== null)
    const missing = next < 0 ? places.length - i : next
    const room = (next < 0 ? size : places[i + next]!) - previous - 1
    if (room < missing) return
    places[i] = previous + 1
    taken.add(previous + 1)
  })
  return places
}

/** `ABOVE`: the cells on that side of the formula, as a range. */
export function areaOf(
  area: string,
  { x, y }: Place,
  { width, height }: SheetTable
): string | null {
  const range = (x0: number, y0: number, x1: number, y1: number): string | null =>
    x1 < x0 || y1 < y0 ? null : `${cellName({ x: x0, y: y0 })}:${cellName({ x: x1, y: y1 })}`
  if (area === 'ABOVE') return range(x, 0, x, y - 1)
  if (area === 'BELOW') return range(x, y + 1, x, height - 1)
  if (area === 'LEFT') return range(0, y, x - 1, y)
  return range(x + 1, y, width - 1, y)
}
