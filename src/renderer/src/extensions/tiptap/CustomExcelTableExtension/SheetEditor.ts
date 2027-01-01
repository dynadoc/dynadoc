/**
 * The tables of one editor that calculate.
 *
 * While someone types, nothing is done but starting a timer. After it, the tables that
 * changed go to the engine, and the results that are different are written in their cells.
 */
import { TextSelection, type EditorState, type Plugin, type Transaction } from '@tiptap/pm/state'
import { CellSelection, TableMap } from '@tiptap/pm/tables'
import type { EditorView } from '@tiptap/pm/view'
import { yUndoPluginKey } from '@tiptap/y-tiptap'
import { writable } from 'svelte/store'
import { tablePlace, writeCell } from '../CustomTableExtension/tableCommands'
import { areaOf, insertLines, readGrid, writeGrid } from '../CustomTableExtension/tableGrid'
import { tableViewOf } from '../CustomTableExtension/tableView'
import {
  cellName,
  columnName,
  isWaiting,
  mapFormula,
  refsOf,
  tablePrefix,
  type Move
} from './utils/sheetFormula'
import {
  eachFormula,
  followIn,
  freeName,
  isNameAllowed,
  movesBetween,
  renameCharts,
  renameIn,
  sheetsOf,
  tablesOf,
  type Found
} from './utils/sheetRules'
import type { SheetEdit } from './utils/sheetWindow'
import { readTable, type SheetCell, type SheetTable } from './utils/tableData'
import { isEngineLoaded, loadEngine } from './utils/TableBook'
import { TableDocument, type TableEditor, type TableHost } from './utils/tableDocuments'
import { extensionAttributeNames as names } from './utils/utils'

/** After the last key. */
const PAUSE = 150
const PAUSE_FOR_VARIABLES = 300

/** Set on what this writes itself. */
export const SHEET_META = 'tableSheets'

export interface SheetChange {
  isOwn: boolean
  isRemote: boolean
  isUndo: boolean
  /** The last change of the one who writes. */
  last: Transaction | null
}
interface Commit {
  formula: string | null
  format: string
}

/** The cell of the cursor, for the formula bar. */
export interface ActiveCell {
  editor: SheetEditor
  table: string
  name: string
  pos: number
  tablePos: number
  /** What was given: a formula, or the text of the cell. */
  input: string
  isFormula: boolean
  format: string
  /** The name of its variable. */
  variable: string | null
}
export const _$_activeCell = writable<ActiveCell | null>(null)

/** Where a click on a cell writes its name: the field of the formula bar, while it waits. */
interface Pointer {
  isWaiting(): boolean
  point(ref: string): void
}
let pointer: Pointer | null = null
export const setPointer = (next: Pointer | null): void => void (pointer = next)

const nameOfPlugin = (plugin: Plugin): string => (plugin as unknown as { key: string }).key
const editors = new WeakMap<EditorView, SheetEditor>()
export const sheetEditorOf = (view: EditorView): SheetEditor | undefined => editors.get(view)

/** The name of a table for as long as a formula is tried in it. */
const NOT_NAMED = '?'

const isTyped = (text: string): boolean => /^=\s*[^=\s>]/.test(text)

interface Cursor {
  pos: number
  table: Found
  x: number
  y: number
}

export function cursorCell(state: EditorState): Cursor | null {
  const place = tablePlace(state)
  if (!place || !place.table.attrs[names.sheet]) return null
  const { left: x, top: y } = place.rect
  const { map, width } = TableMap.get(place.table)
  return {
    pos: place.pos + 1 + map[y * width + x],
    table: { node: place.table, pos: place.pos },
    x,
    y
  }
}

export class SheetEditor implements TableEditor {
  readonly file: string
  private document: TableDocument
  private timer: ReturnType<typeof setTimeout> | undefined
  /** The last version of each table that the engine has. */
  private known = new Map<string, Found['node']>()
  private shown = new WeakMap<Found['node'], SheetTable>()
  private variables = new Set<string>()
  /** The cell of the cursor has something that is not calculated yet. */
  private isPending = false
  private isRemote = true
  /** The last change was an undo or a redo: it has the results of then with it. */
  private isUndo = false
  private lastEdit: Transaction | null = null
  private isDestroyed = false
  private frame = new SheetFrame()
  private last = ''
  private events = new AbortController()

