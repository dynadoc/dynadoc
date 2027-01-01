import { writable, get } from 'svelte/store'

export type SheetBridgeMethods = {
  undo?: () => void
  redo?: () => void
  getSelection?: () => any[]
  getSelectionCoordinates?: () => string[]
  getFlattenRange?: (range: any) => { r: number; c: number }[]
  getCellsByRange?: (range: any, options?: any) => any[][]
  getCellValue?: (row: number, column: number, options?: any) => any
  setCellValue?: (row: number, column: number, value: any, options?: any) => void
  clearCell?: (row: number, column: number, options?: any) => void
  setCellFormat?: (row: number, column: number, attr: string, value: any, options?: any) => void
  setCellFormatByRange?: (attr: string, value: any, range: any, options?: any) => void
  setCellValuesByRange?: (data: any[][], range: any, options?: any) => void
  setSelection?: (range: any, options?: any) => void
  mergeCells?: (ranges: any[], type?: string, options?: any) => void
  cancelMerge?: (ranges: any[], options?: any) => void
  freeze?: (type: 'row' | 'column' | 'both', range: { row: number; column: number }, options?: any) => void
  setRowHeight?: (rowInfo: Record<string, number>, options?: any) => void
  setColumnWidth?: (columnInfo: Record<string, number>, options?: any) => void
  getRowHeight?: (rows: number[], options?: any) => Record<number, number>
  getColumnWidth?: (columns: number[], options?: any) => Record<number, number>
  hideRowOrColumn?: (rowOrColInfo: string[], type: 'row' | 'column') => void
  showRowOrColumn?: (rowOrColInfo: string[], type: 'row' | 'column') => void
  insertRowOrColumn?: (
    type: 'row' | 'column',
    index: number,
    count: number,
    direction?: 'lefttop' | 'rightbottom',
    options?: any
  ) => void
  deleteRowOrColumn?: (
    type: 'row' | 'column',
    start: number,
    end: number,
    options?: any
  ) => void
  autoFillCell?: (
    copyRange: { row: number[]; column: number[] },
    applyRange: { row: number[]; column: number[] },
    direction: 'up' | 'down' | 'left' | 'right'
  ) => void
  getAllSheets?: () => any[]
  getSheet?: (options?: any) => any
  updateSheet?: (data: any[]) => void
  addSheet?: (sheetId?: string) => void
  deleteSheet?: (options?: any) => void
  setSheetName?: (name: string, options?: any) => void
  calculateFormula?: (id?: string, range?: any) => void
  scroll?: (options: { scrollLeft?: number; scrollTop?: number; targetRow?: number; targetColumn?: number }) => void
}

export type SheetBridgeEntry = {
  rootPath: string
  methods: SheetBridgeMethods
  /** The document the sheet is in; a sheet opened in a modal has none. */
  getParentDoc?: () => unknown
}

const registry = writable<Record<string, SheetBridgeEntry>>({})

/**
 * The sheet that commands (export, import, formatting) act on: the last one
 * loaded or clicked in the document in front. Never a sheet of another tab,
 * which the user does not see; null when the document has no sheet.
 */
export const activeSheet = writable<SheetBridgeEntry | null>(null)

// undefined until the document list says which one is in front.
let activeDocument: unknown = undefined
// Sheets by last use, oldest first, with the document in front at that time:
// it stands for the parent of a sheet that has none.
const lastUsed = new Map<string, unknown>()

function isSameDocument(a: unknown, b: unknown): boolean {
  if (a === b) return true
  // The list may hold a new object for the same document, after a save for one.
  const uuid = (a as { uuid?: string } | null | undefined)?.uuid
  return Boolean(uuid) && uuid === (b as { uuid?: string } | null | undefined)?.uuid
}

function refreshActive() {
  const map = get(registry)
  let found: SheetBridgeEntry | null = null
  for (const [rootPath, openedIn] of lastUsed) {
    const entry = map[rootPath]
    if (!entry) continue
    const owner = entry.getParentDoc?.() || openedIn
    if (activeDocument === undefined || isSameDocument(owner, activeDocument)) found = entry
  }
  if (get(activeSheet) !== found) activeSheet.set(found)
}

function markUsed(rootPath: string) {
  lastUsed.delete(rootPath)
  lastUsed.set(rootPath, activeDocument)
  refreshActive()
}

/** Called by editor.store.ts, which cannot be imported here, on a tab change. */
export function setActiveSheetDocument(document: unknown): void {
  if (activeDocument === document) return
  activeDocument = document
  refreshActive()
}

if (typeof window !== 'undefined') {
  window.addEventListener('dynadoc-sheet-ready', (event: Event) => {
    const detail = (event as CustomEvent).detail as SheetBridgeEntry | undefined
    if (!detail?.rootPath || !detail.methods) return
    registry.update((map) => ({
      ...map,
      [detail.rootPath]: detail
    }))
    markUsed(detail.rootPath)
  })

  window.addEventListener('dynadoc-sheet-focus', (event: Event) => {
    const detail = (event as CustomEvent).detail as { rootPath?: string } | undefined
    if (!detail?.rootPath) return
    markUsed(detail.rootPath)
  })

  window.addEventListener('dynadoc-sheet-destroy', (event: Event) => {
    const detail = (event as CustomEvent).detail as { rootPath?: string } | undefined
    if (!detail?.rootPath) return
    registry.update((map) => {
      const next = { ...map }
      delete next[detail.rootPath]
      return next
    })
    lastUsed.delete(detail.rootPath)
    refreshActive()
  })
}

export const sheetRegistry = {
  subscribe: registry.subscribe,
  getSnapshot: () => get(registry)
}

export const sheetBridge = {
  getActive() {
    return get(activeSheet)
  }
}

// Variables as a spreadsheet editor needs them, keyed by the sheet's parent
// document. Registered by the variable store (variableManipulator.ts) rather
// than imported by the React editor, which would close an import cycle
// through editor.store.
export type SheetVariablesApi = {
  load: (parentDoc: unknown) => Promise<void>
  isReady: (parentDoc: unknown) => boolean
  resolve: (name: string, parentDoc: unknown) => { found: boolean; value?: unknown }
  exists: (name: string, parentDoc: unknown) => boolean
  onChange: (fn: () => void) => () => void
  defineFromCell: (
    name: string,
    options: {
      source: { path: string; sheet?: string; cell: string }
      visibility?: string
      value?: unknown
    },
    parentDoc: unknown
  ) => string | null
}

let sheetVariablesApi: SheetVariablesApi | null = null

export function setSheetVariablesApi(api: SheetVariablesApi): void {
  sheetVariablesApi = api
}

export function getSheetVariablesApi(): SheetVariablesApi | null {
  return sheetVariablesApi
}
