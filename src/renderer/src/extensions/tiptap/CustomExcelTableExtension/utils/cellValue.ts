/** What the text of a cell is worth, and how a number is shown. */
import type { RawCellContent } from 'hyperformula'
import { numberIn } from '../../CustomTableExtension/tableCommands'

const NUMBER = /^[\s(+-]*\p{Sc}?[\s\d.,'’]*\d[\s\d.,'’]*(?:\p{Sc}|円|元)?\s*%?\s*\)?$/u
const DATE = /^\d{4}[-/]\d{1,2}[-/]\d{1,2}$/

/** What a text is for a calculation: a number, a date or a text. */
export function valueOf(text: string): RawCellContent {
  if (!text) return null
  if (DATE.test(text)) return text.replace(/\//g, '-')
  const number = NUMBER.test(text) ? numberIn(text) : NaN
  // Not a formula, whatever is written there.
  if (Number.isNaN(number)) return `'${text}`
  return text.includes('%') ? number / 100 : number
}

export const NUMBER_FORMATS = ['0', '0.00', '#,##0', '#,##0.00', '0%', '0.00%']

/** A number as a pattern shows it: `#,##0.00`, `0%`. */
export function formatNumber(value: number, pattern: string): string {
  if (!pattern) return String(Number(value.toPrecision(12)))
  const decimals = pattern.match(/\.(0+)/)?.[1].length ?? 0
  return new Intl.NumberFormat('en-US', {
    style: pattern.endsWith('%') ? 'percent' : 'decimal',
    useGrouping: pattern.includes(','),
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals
  }).format(value)
}