  constructor(
    private view: EditorView,
    private host: TableHost
  ) {
    this.file = host.file
    this.document = TableDocument.join(host, this)
    editors.set(view, this)
    const { signal } = this.events
    // Before the handles of the table and the editor.
    const outside = view.dom.parentElement ?? view.dom
    outside.addEventListener('mousedown', (event) => this.pressCell(event), {
      signal,
      capture: true
    })
    this.isRemote = false
    this.schedule(0)
    this.refresh()
  }

  destroy(): void {
    this.isDestroyed = true
    clearTimeout(this.timer)
    this.events.abort()
    this.frame.hide()
    this.document.leave(this)
    editors.delete(this.view)
    _$_activeCell.update((cell) => (cell?.editor === this ? null : cell))
  }

  update(before: EditorState, { isOwn, isRemote, isUndo, last }: SheetChange): void {
    this.lastEdit = last
    const { state } = this.view
    const isChanged = before.doc !== state.doc
    if (isChanged && !isOwn) {
      this.isRemote &&= isRemote
      this.isUndo = isUndo
      this.tellOthers(before)
      if (this.known.size || sheetsOf(state.doc).length) this.schedule(PAUSE)
    } else if (!isChanged && this.isPending && !before.selection.eq(state.selection)) {
      if (cursorCell(before)?.pos !== cursorCell(state)?.pos) {
        this.isRemote = false
        this.schedule(0)
      }
    }
    if (isChanged || !before.selection.eq(state.selection)) this.refresh()
  }

  /* ---- Calculate ---- */

  private schedule(delay: number): void {
    clearTimeout(this.timer)
    this.timer = setTimeout(() => void this.run(), delay)
  }

  private async run(commits = new Map<number, Commit>()): Promise<void> {
    clearTimeout(this.timer)
    if (!sheetsOf(this.view.state.doc).length && !this.known.size) return
    if (!isEngineLoaded()) await loadEngine()
    if (this.isDestroyed) return
    const { doc } = this.view.state
    const files = new Set<string>()
    let hasNames = false
    const look = (formula: string): void => {
      hasNames ||= formula.includes('{')
      if (!formula.includes('[')) return
      for (const { file } of refsOf(formula)) if (file) files.add(this.document.fileOf(file))
    }
    for (const found of sheetsOf(doc)) {
      if (this.known.get(nameIn(found)) !== found.node) eachFormula(found, look)
    }
    for (const { formula } of commits.values()) if (formula) look(formula)
    if (hasNames && !this.host.isReady()) {
      if (!commits.size) this.schedule(PAUSE_FOR_VARIABLES)
      return
    }
    const missing = this.document.missing(files)
    if (missing.length) await this.document.open(missing)
    if (!this.isDestroyed) this.calculate(commits)
  }

  private calculate(commits: Map<number, Commit>): void {
    const { state, editable } = this.view
    const sheets = sheetsOf(state.doc)
    if (!sheets.length && !this.known.size) return
    const cursor = cursorCell(state)?.pos ?? -1
    this.isPending = false
    const isWritten = editable && !this.isRemote
    this.isRemote = true
    const changed = sheets.filter(
      (found) => commits.size || this.known.get(nameIn(found)) !== found.node
    )
    const edited = new Set<SheetCell>()
    for (const found of changed) {
      const data = readTable(found.node)
      this.shown.set(
        found.node,
        isWritten ? this.withEdits(found, data, commits, cursor, edited) : data
      )
    }
    this.known = new Map(sheets.map((found) => [nameIn(found), found.node]))
    const tables = sheets.map(({ node }) => this.shown.get(node) ?? readTable(node))
    const results = this.document.book.setTables(this.file, tables)
    // The cell of the cursor is looked at again when the cursor leaves it.
    if (this.isPending) this.forgetCursor(sheets, cursor)
    if (isWritten) this.writeResults(sheets, results, edited, cursor)
    else this.report(results)
    this.saveVariables(sheets, results)
    for (const editor of this.document.editors) if (editor !== this) editor.write(results)
    this.refresh()
  }

