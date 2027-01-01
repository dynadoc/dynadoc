/**
 * The text of a formula: what it refers to, and how that follows the cells.
 *
 * `=SUM(B2:B5) * Table2!C1 + [parts/costs.html]Table1!A1 + {rate}`: cells of its own table,
 * of another one of the file, of another file of the document, and a variable.
 */

export interface Place {
  x: number
  y: number
}
export interface Ref {
  /** The path from the folder of the document. Without one, it is the file of the formula. */
  file: string | null
  /** Without one, it is the table of the formula. */
  table: string | null
  from: Place
  to: Place | null
  /** `B:D`: whole columns. */
  isColumns: boolean
  /** The `$` of each part, as they were written. */
  fixed: string[]
}
/** The places of what the cells were in, now. Null is for the ones that are gone. */
export interface Move {
  x: (number | null)[]
  y: (number | null)[]
  /** Rows have become columns. */
  isTurned: boolean
}

const NAME = String.raw`[\p{L}_][\p{L}\p{N}_.]*`
const CELL = String.raw`\$?[A-Za-z]{1,3}\$?[1-9]\d{0,5}`
const COLUMN = String.raw`\$?[A-Za-z]{1,3}`
const PARTS = new RegExp(
  [
    String.raw`"(?:[^"]|"")*"?`,
    String.raw`\{([^{}]+)\}`,
    String.raw`(?<![\p{L}\p{N}_.$!'\]])(?:(?:'((?:[^']|'')+)'|((?:\[[^\]]+\])?${NAME}))!)?(?:(${CELL})(?::(${CELL}))?|(${COLUMN}):(${COLUMN}))(?![\p{L}\p{N}_(!.])`
  ].join('|'),
  'gu'
)

/** `=SUM(ABOVE)`: the cells on one side of the formula. */
export const TABLE_AREAS = ['ABOVE', 'LEFT', 'BELOW', 'RIGHT']
export const AREA_WORDS = new RegExp(String.raw`"[^"]*"|\b(${TABLE_AREAS.join('|')})\b(?!\()`, 'gi')
const TURNED: Record<string, string> = {
  ABOVE: 'LEFT',
  LEFT: 'ABOVE',
  BELOW: 'RIGHT',
  RIGHT: 'BELOW'
}

export function columnName(index: number): string {
  let name = ''
  for (let i = index + 1; i > 0; i = Math.floor((i - 1) / 26)) {
    name = String.fromCharCode(65 + ((i - 1) % 26)) + name
  }
  return name
}
const columnIndex = (name: string): number =>
  [...name.toUpperCase()].reduce((sum, letter) => sum * 26 + letter.charCodeAt(0) - 64, 0) - 1
export const cellName = ({ x, y }: Place): string => `${columnName(x)}${y + 1}`

function readPlace(text: string): { place: Place; fixed: [string, string] } {
  const [, fixedX, letters, fixedY, digits] = text.match(/^(\$?)([A-Za-z]+)(\$?)(\d*)$/)!
  return { place: { x: columnIndex(letters), y: Number(digits || 1) - 1 }, fixed: [fixedX, fixedY] }
}

/** Reads `Table2` or `[parts/costs.html]Table 1`. */
function readTable(text: string): { file: string | null; table: string } {
  const [, file, table] = text.match(/^(?:\[([^\]]+)\])?(.+)$/)!
  return { file: file ?? null, table }
}

/** The name of a table in a formula, with quotes when it needs them. */
export function tablePrefix(file: string | null, table: string | null): string {
  if (!table) return ''
  const name = `${file ? `[${file}]` : ''}${table}`
  const isPlain = new RegExp(`^${NAME}$`, 'u').test(table) && !/['\s]/.test(file ?? '')
  return `${isPlain ? name : `'${name.replace(/'/g, "''")}'`}!`
}

export function writeRef(ref: Ref): string {
  const [a = '', b = '', c = '', d = ''] = ref.fixed
  const write = ({ x, y }: Place, fixedX: string, fixedY: string): string =>
    `${fixedX}${columnName(x)}${ref.isColumns ? '' : `${fixedY}${y + 1}`}`
  const end = ref.to ? `:${write(ref.to, c, d)}` : ''
  return `${tablePrefix(ref.file, ref.table)}${write(ref.from, a, b)}${end}`
}

