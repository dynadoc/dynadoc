/**
 * The selection a sheet starts with, before anyone clicks in the grid.
 *
 * When its grid mounts, fortune-sheet 1.0.4 (SheetOverlay) gives a sheet that
 * has no `luckysheet_select_save` the selection `{ row: [0], column: [0] }`.
 * With no end row or column, the name box reads `A1:NaN` and `getSelection()`
 * returns `row: [0, null]` until the first click (dynadoc#134). A sheet that
 * already has a selection is left alone by that code, so every sheet handed to
 * the Workbook gets a complete one: A1, unless it carries a valid one. The name
 * box also needs the focused cell (`row_focus`, `column_focus`), or it is empty.
 */

type Range = { row?: unknown; column?: unknown; row_focus?: unknown; column_focus?: unknown }

const isBound = (pair: unknown): boolean =>
  Array.isArray(pair) && pair.length === 2 && pair.every((n) => Number.isFinite(n))

function isCompleteSelection(selection: unknown): boolean {
  return (
    Array.isArray(selection) &&
    selection.length > 0 &&
    selection.every(
      (range: Range) =>
        isBound(range?.row) &&
        isBound(range?.column) &&
        Number.isFinite(range?.row_focus) &&
        Number.isFinite(range?.column_focus)
    )
  )
}

export function withInitialSelection<T>(sheets: T[]): T[] {
  return sheets.map((sheet) => {
    const selection = (sheet as { luckysheet_select_save?: unknown })?.luckysheet_select_save
    if (isCompleteSelection(selection)) return sheet
    return {
      ...sheet,
      luckysheet_select_save: [{ row: [0, 0], column: [0, 0], row_focus: 0, column_focus: 0 }]
    }
  })
}