  private forgetCursor(sheets: Found[], cursor: number): void {
    const found = sheets.find(({ node, pos }) => cursor > pos && cursor < pos + node.nodeSize)
    if (found) this.known.delete(nameIn(found))
  }

  /** What was typed since: `=A1+B2` is a formula, and another text in its place ends one. */
  private withEdits(
    { node, pos }: Found,
    data: SheetTable,
    commits: Map<number, Commit>,
    cursor: number,
    edited: Set<SheetCell>
  ): SheetTable {
    const { map, width } = TableMap.get(node)
    let isEdited = false
    const cells = data.cells.map((row, y) => {
      let isRowEdited = false
      const next = row.map((cell, x) => {
        if (!cell) return cell
        const cellPos = pos + 1 + map[y * width + x]
        const commit = commits.get(cellPos)
        const isOther = cell.computed !== null ? cell.text !== cell.computed : !cell.formula
        if (this.isUndo && !commit) return cell
        const typed = isOther && isTyped(cell.text) ? cell.text : null
        const isEnded = isOther && !typed && cell.formula !== null
        if (!commit && !typed && !isEnded) return cell
        if (!commit && cellPos === cursor) {
          this.isPending = true
          return typed ? cell : { ...cell, formula: null }
        }
        const made: SheetCell = {
          ...cell,
          formula: commit ? commit.formula : typed && this.withIds(typed),
          format: commit?.format ?? (typed ? cell.format : ''),
          computed: null
        }
        edited.add(made)
        isRowEdited = true
        return made
      })
      isEdited ||= isRowEdited || next.some((cell, x) => cell !== row[x])
      return next
    })
    return isEdited ? { ...data, cells } : data
  }

  /** Another table of this document changed what a cell here gives. */
  write(tables: Set<SheetTable>): void {
    if (this.isDestroyed) return
    const sheets = sheetsOf(this.view.state.doc)
    this.saveVariables(sheets, tables)
    if (!this.view.editable) return
    this.writeResults(sheets, tables, new Set(), cursorCell(this.view.state)?.pos ?? -1)
  }

  private writeResults(
    sheets: Found[],
    results: Set<SheetTable>,
    edited: Set<SheetCell>,
    cursor: number
  ): void {
    const { tr } = this.view.state
    const writes: { pos: number; cell: SheetCell; text: string }[] = []
    for (const { node, pos } of sheets) {
      const table = this.shown.get(node) ?? readTable(node)
      if (!results.has(table)) continue
      const { map, width } = TableMap.get(node)
      table.cells.forEach((row, y) =>
        row.forEach((cell, x) => {
          if (!cell || (!cell.formula && !edited.has(cell))) return
          const cellPos = pos + 1 + map[y * width + x]
          // Someone is writing there.
          const isTyping = cell.computed !== null && cell.text !== cell.computed
          if (cellPos === cursor && isTyping && !edited.has(cell) && !this.isUndo) return
          const place = { file: this.file, table: table.name, x, y }
          const text = cell.formula ? this.document.book.result(place, cell.format) : cell.text
          const isSame = text === cell.text && (text === cell.computed || !cell.formula)
          if (!isSame || edited.has(cell)) writes.push({ pos: cellPos, cell, text })
        })
      )
    }
    if (writes.length) {
      for (const { pos, cell, text } of writes.sort((a, b) => b.pos - a.pos)) {
        if (text !== cell.text) writeCell(tr, pos, text)
        const attrs = {
          [names.raw]: cell.formula,
          [names.format]: cell.format || null,
          [names.computed]: cell.formula && text
        }
        for (const [name, value] of Object.entries(attrs)) {
          if ((tr.doc.nodeAt(pos)!.attrs[name] ?? null) !== value) {
            tr.setNodeAttribute(pos, name, value)
          }
        }
      }
      tr.setMeta(SHEET_META, true)
      if (!edited.size) this.joinHistory(tr)
      this.view.dispatch(tr)
      this.adopt()
    }
    this.report(results)
  }

