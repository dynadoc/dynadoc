import { toPlainNumber } from '../../extensions/tiptap/CustomVarExtension/utils/sheetVariables.utils'

type ExportCell = {
  v?: unknown
  ct?: { fa?: string; t?: string }
  /** 1 on text entered with a leading apostrophe, or stored as text in an .xlsx. */
  qp?: number
  hl?: unknown
  [key: string]: unknown
}

/**
 * The number a cell's text stands for, or null when it is not a plain decimal
 * or when the number would lose digits. Excel keeps 15 significant digits: a
 * longer whole number is an identifier (a card or an account number), a longer
 * decimal is a computed value if the number prints the same.
 */
function toExactNumber(value: string): number | null {
  const number = toPlainNumber(value)
  if (number === null) return null
  const text = value.trim()
  const digits = text.replace(/\D/g, '').replace(/^0+/, '')
  if (digits.length <= 15) return number
  return text.includes('.') && String(number) === text ? number : null
}

/**
 * The cell as fortune-excel must get it to write the right type. fortune-sheet
 * keeps typed and imported numbers as strings; the exporter writes a number
 * only when `ct.t` is "n" and any other string as text.
 */
function withExportType(cell: ExportCell | null | undefined): ExportCell | null | undefined {
  // The exporter writes a link as its text, whatever the type.
  if (!cell || typeof cell !== 'object' || typeof cell.v !== 'string' || cell.hl) return cell
  const number = toExactNumber(cell.v)
  const type = cell.ct?.t
  if (type === 'n') {
    // Typed as a number, but reading it as one would lose what is shown:
    // 01234 in a text-format cell, or a word in a cell formatted as 0.00.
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
 * The sheets to hand to fortune-excel, with every number typed as one. The
 * live workbook's own objects come in here: they are copied, never changed.
 */
export function prepareSheetsForExport<T>(sheets: T[]): T[] {
  return sheets.map((sheet) => {
    const data = (sheet as { data?: unknown } | null)?.data
    if (!Array.isArray(data)) return sheet
    return {
      ...sheet,
      data: data.map((row) => (Array.isArray(row) ? row.map(withExportType) : row))
    }
  })
}
