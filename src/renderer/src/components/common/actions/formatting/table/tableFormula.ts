/** Formulas of a table, as in a sheet: `=SUM(ABOVE)`, `=A1*B2`. */
import type { Node as DocNode } from '@tiptap/pm/model'
import { TableMap } from '@tiptap/pm/tables'
import { numberIn } from '../../../../../extensions/tiptap/CustomTableExtension/tableCommands'

export const FUNCTIONS = ['SUM', 'AVERAGE', 'MAX', 'MIN', 'COUNT', 'PRODUCT', 'ROUND', 'IF', 'ABS']
export const TABLE_AREAS = ['ABOVE', 'LEFT', 'BELOW', 'RIGHT']
export const NUMBER_FORMATS = ['0', '0.00', '#,##0', '#,##0.00', '0%', '0.00%']

export function columnName(index: number): string {
  let name = ''
  for (let i = index + 1; i > 0; i = Math.floor((i - 1) / 26)) {
    name = String.fromCharCode(65 + ((i - 1) % 26)) + name
  }
  return name
}

interface Place {
  x: number
  y: number
}

/** The area of a word, as a range: the cells on that side of the formula. */
function rangeOf(word: string, { x, y }: Place, { width, height }: TableMap): string | null {
  const range = (x0: number, y0: number, x1: number, y1: number): string | null =>
    x1 < x0 || y1 < y0 ? null : `${columnName(x0)}${y0 + 1}:${columnName(x1)}${y1 + 1}`
  if (word === 'ABOVE') return range(x, 0, x, y - 1)
  if (word === 'BELOW') return range(x, y + 1, x, height - 1)
  if (word === 'LEFT') return range(0, y, x - 1, y)
  return range(x + 1, y, width - 1, y)
}

function format(value: number, pattern: string): string {
  const decimals = pattern.match(/\.(0+)/)?.[1].length ?? (pattern ? 0 : null)
  const isPercent = pattern.endsWith('%')
  if (!pattern) return String(Math.round(value * 1e6) / 1e6)
  return new Intl.NumberFormat('en-US', {
    style: isPercent ? 'percent' : 'decimal',
    useGrouping: pattern.includes(','),
    minimumFractionDigits: decimals ?? 0,
    maximumFractionDigits: decimals ?? 6
  }).format(value)
}

/** The result as a text, or null when the formula cannot be read. */
export async function computeFormula(
  table: DocNode,
  place: Place,
  formula: string,
  pattern = ''
): Promise<string | null> {
  const map = TableMap.get(table)
  const words = new RegExp(`\\b(${TABLE_AREAS.join('|')})\\b`, 'gi')
  let isMissing = false
  const text = formula
    .trim()
    .replace(/^=?/, '=')
    .replace(words, (word) => {
      const range = rangeOf(word.toUpperCase(), place, map)
      isMissing ||= !range
      return range ?? '0'
    })
  if (isMissing || text.length < 2) return null
  const { default: HyperFormula } = await import('hyperformula')
  const rows = Array.from({ length: map.height }, (_, y) =>
    Array.from({ length: map.width }, (__, x) => {
      const offset = map.map[y * map.width + x]
      const isCopy =
        (x > 0 && map.map[y * map.width + x - 1] === offset) ||
        (y > 0 && map.map[(y - 1) * map.width + x] === offset)
      if (isCopy || (x === place.x && y === place.y)) return null
      const content = table.nodeAt(offset)?.textContent.trim() ?? ''
      const number = numberIn(content)
      // Not a formula, whatever is written there.
      return Number.isNaN(number) || /[a-z]/i.test(content) ? `'${content}` : number
    })
  )
  const engine = HyperFormula.buildFromArray(rows, { licenseKey: 'gpl-v3' })
  try {
    const result = engine.calculateFormula(text, 0)
    if (typeof result === 'number') return format(result, pattern)
    return typeof result === 'string' || typeof result === 'boolean' ? String(result) : null
  } catch {
    return null
  } finally {
    engine.destroy()
  }
}
