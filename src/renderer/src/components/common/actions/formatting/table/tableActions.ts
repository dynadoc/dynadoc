/** The actions of the table tabs, menus and dialogs, on the table of the active editor. */
import { get } from 'svelte/store'
import { _, locale } from 'svelte-i18n'
import toast from 'svelte-hot-french-toast'
import type { Editor } from '@tiptap/core'
import type { Command } from '@tiptap/pm/state'
import { TableMap } from '@tiptap/pm/tables'
import {
  calculate,
  distributeColumns,
  distributeRows,
  mergeSelected,
  selectedCells,
  setBorders,
  setCellAttrs,
  setColumnWidth,
  setRowAttrs,
  setTableAttrs,
  sizeColumns,
  sortRows,
  splitTable,
  tablePlace,
  toggleRepeatHeader,
  transposeTable,
  unmerge,
  writeCell,
  type BorderPlace,
  type Calculation,
  type SortKey,
  type TablePlace
} from '../../../../../extensions/tiptap/CustomTableExtension/tableCommands'
import {
  hasGridlines,
  naturalWidths,
  roomOf,
  rowHeights,
  setControlLabels,
  setControls,
  shownTable,
  tableMode,
  type TableMode
} from '../../../../../extensions/tiptap/CustomTableExtension/TableControls'
import {
  NO_STYLE,
  type TextDirection
} from '../../../../../extensions/tiptap/CustomTableExtension/tableStyle'
import { _$_wysiwygEditorsList } from '../../../../../stores/editor.store'
import { _$_tableDialog, type TableDialogView } from '../../../../../stores/tableDialog.store'
import {
  _$_activeCell,
  sheetEditorOf,
  type ActiveCell,
  type SheetEditor
} from '../../../../../extensions/tiptap/CustomExcelTableExtension/SheetEditor'
import { extensionAttributeNames } from '../../../../../extensions/tiptap/CustomExcelTableExtension/utils/utils'
import { computeFormula, isError } from './tableFormula'

export const PX_PER_INCH = 96
const t = (key: string): string => get(_)(key)

setControlLabels(() => ({
  move: t('Select or move the table'),
  column: t('Add a column'),
  row: t('Add a row'),
  size: t('Resize the table')
}))

export const activeEditor = (): Editor | null => {
  const editor = _$_wysiwygEditorsList.getDisplayedEntry()?.editor as Editor | undefined
  return editor && !editor.isDestroyed ? editor : null
}

export const activeTable = (): TablePlace | null => {
  const editor = activeEditor()
  return editor && tablePlace(editor.state)
}

/** Runs a command on the table of the cursor, and says so when there is none. */
export function onTable(command: Command, refusal = ''): boolean {
  const editor = activeEditor()
  if (!editor || !tablePlace(editor.state)) {
    toast.error(t('Please place the cursor inside a table.'))
    return false
  }
  const done = command(editor.state, editor.view.dispatch)
  if (!done && refusal) toast.error(t(refusal))
  // The dialogs and lists give the keys back to the text.
  editor.view.focus()
  return done
}

export function openTableDialog(view: TableDialogView): boolean {
  if (view !== 'insert' && view !== 'toTable' && !activeTable()) {
    toast.error(t('Please place the cursor inside a table.'))
    return false
  }
  _$_tableDialog.set(view)
  return true
}

/* ---- Sizes ---- */

/** What the table takes on the page, in pixels. */
export function tableSizes(): {
  room: number
  width: number
  column: number
  row: number
  heights: number[]
} | null {
  const editor = activeEditor()
  const place = activeTable()
  const shown = editor && place && shownTable(editor.view, place.pos)
  if (!shown) return null
  const room = roomOf(shown.view)
  const width = shown.view.dom.offsetWidth
  const heights = rowHeights(shown.view)
  const saved = place.table.child(place.rect.top).attrs.height as number | null
  return {
    room,
    width,
    column: (place.widths[place.rect.left] * width) / 100,
    row: saved ?? heights[place.rect.top] ?? 0,
    heights
  }
}

export const setWidth = (pixels: number): boolean =>
  pixels > 0 && onTable(setColumnWidth(pixels, tableSizes()?.room ?? 1))