  /**
   * What follows from a change is undone with it. If it were left out of the history, an
   * undo would put the old text beside the result, in the cells that changed places.
   */
  private joinHistory(tr: Transaction): void {
    if (this.view.state.plugins.some((plugin) => nameOfPlugin(plugin) === 'history$')) {
      if (this.lastEdit) tr.setMeta('appendedTransaction', this.lastEdit)
      else tr.setMeta('addToHistory', false)
      return
    }
    const history = (
      yUndoPluginKey.getState(this.view.state) as
        { undoManager?: { undoStack: unknown[]; lastChange: number } } | undefined
    )?.undoManager
    if (this.isUndo || !history?.undoStack.length) tr.setMeta('addToHistory', false)
    // As if it came right after the last change.
    else history.lastChange = Date.now()
  }

  /** The engine has these results: the cells that show them are the same tables for it. */
  private adopt(): void {
    const isKnown = new Set(this.known.keys())
    const sheets = sheetsOf(this.view.state.doc).filter((found) => isKnown.has(nameIn(found)))
    this.known = new Map(sheets.map((found) => [nameIn(found), found.node]))
    this.document.book.adopt(
      this.file,
      sheets.map(({ node }) => this.shown.get(node) ?? readTable(node))
    )
  }

  /** The charts of a table draw it again. */
  private report(results: Set<SheetTable>): void {
    for (const { name } of results) {
      const detail = { sheetName: name, editorId: this.file }
      window.dispatchEvent(new CustomEvent('dynadoc-table-dirty', { detail }))
    }
  }

  private saveVariables(sheets: Found[], results: Set<SheetTable>): void {
    const left = new Set<string>()
    for (const { node } of sheets) {
      const table = this.shown.get(node) ?? readTable(node)
      table.cells.forEach((row, y) =>
        row.forEach((cell, x) => {
          if (!cell?.variable) return
          left.add(cell.variable)
          const isNew = !this.variables.has(cell.variable)
          if (!isNew && ![...results].some(({ name }) => name === table.name)) return
          const place = { file: this.file, table: table.name, x, y }
          const text = cell.formula ? this.document.book.result(place, cell.format) : cell.text
          this.host.saveCell(cell.variable, null, `${table.name}!${cellName(place)}`, text)
        })
      )
    }
    // It comes back with its cell, when that is undone.
    for (const id of this.variables) {
      if (!left.has(id) && !this.document.book.cellOf(id)) {
        this.host.saveCell(id, null, '', '#REF!')
      }
    }
    this.variables = left
  }

  /* ---- The other files ---- */

  private tellOthers(before: EditorState): void {
    if (this.document.editors.size < 2) return
    for (const { table, move } of movesBetween(before.doc, this.view.state.doc)) {
      for (const editor of this.document.editors) {
        if (editor !== this) editor.follow(this.file, table, move)
      }
    }
  }

  private change(edit: (tr: Transaction, sheets: Found[]) => void): void {
    const { tr, doc } = this.view.state
    edit(tr, sheetsOf(doc))
    if (!tr.docChanged) return
    // It follows from a change in another file: an undo there takes it back.
    tr.setMeta('addToHistory', false)
    this.view.dispatch(tr)
  }

  follow(file: string, table: string, move: Move): void {
    this.change((tr, sheets) =>
      followIn(
        tr,
        sheets,
        table,
        move,
        (ref) => !!ref.file && this.document.fileOf(ref.file) === file
      )
    )
  }

  rename(file: string, from: string, to: string): void {
    this.change((tr, sheets) =>
      renameIn(tr, sheets, from, to, (ref) => !!ref.file && this.document.fileOf(ref.file) === file)
    )
  }

  /* ---- What the reader does ---- */

