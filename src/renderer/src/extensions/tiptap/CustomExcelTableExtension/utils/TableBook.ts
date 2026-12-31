/**
 * The calculations of all the tables of a document, in one engine.
 *
 * Each table is a sheet in it. Only the cells that changed are given again, and the engine
 * only calculates what depends on them, so the number of tables costs nothing while typing.
 */
import type { ExportedChange, HyperFormula, RawCellContent } from 'hyperformula'
import { formatNumber, valueOf } from './cellValue'
import { AREA_WORDS, cellName, columnName, mapFormula, type Place, type Ref } from './sheetFormula'
import { areaOf, type SheetCell, type SheetTable } from './tableData'

export interface CellAddress extends Place {
  file: string
  table: string
}
export interface BookHost {
  /** The file that a formula of `from` calls `path`. */
  fileOf(path: string, from: string): string
  /** The variable of a name or an id. */
  variable(name: string): { id: string; value: unknown } | null
}

interface Sheet {
  id: number
  name: string
  file: string
  table: SheetTable
}

const keyOf = (file: string, table: string): string => `${file}\n${table.toLowerCase()}`

/** Loaded for the first table that calculates: a document without one does not wait for it. */
let Engine: typeof HyperFormula | null = null
export const loadEngine = async (): Promise<void> => {
  Engine ??= (await import('hyperformula')).HyperFormula
}
export const isEngineLoaded = (): boolean => Engine !== null

/** The functions that a formula can have. */
export const functionNames = (): string[] => Engine?.getRegisteredFunctionNames('enGB').sort() ?? []

const NO_CELLS = { width: 0, height: 0, cells: [] }

export class TableBook {
  private engine: HyperFormula | null = null
  private sheets = new Map<string, Sheet>()
  private byId = new Map<number, Sheet>()
  private made = 0
  /** The formulas about other tables: these can come later, or go. */
  private linked = new Map<string, CellAddress>()
  /** The cells that have a variable. */
  private variables = new Map<string, CellAddress>()
  private names = new Map<string, string>()

  constructor(private host: BookHost) {}

  destroy(): void {
    this.engine?.destroy()
  }

  private get hf(): HyperFormula {
    this.engine ??= Engine!.buildEmpty({
      licenseKey: 'gpl-v3',
      dateFormats: ['YYYY-MM-DD'],
      undoLimit: 0
    })
    return this.engine
  }

  /** All the tables, and the variables of cells. */
  known(): { tables: { file: string; name: string }[]; variables: string[] } {
    return {
      tables: [...this.sheets.values()].map(({ file, table }) => ({ file, name: table.name })),
      variables: [...this.variables.keys()]
    }
  }

  tablesOf(file: string): SheetTable[] {
    return [...this.sheets.values()]
      .filter((sheet) => sheet.file === file)
      .map(({ table }) => table)
  }

  tableOf(file: string, name: string): SheetTable | null {
    return this.sheets.get(keyOf(file, name))?.table ?? null
  }

  cellOf(variable: string): CellAddress | null {
    return this.variables.get(variable) ?? null
  }

  /** The tables of a file as they are now. Gives the tables where a result changed. */
  setTables(file: string, tables: SheetTable[]): Set<SheetTable> {
    const next = new Map(tables.map((table) => [keyOf(file, table.name), table]))
    const gone = [...this.sheets].filter(([key, sheet]) => sheet.file === file && !next.has(key))
    const changed = [...next].filter(([key, table]) => this.sheets.get(key)?.table !== table)
    if (!changed.length && !gone.length) return new Set()
    // The links that were there before: the new ones are written with the table they are in.
    const links = [...this.linked]
    let isOther = gone.length > 0

    const written: { sheet: Sheet; before: SheetTable }[] = []
    let changes: ExportedChange[] = []
    this.hf.suspendEvaluation()
    try {
      for (const [key, sheet] of gone) {
        this.sheets.delete(key)
        this.byId.delete(sheet.id)
        this.forget(sheet)
        this.hf.removeSheet(sheet.id)
      }
      for (const [key, table] of changed) {
        let sheet = this.sheets.get(key)
        if (!sheet) {
          isOther = true
          const name = this.hf.addSheet(`T${++this.made}`)
          sheet = { id: this.hf.getSheetId(name)!, name, file, table: { ...table, ...NO_CELLS } }
          this.sheets.set(key, sheet)
          this.byId.set(sheet.id, sheet)
        }
        const before = sheet.table
        sheet.table = table
        this.readVariables(sheet, before)
        written.push({ sheet, before })
      }
      for (const { sheet, before } of written) this.writeCells(sheet, before)
      if (isOther) this.writeLinks(links)
    } finally {
      changes = this.hf.resumeEvaluation()
    }
    const results = this.sheetsIn(changes)
    for (const { sheet } of written) results.add(sheet.table)
    return results
  }