/** Without a height, a row is as high as what is in it. */
export const setHeight = (pixels: number | null, isExact = false): boolean =>
  onTable(
    setRowAttrs({
      height: pixels ? Math.round(pixels) : null,
      heightRule: pixels && isExact ? 'exact' : null
    })
  )

export const evenColumns = (): boolean => onTable(distributeColumns)
export const evenRows = (): boolean => onTable(distributeRows(tableSizes()?.heights ?? []))

export function fitTable(to: 'window' | 'contents'): boolean {
  if (to === 'window') return onTable(setTableAttrs({ tableWidth: 100, tableIndent: null }))
  const editor = activeEditor()
  const place = activeTable()
  const shown = editor && place && shownTable(editor.view, place.pos)
  if (!shown) return onTable(() => false)
  const room = roomOf(shown.view)
  const natural = naturalWidths(shown.view)
  const total = natural.reduce((all, width) => all + width, 0)
  // Long texts share what the page has.
  const widths = total > room ? natural.map((width) => (width * room) / total) : natural
  return onTable(({ tr }, dispatch) => {
    sizeColumns(tr, place.pos, widths, room)
    dispatch?.(tr)
    return true
  })
}

export const turnTable = (): boolean => onTable(transposeTable)

/* ---- Cells ---- */

export const mergeOrSplit = (): boolean => {
  const editor = activeEditor()
  if (editor && mergeSelected(editor.state)) return onTable(mergeSelected)
  return onTable(unmerge, 'Select two cells or more to merge them.')
}
export const merge = (): boolean =>
  onTable(mergeSelected, 'Select two cells or more to merge them.')
export const setVerticalAlign = (value: 'top' | 'middle' | 'bottom'): boolean =>
  onTable(setCellAttrs({ verticalAlign: value === 'top' ? null : value }))
export const setDirection = (value: TextDirection | null): boolean =>
  onTable(setCellAttrs({ textDirection: value }))
export const shadeCells = (color: string): boolean =>
  onTable(setCellAttrs({ backgroundColor: color === 'transparent' ? null : color }))
export const drawDiagonal = (way: 'down' | 'up' | null): boolean =>
  onTable(setCellAttrs({ diagonal: way, diagonalColor: way ? pen.color : null }))

/** The line that is drawn next. */
export const pen = { style: 'solid', width: 1, color: '#000000' }
export const penLine = (): string => `${pen.width}px ${pen.style} ${pen.color}`
export const drawBorders = (where: BorderPlace, line = penLine()): boolean =>
  onTable(setBorders(where, line))

export function setPen(change: Partial<typeof pen>): void {
  Object.assign(pen, change)
}

export const splitTableBy = (axis: 'x' | 'y'): boolean =>
  onTable(splitTable(axis), 'Put the cursor where the second table starts.')

/* ---- Contents ---- */

export const fastCalculate = (what: Calculation): boolean =>
  onTable(calculate(what), 'There are no numbers to calculate here.')
/** Of the language shown, as the system writes it: `en` can be British. */
function isDayFirst(): boolean {
  const shown = get(locale) ?? 'en'
  const own = navigator.languages.find((name) => name.split('-')[0] === shown.split('-')[0])
  const parts = new Intl.DateTimeFormat(own ?? shown).formatToParts().map(({ type }) => type)
  return parts.indexOf('day') < parts.indexOf('month')
}
export const sortTable = (keys: SortKey[], hasHeader: boolean): boolean =>
  onTable(
    sortRows(keys, hasHeader, isDayFirst()),
    'A table with cells merged over rows cannot be sorted.'
  )

const activeSheets = (): SheetEditor | null => {
  const editor = activeEditor()
  return (editor && sheetEditorOf(editor.view)) ?? null
}

/** The formula that the cell of the cursor has. */
export function activeFormula(): ActiveCell | null {
  const cell = get(_$_activeCell)
  return cell?.isFormula && cell.editor === activeSheets() ? cell : null
}

