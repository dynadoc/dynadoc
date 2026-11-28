/**
 * How "Replace all worksheets" hands an imported workbook to fortune-sheet.
 *
 * fortune-sheet's `updateSheet` replaces a sheet only when it already knows
 * its id; any other sheet is appended. Imported sheets carry the ids of the
 * .xlsx ("1", "2", ...), never the grid's own ("sheet-1"), so the import used
 * to add them as extra tabs and leave the empty first sheet in front: an empty
 * grid and no error (dynadoc#131).
 *
 * The plan below gives the first imported sheet the id of the sheet on screen,
 * so it replaces that sheet in place and is the one shown, gives the others
 * ids the workbook does not use, and lists the old sheets to delete after.
 * Sheets are passed as a 2-D `data` matrix: with `data`, `updateSheet` swaps
 * the whole sheet (name and settings included); with `celldata` it would only
 * swap the cells and keep the old sheet's name.
 *
 * No imports on purpose, so a smoke test can compile it alone.
 */

type Cell = { r: number; c: number; v: unknown }
type ImportedSheet = {
  id?: string
  name?: string
  celldata?: Cell[]
  data?: unknown[][]
  [key: string]: unknown
}
type ExistingSheet = { id?: string }

export type ReplaceAllPlan = {
  /** For `updateSheet`, in tab order; the first one replaces the sheet on screen. */
  sheets: ImportedSheet[]
  /** Old sheets to delete once the new ones are in. */
  deleteIds: string[]
  /**
   * Imported id to the id the sheet got. fortune-excel sets column widths and
   * row heights a moment after the import, by the imported ids.
   */
  idMap: Record<string, string>
}

/** The sheet's cells as the dense matrix `updateSheet` takes as `data`. */
export function celldataToData(celldata: Cell[] | undefined): unknown[][] {
  const cells = Array.isArray(celldata) ? celldata : []
  let rows = 1
  let columns = 1
  for (const cell of cells) {
    rows = Math.max(rows, cell.r + 1)
    columns = Math.max(columns, cell.c + 1)
  }
  const data: unknown[][] = Array.from({ length: rows }, () => Array(columns).fill(null))
  for (const cell of cells) data[cell.r][cell.c] = cell.v
  return data
}

export function planReplaceAll(
  existingSheets: ExistingSheet[],
  currentSheetId: string | null | undefined,
  importedSheets: ImportedSheet[]
): ReplaceAllPlan {
  // Nothing imported: keep the workbook as it is rather than empty it.
  if (!importedSheets.length) return { sheets: [], deleteIds: [], idMap: {} }
  const existingIds = existingSheets.map((sheet) => sheet?.id).filter(Boolean) as string[]
  const keepId = currentSheetId || existingIds[0] || importedSheets[0]?.id || 'sheet-1'
  const taken = new Set<string>([...existingIds, keepId])
  let counter = 0
  const freshId = (wanted?: string): string => {
    if (wanted && !taken.has(wanted)) {
      taken.add(wanted)
      return wanted
    }
    let id = ''
    do {
      counter += 1
      id = `imported-${counter}`
    } while (taken.has(id))
    taken.add(id)
    return id
  }

  const sheets = importedSheets.map((sheet, index) => {
    const { celldata, ...rest } = sheet
    const id = index === 0 ? keepId : freshId(sheet.id)
    return {
      ...rest,
      id,
      // The grid rebuilds its formula map from calcChain when it mounts, so
      // every entry must name the sheet's new id, or after a reopen the
      // sheet's formulas stop recomputing. (PR #159's withSheetId does the
      // same; keep one helper when both are in.)
      ...(Array.isArray(rest.calcChain)
        ? {
            calcChain: (rest.calcChain as Array<Record<string, unknown>>).map((item) => ({
              ...item,
              id
            }))
          }
        : {}),
      name: sheet.name || `Sheet${index + 1}`,
      order: index,
      status: index === 0 ? 1 : 0,
      data: Array.isArray(sheet.data) && sheet.data.length ? sheet.data : celldataToData(celldata)
    }
  })

  const kept = new Set(sheets.map((sheet) => sheet.id))
  const deleteIds = existingIds.filter((id) => !kept.has(id))
  const idMap: Record<string, string> = {}
  importedSheets.forEach((sheet, index) => {
    if (sheet.id) idMap[sheet.id] = sheets[index].id
  })
  return { sheets, deleteIds, idMap }
}

type SheetMethods = {
  updateSheet?: (sheets: ImportedSheet[]) => unknown
  deleteSheet?: (options: { id: string }) => unknown
}

/**
 * Applies a plan to the grid. The old sheets go first: deleteSheet shifts the
 * order of every sheet after the deleted one, so deleting after the new
 * sheets are in scrambled their tab order. None of the deleted sheets is the
 * one on screen, which the first imported sheet then replaces in place.
 */
export function applyReplaceAll(methods: SheetMethods, plan: ReplaceAllPlan): void {
  if (!plan.sheets.length) return
  for (const id of plan.deleteIds) methods.deleteSheet?.({ id })
  methods.updateSheet?.(JSON.parse(JSON.stringify(plan.sheets)))
}