/** Goes through a formula. What is not given back differently stays as it was written. */
export function mapFormula(
  formula: string,
  { ref: onRef, name: onName }: { ref?: (ref: Ref) => string; name?: (name: string) => string }
): string {
  return formula.replace(PARTS, (all, name, quoted, plain, from, to, firstColumn, lastColumn) => {
    if (name !== undefined) return onName ? onName(name.trim()) : all
    if (all.startsWith('"') || !onRef) return all
    const prefix = quoted?.replace(/''/g, "'") ?? plain
    const isColumns = !!firstColumn
    const [start, end] = [from ?? firstColumn, to ?? lastColumn]
    const first = readPlace(start)
    const last = end ? readPlace(end) : null
    return onRef({
      ...(prefix ? readTable(prefix) : { file: null, table: null }),
      from: first.place,
      to: last?.place ?? null,
      isColumns,
      fixed: [...first.fixed, ...(last?.fixed ?? [])]
    })
  })
}

export function refsOf(formula: string): Ref[] {
  const refs: Ref[] = []
  mapFormula(formula, {
    ref: (ref) => {
      refs.push(ref)
      return ''
    }
  })
  return refs
}

const isRising = (places: (number | null)[]): boolean => {
  const left = places.filter((place) => place !== null)
  return left.every((place, i) => i === 0 || place > left[i - 1])
}

/** `from`..`to` on one axis, after a move. A range gets shorter when a part of it is gone. */
function moveRange(places: (number | null)[], from: number, to: number): [number, number] | null {
  // Rows that changed places: the range is about where they are, not which ones.
  if (!isRising(places)) return [from, to]
  const [start, end] = from <= to ? [from, to] : [to, from]
  let [first, last]: (number | null | undefined)[] = [places[start], places[end]]
  for (let i = start + 1; first === null && i <= end; i++) first = places[i]
  for (let i = end - 1; last === null && i >= start; i--) last = places[i]
  if (first === null || last === null) return null
  return [first ?? start, last ?? end]
}

/** One cell on one axis. In rows that changed places, only the row of the formula is followed. */
function moveOne(places: (number | null)[], at: number, own: number | null): number | null {
  if (!isRising(places) && at !== own) return at
  const next = places[at]
  return next === undefined ? at : next
}

/** The formula after the cells of a table went to other places. */
export function followMove(
  formula: string,
  move: Move,
  /** Where the formula was, when it is in that same table. */
  own: Place | null,
  isAbout: (ref: Ref) => boolean
): string {
  const text =
    move.isTurned && own
      ? formula.replace(AREA_WORDS, (all, area) => (area ? TURNED[area.toUpperCase()] : all))
      : formula
  return mapFormula(text, {
    ref: (ref) => {
      if (!isAbout(ref)) return writeRef(ref)
      const { from, to } = ref
      if (move.isTurned) {
        if (ref.isColumns) return '#REF!'
        const turn = ({ x, y }: Place): Place => ({ x: y, y: x })
        return writeRef({ ...ref, from: turn(from), to: to && turn(to) })
      }
      if (!to) {
        const x = moveOne(move.x, from.x, own?.x ?? null)
        const y = moveOne(move.y, from.y, own?.y ?? null)
        return x === null || y === null ? '#REF!' : writeRef({ ...ref, from: { x, y } })
      }
      const isRow = own !== null && from.y === to.y && from.y === own.y && !ref.isColumns
      const x = moveRange(move.x, from.x, to.x)
      const row = isRow ? moveOne(move.y, from.y, own.y) : null
      const y = ref.isColumns
        ? [0, 0]
        : isRow
          ? row === null
            ? null
            : [row, row]
          : moveRange(move.y, from.y, to.y)
      if (!x || !y) return '#REF!'
      return writeRef({ ...ref, from: { x: x[0], y: y[0] }, to: { x: x[1], y: y[1] } })
    }
  })
}

/** The formula with another name for one table. */
export const renameTable = (formula: string, to: string, isAbout: (ref: Ref) => boolean): string =>
  mapFormula(formula, {
    ref: (ref) => writeRef(isAbout(ref) ? { ...ref, table: to } : ref)
  })

/** True where a formula waits for a value, so a click on a cell writes its name there. */
export const isWaiting = (formula: string, caret: number): boolean =>
  formula.startsWith('=') && /[=+\-*/^&<>,;(:]\s*$/.test(formula.slice(0, caret))
