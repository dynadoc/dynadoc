import type { MutableRefObject } from 'react'

// The part of fortune-sheet's workbook API used here.
type SheetSwitchApi = {
  getSheet?: () => { id?: string } | undefined
  getAllSheets?: () => { id?: string }[]
  activateSheet?: (options: { id: string }) => void
}

/**
 * Runs `write` once fortune-sheet has finished committing a cell, on the sheet
 * the cell is in. For a `beforeUpdateCell` hook, which runs inside that commit.
 *
 * The commit may also change the sheet shown: the + tab commits the cell being
 * edited and adds a sheet in one update. fortune-sheet computes and writes a
 * formula on the current sheet only, whatever id it is given, and throws on a
 * sheet whose grid is not built yet, which takes the whole workbook down. So
 * the sheet of the cell is made current for the write. Both switches and the
 * write are one React update: the sheet shown does not change. `switched`
 * tells `write` that it is in that case.
 */
export function writeAfterCommit<Api extends SheetSwitchApi>(
  workbookRef: MutableRefObject<Api | null>,
  write: (workbook: Api, sheetId: string | undefined, switched: boolean) => void
): void {
  const committing = workbookRef.current
  const sheetId = committing?.getSheet?.()?.id

  const run = (attemptsLeft: number): void => {
    const workbook = workbookRef.current
    // The ref gets a new API object each time the workbook has rendered a
    // change: until then, the sheet it gives as current is the old one.
    if (workbook === committing && attemptsLeft > 0) {
      setTimeout(() => run(attemptsLeft - 1), 10)
      return
    }
    if (!workbook) return
    const shown = workbook.getSheet?.()?.id
    if (!sheetId || !shown || shown === sheetId) {
      write(workbook, sheetId, false)
      return
    }
    if (!workbook.getAllSheets?.().some((sheet) => sheet.id === sheetId)) return
    workbook.activateSheet?.({ id: sheetId })
    write(workbook, sheetId, true)
    workbook.activateSheet?.({ id: shown })
  }
  setTimeout(() => run(20))
}
