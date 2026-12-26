// Defined names of an imported .xlsx inside a FortuneSheet workbook.
//
// FortuneSheet has no named ranges: a cell whose formula uses a name computes
// the formula with the name written out, and keeps the user's formula in extra
// cell keys (services/conversion/xlsxImportFidelity.ts). The import does that
// for the formulas of the file. This hook does the rest, the same way as
// useSheetVariables.tsx does for `@variables`:
// - the formula bar and the cell editor show the formula with its names;
// - a formula typed or edited with a name of the workbook computes, and is
//   written back with the name on export;
// - Enter after a name commits the formula, where FortuneSheet would insert the
//   function its list still offers (TANH after `=TauxTVA`, RATE after `=Rate`).
import React, { useCallback, useEffect, useRef } from 'react'
import {
  cellForNamedFormula,
  collectKeptNames,
  namedFormulaOf,
  type FortuneCellValue,
  type FortuneSheetLike,
  type XlsxDefinedName
} from '../../../../../services/conversion/xlsxImportFidelity'
import { showCellSource } from '../../utils/showCellSource'
import { writeAfterCommit } from '../../utils/writeAfterCommit'

// The part of FortuneSheet's workbook API used here.
type WorkbookApi = {
  getSheet?: () => FortuneSheetLike
  getAllSheets?: () => FortuneSheetLike[]
  activateSheet?: (options: { id: string }) => void
  getSelection?: () => { row?: number[]; column?: number[] }[] | undefined
  setCellValue: (row: number, column: number, value: object) => void
  applyOp?: (ops: { op: string; path: string[]; value: unknown }[]) => void
}

type Options = {
  workbookRef: React.MutableRefObject<WorkbookApi | null>
  containerRef: React.MutableRefObject<HTMLDivElement | null>
  /** The grid is mounted. */
  ready: boolean
  readOnly?: boolean
  /** Names held outside the grid, for when the copy kept on A1 was cleared. */
  baseNamesRef?: React.MutableRefObject<XlsxDefinedName[]>
}

/** Returns the `beforeUpdateCell` hook to give to the Workbook. */
export function useDefinedNames({
  workbookRef,
  containerRef,
  ready,
  readOnly,
  baseNamesRef
}: Options): (row: number, column: number, value: unknown) => boolean {
  const readOnlyRef = useRef(readOnly)
  readOnlyRef.current = readOnly

  useEffect(() => {
    if (!ready || readOnly) return undefined
    return showCellSource(containerRef.current, () => {
      const workbook = workbookRef.current
      const selection = workbook?.getSelection?.()?.[0]
      const row = selection?.row?.[0]
      const column = selection?.column?.[0]
      if (row === undefined || column === undefined) return null
      const sheet = workbook?.getSheet?.()
      return namedFormulaOf(sheet?.data?.[row]?.[column], sheet?.name)
    })
  }, [ready, readOnly])

  // The grid's own list first: the first match wins.
  const namesOf = (sheets: FortuneSheetLike[]): XlsxDefinedName[] => [
    ...collectKeptNames(sheets),
    ...(baseNamesRef?.current || [])
  ]
  const namesOfRef = useRef(namesOf)
  namesOfRef.current = namesOf

  useEffect(() => {
    const root = containerRef.current
    if (!ready || readOnly || !root) return undefined
    // Before FortuneSheet's own handler, which picks the active function.
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Enter') return
      const active = root.querySelector<HTMLElement>('.luckysheet-formula-search-item-active')
      const editor = root.querySelector('#luckysheet-rich-text-editor')
      const caret = window.getSelection()
      if (!active || !editor || !caret?.anchorNode || !editor.contains(caret.anchorNode)) return
      const before = document.createRange()
      before.setStart(editor, 0)
      before.setEnd(caret.anchorNode, caret.anchorOffset)
      const word = /[\p{L}\p{N}_.\\]*$/u.exec(before.toString())?.[0].toUpperCase() || ''
      // The list keeps its last matches once the word typed matches nothing.
      const matches = word !== '' && (active.dataset.func || '').includes(word)
      const isName = (): boolean =>
        namesOfRef
          .current(workbookRef.current?.getAllSheets?.() || [])
          .some((n) => n.name.toUpperCase() === word)
      if (!matches || isName()) active.classList.remove('luckysheet-formula-search-item-active')
    }
    root.addEventListener('keydown', onKeyDown, true)
    return () => root.removeEventListener('keydown', onKeyDown, true)
  }, [ready, readOnly])

  // Runs inside FortuneSheet's state update: see writeAfterCommit.
  return useCallback((row, column, value) => {
    const workbook = workbookRef.current
    if (readOnlyRef.current || !workbook) return true
    if (typeof value !== 'string' || !value.startsWith('=')) return true
    const sheets = workbook.getAllSheets?.() || []
    const names = namesOfRef.current(sheets)
    if (!names.length) return true
    const sheet = workbook.getSheet?.()
    const next = cellForNamedFormula(
      value,
      names,
      sheet?.name,
      sheets.map((s) => s.name)
    )
    if (!next) return true
    const cell: FortuneCellValue | null | undefined = sheet?.data?.[row]?.[column]
    // Edited and left as it was: nothing to write.
    const unchanged = cell?.f === next.f && namedFormulaOf(cell, sheet?.name) === value
    writeAfterCommit(workbookRef, (current) => {
      // A list of functions left open by the name would show in the next edit.
      current.applyOp?.([{ op: 'replace', path: ['functionCandidates'], value: [] }])
      if (!unchanged) current.setCellValue(row, column, next)
    })
    return false
  }, [])
}
