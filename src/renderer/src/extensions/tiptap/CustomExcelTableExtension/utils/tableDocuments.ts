/**
 * The tables of a document and of the files in it.
 *
 * A formula can be about a table of another file. When that file is open its editor gives
 * the tables, as they are typed. Else they are read from the disk, once they are needed.
 */
import { readHtmlTables, type SheetTable } from './tableData'
import { loadEngine, TableBook } from './TableBook'
import type { Move } from './sheetFormula'

/** An editor, for the ones of the other files. */
export interface TableEditor {
  file: string
  /** Shows the results that changed. */
  write(tables: Set<SheetTable>): void
  /** The cells of a table of another file went to other places. */
  follow(file: string, table: string, move: Move): void
  /** A table of another file has another name. */
  rename(file: string, from: string, to: string): void
}

/** What a document has outside of its tables. */
export interface TableHost {
  id: string
  /** Of the editor. */
  file: string
  /** The one of the whole document. */
  folder: string
  readFile(file: string): Promise<string>
  /** The variables are read. */
  isReady(): boolean
  variable(name: string): { id: string; name: string; value: unknown } | null
  onVariable(listen: (id: string, value: unknown) => void): () => void
  /** Makes the variable of a cell, or gives it the value of that cell. */
  saveCell(id: string | null, name: string | null, cell: string, value: unknown): string | null
}

const documents = new Map<string, TableDocument>()

export class TableDocument {
  readonly editors = new Set<TableEditor>()
  readonly book: TableBook
  private reads = new Map<string, Promise<void>>()

  private stop: () => void

  private constructor(readonly host: TableHost) {
    this.book = new TableBook({
      fileOf: (path) => this.fileOf(path),
      variable: (name) => host.variable(name)
    })
    this.stop = host.onVariable((id, value) => {
      if (!this.book.cellOf(id)) this.show(this.book.setVariable(id, value))
    })
  }

  static join(host: TableHost, editor: TableEditor): TableDocument {
    let document = documents.get(host.id)
    if (!document) {
      document = new TableDocument(host)
      documents.set(host.id, document)
    }
    document.editors.add(editor)
    // What the files that are not open have can be another thing now.
    document.reads.clear()
    return document
  }

  leave(editor: TableEditor): void {
    this.editors.delete(editor)
    if (this.editors.size) return
    this.stop()
    this.book.destroy()
    documents.delete(this.host.id)
  }

  fileOf(path: string): string {
    const parts: string[] = []
    for (const part of `${this.host.folder}/${path}`.split('/')) {
      if (part === '..') parts.pop()
      else if (part !== '.') parts.push(part)
    }
    return parts.join('/')
  }

  /** What a formula of another file calls this one. */
  pathOf(file: string): string {
    const from = this.host.folder.split('/')
    const to = file.split('/')
    let same = 0
    while (same < from.length && from[same] === to[same]) same++
    return [...from.slice(same).map(() => '..'), ...to.slice(same)].join('/')
  }

  /** The files among these that still have to be read. */
  missing(files: Iterable<string>): string[] {
    const open = new Set([...this.editors].map(({ file }) => file))
    return [...new Set(files)].filter((file) => !open.has(file) && !this.reads.has(file))
  }

  /** Reads the tables of files that are not open. */
  async open(files: string[]): Promise<void> {
    await loadEngine()
    await Promise.all(
      files.map((file) => {
        const read = this.read(file)
        this.reads.set(file, read)
        return read
      })
    )
  }

  private async read(file: string): Promise<void> {
    let tables: SheetTable[] = []
    try {
      tables = readHtmlTables(await this.host.readFile(file))
    } catch {
      // No such file: a formula about it shows that its table is missing.
    }
    const isOpen = [...this.editors].some((editor) => editor.file === file)
    if (!isOpen) this.show(this.book.setTables(file, tables))
  }

  show(tables: Set<SheetTable>): void {
    if (tables.size) for (const editor of this.editors) editor.write(tables)
  }
}