  /** Makes a table calculate, or leaves only its values. */
  toggle(pos: number): void {
    const { state } = this.view
    const { tr } = state
    const table = state.doc.nodeAt(pos)
    if (!table) return
    if (!table.attrs[names.sheet]) tr.setNodeAttribute(pos, names.sheet, this.newName())
    else {
      tr.setNodeAttribute(pos, names.sheet, null)
      for (const offset of new Set(TableMap.get(table).map)) {
        const cellPos = pos + 1 + offset
        for (const name of [names.raw, names.format, names.computed, names.var]) {
          if (tr.doc.nodeAt(cellPos)!.attrs[name]) tr.setNodeAttribute(cellPos, name, null)
        }
      }
    }
    this.view.dispatch(tr)
  }

  /** The name of a table, for a formula or a chart about it. It gets one if it has none. */
  nameOf(pos: number): string {
    const table = this.view.state.doc.nodeAt(pos)
    const known = String(table?.attrs[names.sheet] ?? '')
    if (known || !table) return known
    const name = this.newName()
    this.view.dispatch(this.view.state.tr.setNodeAttribute(pos, names.sheet, name))
    return name
  }

  private newName(): string {
    return freeName(sheetsOf(this.view.state.doc).map(nameIn))
  }

  /** Writes what the formula bar has in a cell. A text that is not a formula is a value. */
  async commit(pos: number, input: string, format = ''): Promise<void> {
    const { state } = this.view
    const cell = state.doc.nodeAt(pos)
    if (!cell || !this.view.editable) return
    const text = input.trim()
    if (isTyped(text)) {
      this.isRemote = false
      this.isUndo = false
      await this.run(new Map([[pos, { formula: this.withIds(text), format }]]))
      return
    }
    const { tr } = state
    this.give(tr, pos, text)
    this.view.dispatch(tr)
  }

  /** What a formula would give in the cell of the cursor. The table can be one that has none. */
  async preview(input: string, format = ''): Promise<string | null> {
    if (!isTyped(input)) return null
    await loadEngine()
    const { file } = this
    const files = refsOf(input).flatMap((ref) => (ref.file ? [this.document.fileOf(ref.file)] : []))
    const missing = this.document.missing(files)
    if (missing.length) await this.document.open(missing)
    const found = this.isDestroyed ? null : tablePlace(this.view.state)
    if (!found) return null
    const { book } = this.document
    const table = readTable(found.table)
    const tables = book.tablesOf(file)
    const isKnown = tables.some(({ name }) => name === table.name)
    const name = isKnown ? table.name : NOT_NAMED
    if (!isKnown) book.setTables(file, [...tables, { ...table, name }])
    const { left: x, top: y } = found.rect
    const result = book.tryFormula({ file, table: name, x, y }, this.withIds(input.trim()), format)
    if (!isKnown) book.setTables(file, tables)
    return result
  }

  /** What can be written in a formula, beside the cells of its own table. */
  completions(): { tables: string[]; variables: string[] } {
    const { tables, variables } = this.document.book.known()
    return {
      tables: tables.map(({ file, name }) =>
        tablePrefix(file === this.file ? null : this.document.pathOf(file), name)
      ),
      variables: variables.flatMap((id) => this.host.variable(id)?.name ?? [])
    }
  }

  /** Gives a table another name, also in the formulas about it. */
  renameTable(pos: number, to: string): boolean {
    const { tr } = this.view.state
    const from = this.rewriteName(tr, pos, to)
    if (from === null) return false
    if (tr.docChanged) this.view.dispatch(tr)
    this.tellName(from, to.trim())
    return true
  }

  /** Gives the name from before, or null when the other one cannot be given. */
  private rewriteName(tr: Transaction, pos: number, to: string): string | null {
    const from = String(tr.doc.nodeAt(pos)?.attrs[names.sheet] ?? '')
    const name = to.trim()
    if (!from || name === from) return from || null
    const sheets = sheetsOf(tr.doc)
    const isTaken = sheets.some(
      (found) => found.pos !== pos && nameIn(found).toLowerCase() === name.toLowerCase()
    )
    if (isTaken || !isNameAllowed(name)) return null
    renameIn(tr, sheets, from, name, (ref) => !ref.file)
    renameCharts(tr, from, name)
    tr.setNodeAttribute(pos, names.sheet, name)
    return from
  }

