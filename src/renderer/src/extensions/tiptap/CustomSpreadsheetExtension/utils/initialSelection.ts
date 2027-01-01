/**
 * The selection a sheet starts with, before anyone clicks in the grid.
 *
 * When a sheet is shown, fortune-sheet 1.0.4 (SheetOverlay) gives it the
 * selection `{ row: [0], column: [0] }` if it has no `luckysheet_select_save`.
 * With no end row or column, the name box reads `A1:NaN` and `getSelection()`
 * returns `row: [0, null]` until the first click (dynadoc#134). A sheet that
 * already has a selection is left alone by that code, so every sheet that
 * reaches the Workbook gets a complete one: A1, unless it carries a valid one.
 * The name box also needs the focused cell (`row_focus`, `column_focus`), or
 * it is empty.
 *
 * Sheets reach the Workbook three ways: its initial `data`, `updateSheet`
 * (imports, read-only sync) and `addSheet` (the + tab). The first two take
 * `withInitialSelection`; the last goes through the `beforeAddSheet` hook,
 * which can only change the new sheet in place: `seedInitialSelection`.
 */

type Range = { row?: unknown; column?: unknown; row_focus?: unknown; column_focus?: unknown }
type WithSelection = { luckysheet_select_save?: unknown }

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

const a1 = (): Range[] => [{ row: [0, 0], column: [0, 0], row_focus: 0, column_focus: 0 }]

/** Copies of the sheets, each with a complete selection. The sheets passed in are not changed. */
export function withInitialSelection<T>(sheets: T[]): T[] {
  return sheets.map((sheet) => {
    if (isCompleteSelection((sheet as WithSelection)?.luckysheet_select_save)) return sheet
    return { ...sheet, luckysheet_select_save: a1() }
  })
}

/** Gives this sheet a complete selection, in place, if it has none. */
export function seedInitialSelection(sheet: WithSelection | null | undefined): void {
  if (!sheet || isCompleteSelection(sheet.luckysheet_select_save)) return
  sheet.luckysheet_select_save = a1()
}
