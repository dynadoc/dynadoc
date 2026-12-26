// What a spreadsheet document stores of its workbook, in the Yjs map
// "snapshot": `sheets`, and `version`, the shape those sheets have.
//
// Version 1, which has no `version` key, kept only id, name, status and
// celldata, so sizes, images, validation and the rest were gone after a reload
// (dynadoc#164), the sheet's list of merges (config.merge) included: merged
// cells were still drawn as one, from the `mc` each cell keeps. Version 2 is the
// whole fortune-sheet sheet object, less what belongs to the open grid. Version
// 1 sheets are valid fortune-sheet sheets with nothing but cells: they load as
// they are, and the next save writes them as version 2.
//
// No import, so a smoke test can bundle it alone.
// tests/smoke/spreadsheet-import-plan.test.mjs runs it.

export const SHEET_SNAPSHOT_VERSION = 2

type CellEntry = { r: number; c: number; v: unknown }
export type LiveSheet = {
  data?: unknown[][]
  celldata?: CellEntry[]
  [key: string]: unknown
}

// Kept out: each reader's own selection, clipboard range and scroll position,
// and calcChain, which the calculation run on every open rebuilds.
const RUNTIME_KEYS = [
  'luckysheet_select_save',
  'luckysheet_selection_range',
  'scrollLeft',
  'scrollTop',
  'calcChain'
]

/** The cells of the grid's matrix, without the results of formulas. */
function dataToCelldata(data: unknown[][]): CellEntry[] {
  const celldata: CellEntry[] = []
  for (let r = 0; r < data.length; r++) {
    const row = data[r]
    if (!row) continue
    for (let c = 0; c < row.length; c++) {
      const cell = row[c] as { f?: string } | null | undefined
      if (cell == null) continue
      celldata.push({ r, c, v: cell.f ? { ...cell, v: undefined } : cell })
    }
  }
  return celldata
}

/**
 * The stored sheets, each with its place in the tabs. A new document's first
 * sheet and the sheets of version 1 have no `order`, and the grid puts such a
 * sheet after the ones added since, which do have one: the list's own order is
 * the right one.
 */
export function withTabOrder<T extends { order?: unknown }>(sheets: T[]): T[] {
  return sheets.map((sheet, order) => (sheet.order == null ? { ...sheet, order } : sheet))
}

/** The sheets as the snapshot stores them, from the grid's getAllSheets(). */
export function toSheetSnapshot(sheets: LiveSheet[]): LiveSheet[] {
  return sheets.map(({ data, ...sheet }) => {
    for (const key of RUNTIME_KEYS) delete sheet[key]
    // A sheet the grid has not opened yet (a copy) still has its celldata.
    if (!data?.length) return { ...sheet, celldata: sheet.celldata ?? [] }
    return {
      ...sheet,
      // The size of the grid now: rows may have come or gone since the import.
      row: data.length,
      column: data[0]?.length ?? 0,
      celldata: dataToCelldata(data)
    }
  })
}