  private tellName(from: string, to: string): void {
    if (from === to) return
    for (const editor of this.document.editors) {
      if (editor !== this) editor.rename(this.file, from, to)
    }
  }

  /** Makes the value of a cell a variable, for the text and the other files. */
  nameCell(pos: number, name: string): boolean {
    const { state } = this.view
    const found = sheetsOf(state.doc).find(
      ({ node, pos: start }) => pos > start && pos < start + node.nodeSize
    )
    if (!found || !name.trim()) return false
    const { width, map } = TableMap.get(found.node)
    const at = map.indexOf(pos - found.pos - 1)
    const place = { x: at % width, y: Math.floor(at / width) }
    const cell = readTable(found.node).cells[place.y]?.[place.x]
    const other = this.host.variable(name.trim())
    if (!cell || (other && other.id !== cell.variable)) return false
    const id = this.host.saveCell(
      cell.variable,
      name.trim(),
      `${nameIn(found)}!${cellName(place)}`,
      cell.text
    )
    if (!id) return false
    if (id !== cell.variable) this.view.dispatch(state.tr.setNodeAttribute(pos, names.var, id))
    this.last = ''
    this.refresh()
    return true
  }

  tables(): SheetTable[] {
    return sheetsOf(this.view.state.doc).map(({ node }) => readTable(node))
  }

  /** What was written in the sheet window, as one change. A table grows for it. */
  apply(edits: SheetEdit[]): void {
    if (!this.view.editable) return
    const { tr, doc } = this.view.state
    for (const { node, pos } of sheetsOf(doc).reverse()) {
      const cells = edits.find(({ table }) => table === nameIn({ node, pos }))?.cells ?? []
      const written = cells.filter(({ input }) => input)
      const { width, height } = TableMap.get(node)
      const table = grown(
        node,
        Math.max(0, ...written.map(({ x }) => x + 1 - width)),
        Math.max(0, ...written.map(({ y }) => y + 1 - height))
      )
      if (table !== node) tr.replaceWith(pos, pos + node.nodeSize, table)
      const map = TableMap.get(table)
      const places = cells
        .filter(({ x, y }) => x < map.width && y < map.height)
        .map(({ x, y, input }) => ({ offset: map.map[y * map.width + x], input }))
      for (const { offset, input } of places.sort((a, b) => b.offset - a.offset)) {
        this.give(tr, pos + 1 + offset, input)
      }
    }
    const renamed = edits.filter(({ table, name }) => {
      const found = sheetsOf(tr.doc).find((sheet) => nameIn(sheet) === table)
      return found && name !== table && this.rewriteName(tr, found.pos, name) !== null
    })
    if (tr.docChanged) this.view.dispatch(tr)
    for (const { table, name } of renamed) this.tellName(table, name.trim())
  }

  private give(tr: Transaction, pos: number, input: string, format = ''): void {
    const formula = isTyped(input) ? this.withIds(input) : null
    const attrs = { [names.raw]: formula, [names.format]: format || null, [names.computed]: null }
    for (const [name, value] of Object.entries(attrs)) {
      if ((tr.doc.nodeAt(pos)!.attrs[name] ?? null) !== value) tr.setNodeAttribute(pos, name, value)
    }
    if (!formula) writeCell(tr, pos, input)
  }

  /** The names of variables, as they are kept: by id, so another name changes nothing. */
  private withIds(formula: string): string {
    return mapFormula(formula, { name: (name) => `{${this.host.variable(name)?.id ?? name}}` })
  }

  readable(formula: string): string {
    return mapFormula(formula, {
      name: (id) => {
        const cell = this.document.book.cellOf(id)
        const name = this.host.variable(id)?.name
        return !name && cell ? cellName(cell) : `{${name ?? id}}`
      }
    })
  }

