import { toPlainNumber } from '../../extensions/tiptap/CustomVarExtension/utils/sheetVariables.utils'

type ExportCell = {
  v?: unknown
  ct?: { fa?: string; t?: string }
  /** 1 on text entered with a leading apostrophe, or stored as text in an .xlsx. */
  qp?: number
  hl?: unknown
  f?: string
  [key: string]: unknown
}

/**
 * The number a cell's text stands for, or null when writing it as a number
 * would change what the text says. `+33612345678` and `1.10` are text: the
 * number would lose the plus sign or the last zero. Excel stores some decimals
 * with 17 digits (0.29 as 0.28999999999999998), so that form is a number too.
 * Excel keeps 15 significant digits: a longer whole number is an identifier (a
 * card or an account number).
 */
function toExactNumber(text: string): number | null {
  const number = toPlainNumber(text)
  if (number === null) return null
  const stored = number.toPrecision(17)
  if (text !== String(number) && (text !== stored || stored.endsWith('0'))) return null
  const digits = text.replace(/\D/g, '').replace(/^0+/, '')
  return text.includes('.') || digits.length <= 15 ? number : null
}

/**
 * The cell as fortune-excel must get it to write the right type. fortune-sheet
 * keeps typed and imported numbers as strings; the exporter writes a number
 * only when `ct.t` is "n" and any other string as text.
 */
function withExportType(cell: ExportCell | null | undefined): ExportCell | null | undefined {
  // The exporter writes a link as its text, whatever the type.
  if (!cell || typeof cell !== 'object' || cell.hl) return cell
  // Choosing the Text format for a number changes the type, not the value.
  if (typeof cell.v === 'number' && cell.ct?.fa === '@' && cell.ct.t === 's' && !cell.f) {
    return { ...cell, v: String(cell.v) }
  }
  if (typeof cell.v !== 'string') return cell
  const number = toExactNumber(cell.v)
  const type = cell.ct?.t
  if (type === 'n') {
    // Typed as a number, but reading it as one would lose what is shown:
    // 01234 or 1.10 in a text-format cell, or a word in a cell formatted as 0.00.
    const isText = cell.ct?.fa === '@' ? number === null : Number.isNaN(Number(cell.v))
    return isText ? { ...cell, ct: { ...cell.ct, t: 's' } } : cell
  }
  // Imported before the importer gave these cells their boolean.
  if (type === 'b' && (cell.v === '1' || cell.v === '0')) return { ...cell, v: cell.v === '1' }
  // No type at all: a plain decimal is a number unless marked as text.
  if (type || number === null || cell.ct?.fa === '@' || cell.qp === 1) return cell
  return { ...cell, v: number, ct: { fa: cell.ct?.fa || 'General', t: 'n' } }
}

/**
 * A .csv holds results, not formulas, and exceljs writes a formula whose result
 * is 0 or FALSE as an empty field: the cell goes out as its result alone.
 */
function withResultOnly(cell: ExportCell | null | undefined): ExportCell | null | undefined {
  return cell && typeof cell === 'object' && cell.f ? { ...cell, f: undefined } : cell
}

/**
 * The sheets to hand to fortune-excel, with every number typed as one. The
 * live workbook's own objects come in here: they are copied, never changed.
 */
export function prepareSheetsForExport<T>(sheets: T[], fileType: 'xlsx' | 'csv'): T[] {
  const prepare = (cell: ExportCell | null | undefined): ExportCell | null | undefined =>
    fileType === 'csv' ? withResultOnly(withExportType(cell)) : withExportType(cell)
  return sheets.map((sheet) => {
    const data = (sheet as { data?: unknown } | null)?.data
    if (!Array.isArray(data)) return sheet
    return {
      ...sheet,
      data: data.map((row) => (Array.isArray(row) ? row.map(prepare) : row))
    }
  })
}