  /** The same tables, after their results were written in the text. */
  adopt(file: string, tables: SheetTable[]): void {
    for (const table of tables) {
      const sheet = this.sheets.get(keyOf(file, table.name))
      if (sheet) sheet.table = table
    }
  }

  private writeLinks(links = [...this.linked]): void {
    for (const [key, address] of links) if (this.linked.has(key)) this.writeAgain(address)
  }

  /** A variable has another value, or is new. */
  setVariable(id: string, value: unknown): Set<SheetTable> {
    const name = this.names.get(id)
    if (!name)
      return this.linked.size ? this.sheetsIn(this.hf.batch(() => this.writeLinks())) : new Set()
    return this.sheetsIn(this.hf.changeNamedExpression(name, contentOf(value)))
  }

  /** What a formula gives, as it is shown. */
  result({ file, table, x, y }: CellAddress, format = ''): string {
    const sheet = this.sheets.get(keyOf(file, table))
    if (!sheet) return '#REF!'
    const address = { sheet: sheet.id, col: x, row: y }
    return this.show(this.hf.getCellValue(address), format, () =>
      String(this.hf.getCellValueDetailedType(address))
    )
  }

  /** The number, or the text, of a cell. */
  value({ file, table, x, y }: CellAddress): number | string | null {
    const sheet = this.sheets.get(keyOf(file, table))
    if (!sheet) return null
    const value = this.hf.getCellValue({ sheet: sheet.id, col: x, row: y })
    if (typeof value === 'number') return value
    if (value === null || value === undefined) return null
    return typeof value === 'object' ? value.value : String(value)
  }

  /** What a formula would give in a cell, or an error. The cell stays as it is. */
  tryFormula(address: CellAddress, formula: string, format = ''): string {
    const sheet = this.sheets.get(keyOf(address.file, address.table))
    if (!sheet) return '#REF!'
    try {
      const value = this.hf.calculateFormula(this.translate(address, formula, true), sheet.id)
      return this.show(Array.isArray(value) ? value[0][0] : value, format, () => '')
    } catch {
      return '#ERROR!'
    }
  }

  private show(value: unknown, format: string, type: () => string): string {
    if (value === null || value === undefined) return '0'
    if (typeof value === 'object') return String((value as { value?: unknown }).value ?? '#ERROR!')
    if (typeof value !== 'number')
      return typeof value === 'boolean' ? String(value).toUpperCase() : String(value)
    if (!format && /DATE/.test(type())) {
      const { year, month, day } = this.hf.numberToDate(value) as unknown as Record<string, number>
      return [year, month, day].map((part) => String(part).padStart(2, '0')).join('-')
    }
    return formatNumber(value, format)
  }

  private sheetsIn(changes: ExportedChange[]): Set<SheetTable> {
    const tables = new Set<SheetTable>()
    for (const change of changes) {
      const id = 'address' in change ? change.address?.sheet : undefined
      const sheet = id === undefined ? undefined : this.byId.get(id)
      if (sheet) tables.add(sheet.table)
    }
    return tables
  }

  private forget(sheet: Sheet): void {
    const isIn = ({ file, table }: CellAddress): boolean =>
      keyOf(file, table) === keyOf(sheet.file, sheet.table.name)
    for (const [key, address] of this.linked) if (isIn(address)) this.linked.delete(key)
    for (const [id, address] of this.variables) if (isIn(address)) this.variables.delete(id)
  }

  private readVariables(sheet: Sheet, before: SheetTable): void {
    const { file, table } = sheet
    const cellsOf = ({ cells }: SheetTable): (SheetCell | null)[] =>
      cells.flatMap((row) => row.filter((cell) => cell?.variable))
    for (const cell of cellsOf(before)) {
      const known = this.variables.get(cell!.variable!)
      if (known && keyOf(known.file, known.table) === keyOf(file, table.name)) {
        this.variables.delete(cell!.variable!)
      }
    }
    table.cells.forEach((row, y) =>
      row.forEach((cell, x) => {
        if (cell?.variable) this.variables.set(cell.variable, { file, table: table.name, x, y })
      })
    )
  }