  focus(): void {
    this.view.focus()
  }

  /** The cursor goes to `B2` of the same table. */
  goTo(name: string): boolean {
    const cursor = cursorCell(this.view.state)
    const [ref] = refsOf(`=${name}`)
    if (!cursor || !ref || ref.table || ref.to) return false
    const { map, width, height } = TableMap.get(cursor.table.node)
    const { x, y } = ref.from
    if (x < width && y < height) this.select(cursor.table.pos + 1 + map[y * width + x])
    return true
  }

  isIn(view: EditorView): boolean {
    return view === this.view
  }

  /* ---- What is shown for the cell of the cursor ---- */

  private refresh(): void {
    const { state } = this.view
    const cursor = this.view.editable ? cursorCell(state) : null
    this.frame.show(this.view, cursor)
    if (!cursor) {
      if (this.last) _$_activeCell.update((cell) => (cell?.editor === this ? null : cell))
      this.last = ''
      return
    }
    const cell = readTable(cursor.table.node).cells[cursor.y]?.[cursor.x]
    if (!cell) return
    const isShown = cell.computed === null || cell.computed === cell.text
    const formula = isShown ? cell.formula : null
    const active = {
      table: nameIn(cursor.table),
      name: cellName(cursor),
      pos: cursor.pos,
      tablePos: cursor.table.pos,
      input: formula ? this.readable(formula) : cell.text,
      isFormula: formula !== null || isTyped(cell.text),
      format: cell.format,
      variable: cell.variable ? (this.host.variable(cell.variable)?.name ?? null) : null
    }
    const key = JSON.stringify(active)
    if (key === this.last) return
    this.last = key
    _$_activeCell.set({ editor: this, ...active })
  }

  /* ---- Point at a cell ---- */

  /** Where a formula waits for a value, a click on a cell writes its name there. */
  private pressCell(event: MouseEvent): void {
    if (event.button !== 0 || !this.view.editable) return
    const dom = (event.target as Element).closest?.<HTMLElement>('td, th')
    if (!dom || !this.view.dom.contains(dom) || dom.closest('.doc-table-repeat')) return
    const target = pointer?.isWaiting() ? pointer : this.pointerInCell()
    if (!target) return
    const from = this.placeOf(dom)
    if (!from) return
    event.preventDefault()
    event.stopPropagation()
    const prefix = this.prefixOf(from.table)
    target.point(`${prefix}${cellName(from)}`)
    const events = new AbortController()
    const { signal } = events
    window.addEventListener(
      'mousemove',
      (move) => {
        const over = document
          .elementFromPoint(move.clientX, move.clientY)
          ?.closest<HTMLElement>('td, th')
        const to = over && this.view.dom.contains(over) ? this.placeOf(over) : null
        if (!to || to.table.pos !== from.table.pos) return
        const [x, y] = [Math.min(from.x, to.x), Math.min(from.y, to.y)]
        const start = cellName({ x, y })
        const end = cellName({ x: from.x + to.x - x, y: from.y + to.y - y })
        target.point(`${prefix}${start}${end === start ? '' : `:${end}`}`)
      },
      { signal }
    )
    window.addEventListener('mouseup', () => events.abort(), { signal, capture: true })
  }

  private placeOf(dom: HTMLElement): Cursor | null {
    const pos = this.view.posAtDOM(dom, 0) - 1
    const table = tablesOf(this.view.state.doc)
      .filter(({ node, pos: start }) => pos > start && pos < start + node.nodeSize)
      .at(-1)
    if (!table) return null
    const { map, width } = TableMap.get(table.node)
    const at = map.indexOf(pos - table.pos - 1)
    return at < 0 ? null : { pos, table, x: at % width, y: Math.floor(at / width) }
  }