/** The formula stays in the cell, and its table calculates from then on. */
export async function writeFormula(given: string, pattern: string): Promise<boolean> {
  const place = activeTable()
  if (!place) return false
  const formula = given.trim().replace(/^=?/, '=')
  const sheets = activeSheets()
  const { left: x, top: y } = place.rect
  const result = sheets
    ? await sheets.preview(formula, pattern)
    : await computeFormula(place.table, { x, y }, formula, pattern)
  if (result === null || isError(result)) return false
  const { pos } = selectedCells(place)[0]
  if (!sheets) {
    return onTable(({ tr }, dispatch) => {
      writeCell(tr, pos, result)
      dispatch?.(tr)
      return true
    })
  }
  sheets.nameOf(place.pos)
  await sheets.commit(pos, formula, pattern)
  sheets.focus()
  return true
}

/** The table calculates, or keeps only what is shown. */
export function toggleSheet(): boolean {
  const place = activeTable()
  const sheets = activeSheets()
  if (!place) return openTableDialog('formula')
  if (!sheets) return false
  sheets.toggle(place.pos)
  sheets.focus()
  return true
}

/** The tables that calculate, as a spreadsheet. This one becomes one of them. */
export function openSheets(): boolean {
  const place = activeTable()
  if (place) activeSheets()?.nameOf(place.pos)
  return openTableDialog('sheets')
}

export const repeatHeader = (): boolean =>
  onTable(toggleRepeatHeader, 'Put the cursor in the first row.')

/* ---- The table as a whole ---- */

export const clearStyle = (): boolean =>
  onTable((state, dispatch) => {
    const place = tablePlace(state)!
    const { tr } = state
    tr.setNodeMarkup(place.pos, undefined, { ...place.table.attrs, ...NO_STYLE })
    for (const offset of new Set(TableMap.get(place.table).map)) {
      const { attrs } = place.table.nodeAt(offset)!
      if (!attrs.borders && !attrs.backgroundColor && !attrs.diagonal) continue
      const plain = {
        ...attrs,
        borders: null,
        backgroundColor: null,
        diagonal: null,
        diagonalColor: null
      }
      tr.setNodeMarkup(place.pos + 1 + offset, undefined, plain)
    }
    dispatch?.(tr)
    return true
  })

export function toggleMode(mode: Exclude<TableMode, null>): boolean {
  const editor = activeEditor()
  if (!editor) return false
  setControls(editor.view, { mode: tableMode(editor.view) === mode ? null : mode })
  return true
}

export function toggleGridlines(): boolean {
  const editor = activeEditor()
  if (!editor) return false
  setControls(editor.view, { hasGridlines: !hasGridlines(editor.view) })
  return true
}

/** What the tabs show of the table of the cursor. */
export interface TableStatus {
  row: number
  column: number
  canMerge: boolean
  canUnmerge: boolean
  repeats: boolean
  canRepeat: boolean
  mode: TableMode
  gridlines: boolean
  vertical: string
  canSplitRow: boolean
  canSplitColumn: boolean
  isSheet: boolean
  canBeSheet: boolean
}
export function tableStatus(): TableStatus | null {
  const editor = activeEditor()
  const place = activeTable()
  if (!editor || !place) return null
  const { table, rect } = place
  const cells = selectedCells(place)
  const sizes = tableSizes()
  const inches = (pixels = 0): number => Math.round((pixels / PX_PER_INCH) * 100) / 100
  return {
    row: inches(sizes?.row),
    column: inches(sizes?.column),
    canMerge: cells.length > 1,
    canUnmerge: cells.some(({ node }) => node.attrs.colspan > 1 || node.attrs.rowspan > 1),
    repeats: !!table.firstChild?.attrs.repeatHeader,
    canRepeat: rect.top === 0 || !!table.firstChild?.attrs.repeatHeader,
    mode: tableMode(editor.view),
    gridlines: hasGridlines(editor.view),
    vertical: (cells[0]?.node.attrs.verticalAlign as string) ?? 'top',
    canSplitRow: rect.top > 0,
    canSplitColumn: rect.left > 0,
    isSheet: !!table.attrs[extensionAttributeNames.sheet],
    canBeSheet: activeSheets() !== null
  }
}