  private writeCells(sheet: Sheet, before: SheetTable): void {
    const { table } = sheet
    if (!before.height) {
      const rows = table.cells.map((row, y) =>
        row.map((cell, x) => this.contentAt(sheet, x, y, cell))
      )
      this.hf.setCellContents({ sheet: sheet.id, col: 0, row: 0 }, rows)
      return
    }
    const isResized = before.width !== table.width || before.height !== table.height
    const width = Math.max(before.width, table.width)
    for (let y = 0; y < Math.max(before.height, table.height); y++) {
      if (before.cells[y] === table.cells[y]) continue
      for (let x = 0; x < width; x++) {
        const [old, cell] = [before.cells[y]?.[x], table.cells[y]?.[x]]
        const isSame = inputOf(old) === inputOf(cell)
        if (isSame && !(isResized && cell?.formula && cell.formula.search(AREA_WORDS) >= 0))
          continue
        this.writeCellAt(sheet, x, y, cell ?? null)
      }
    }
  }

  private writeCellAt(sheet: Sheet, x: number, y: number, cell: SheetCell | null): void {
    const content = this.contentAt(sheet, x, y, cell)
    this.hf.setCellContents({ sheet: sheet.id, col: x, row: y }, content)
  }

  private contentAt(sheet: Sheet, x: number, y: number, cell: SheetCell | null): RawCellContent {
    const key = `${sheet.id}:${x}:${y}`
    this.linked.delete(key)
    if (!cell?.formula) return cell && valueOf(cell.text)
    const address = { file: sheet.file, table: sheet.table.name, x, y }
    if (/[!{]/.test(cell.formula)) this.linked.set(key, address)
    return this.translate(address, cell.formula)
  }

  private writeAgain({ file, table, x, y }: CellAddress): void {
    const sheet = this.sheets.get(keyOf(file, table))
    const cell = sheet?.table.cells[y]?.[x]
    if (sheet && cell?.formula) this.writeCellAt(sheet, x, y, cell)
  }

  /** The formula as the engine reads it. `isAlone` is for one that is not in a cell. */
  private translate(at: CellAddress, formula: string, isAlone = false): string {
    const own = this.sheets.get(keyOf(at.file, at.table))!
    const withAreas = formula.replace(AREA_WORDS, (all, area) =>
      area ? (areaOf(area.toUpperCase(), at, own.table) ?? '#REF!') : all
    )
    const write = (
      sheet: Sheet,
      { from, to, isColumns }: Pick<Ref, 'from' | 'to' | 'isColumns'>
    ): string => {
      const place = (cell: Place): string => (isColumns ? columnName(cell.x) : cellName(cell))
      const prefix = sheet === own && !isAlone ? '' : `${sheet.name}!`
      return `${prefix}${place(from)}${to ? `:${place(to)}` : ''}`
    }
    return mapFormula(withAreas, {
      ref: (ref) => {
        const file = ref.file ? this.host.fileOf(ref.file, at.file) : at.file
        const sheet = ref.table ? this.sheets.get(keyOf(file, ref.table)) : own
        return sheet ? write(sheet, ref) : '#REF!'
      },
      name: (name) => {
        const cell = this.variables.get(name)
        const sheet = cell && this.sheets.get(keyOf(cell.file, cell.table))
        if (sheet) return write(sheet, { from: cell, to: null, isColumns: false })
        const variable = this.host.variable(name)
        if (!variable) return 'UNKNOWN_NAME'
        // The variable of a cell, called by its name.
        const known = this.variables.get(variable.id)
        const owner = known && this.sheets.get(keyOf(known.file, known.table))
        if (owner) return write(owner, { from: known, to: null, isColumns: false })
        return this.nameOf(variable.id, variable.value)
      }
    })
  }

  private nameOf(id: string, value: unknown): string {
    const known = this.names.get(id)
    if (known) return known
    const name = `V_${this.names.size + 1}`
    this.names.set(id, name)
    this.hf.addNamedExpression(name, contentOf(value))
    return name
  }
}

const inputOf = (cell: SheetCell | null | undefined): string =>
  !cell ? '' : cell.formula ? `=${cell.formula}` : `'${cell.text}`

const contentOf = (value: unknown): RawCellContent => {
  if (typeof value === 'number' || typeof value === 'boolean') return value
  return value === null || value === undefined || typeof value === 'object'
    ? null
    : valueOf(String(value).trim())
}