  /** What comes before the name of a cell. A table without a name gets one. */
  private prefixOf(table: Found): string {
    let active: ActiveCell | null = null
    _$_activeCell.subscribe((cell) => (active = cell))()
    const { editor, table: own } = (active ?? {}) as Partial<ActiveCell>
    const name = this.nameOf(table.pos)
    if (!editor || editor === this) return name === own ? '' : tablePrefix(null, name)
    return tablePrefix(this.document.pathOf(this.file), name)
  }

  /** The cursor is in a cell, after `=SUM(`. */
  private pointerInCell(): Pointer | null {
    const { state } = this.view
    const { $from, empty } = state.selection
    if (!empty || !cursorCell(state) || !$from.parent.isTextblock) return null
    if (!isWaiting($from.parent.textBetween(0, $from.parentOffset), $from.parentOffset)) return null
    const start = $from.pos
    let end = start
    return {
      isWaiting: () => true,
      point: (ref) => {
        this.view.dispatch(this.view.state.tr.insertText(ref, start, end))
        end = start + ref.length
      }
    }
  }

  /** `Enter` after a formula calculates it and goes to the cell below. */
  pressEnter(): boolean {
    const { state } = this.view
    const cursor = cursorCell(state)
    if (!cursor || state.selection instanceof CellSelection) return false
    const { text, computed, format } = readTable(cursor.table.node).cells[cursor.y][cursor.x]!
    if (!isTyped(text) || text === computed) return false
    void this.commit(cursor.pos, text, format).then(() => this.goDown(cursor))
    return true
  }

  /** The cell below, or the same one in the last row. */
  goDown({ pos }: { pos: number }): void {
    const { state } = this.view
    const found = sheetsOf(state.doc).find(
      ({ node, pos: start }) => pos > start && pos < start + node.nodeSize
    )
    if (!found) return
    const map = TableMap.get(found.node)
    const offset = pos - found.pos - 1
    if (!map.map.includes(offset)) return
    const { left, bottom } = map.findCell(offset)
    const next = bottom < map.height ? map.map[bottom * map.width + left] : offset
    this.select(found.pos + 1 + next)
  }

  select(pos: number): void {
    const { state } = this.view
    const cell = state.doc.nodeAt(pos)
    if (!cell) return
    const $end = state.doc.resolve(pos + cell.nodeSize - 1)
    this.view.dispatch(state.tr.setSelection(TextSelection.near($end, -1)).scrollIntoView())
    this.view.focus()
  }
}

function grown(node: Found['node'], columns: number, rows: number): Found['node'] {
  let grid = readGrid(node)
  if (columns) grid = insertLines(grid, 'x', areaOf(grid.cells), 'after', columns).grid
  if (rows) grid = insertLines(grid, 'y', areaOf(grid.cells), 'after', rows).grid
  return columns || rows ? (writeGrid(grid).table ?? node) : node
}

const nameIn = ({ node }: Found): string => String(node.attrs[names.sheet] ?? '')

/** The letters over the table of the cursor. The numbers of the rows are in the style. */
class SheetFrame {
  private dom = document.createElement('div')
  private table: HTMLElement | null = null

  constructor() {
    this.dom.className = 'sheet-columns'
    this.dom.contentEditable = 'false'
    this.dom.setAttribute('aria-hidden', 'true')
  }

  show(view: EditorView, cursor: Cursor | null): void {
    const table = cursor && tableViewOf(view.nodeDOM(cursor.table.pos))?.dom
    if (!cursor || !table) return this.hide()
    if (table !== this.table || this.dom.parentElement !== table) {
      this.hide()
      this.table = table
      table.dataset.sheetActive = ''
      table.append(this.dom)
    }
    const { width } = TableMap.get(cursor.table.node)
    if (this.dom.childElementCount !== width) {
      this.dom.replaceChildren(
        ...Array.from({ length: width }, (_, x) => {
          const letter = document.createElement('span')
          letter.textContent = columnName(x)
          return letter
        })
      )
    }
    ;[...this.dom.children].forEach((letter, x) =>
      letter.classList.toggle('is-active', x === cursor.x)
    )
  }

  hide(): void {
    if (this.table) delete this.table.dataset.sheetActive
    this.table = null
    this.dom.remove()
  }
}
