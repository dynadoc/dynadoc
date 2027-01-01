/** What stays true for the tables that calculate, whatever is done with them. */
import type { Node as DocNode } from '@tiptap/pm/model'
import type { EditorState, Transaction } from '@tiptap/pm/state'
import { followMove, renameTable, type Move, type Place, type Ref } from './sheetFormula'
import { moveOf, readTable, type DocTable } from './tableData'
import { extensionAttributeNames as names } from './utils'

export interface Found {
  node: DocNode
  pos: number
}

const inside = new WeakMap<DocNode, Found[]>()

/** The tables of a block. They are looked for once, and again when the block changes. */
function tablesIn(block: DocNode): Found[] {
  let found = inside.get(block)
  if (!found) {
    const list: Found[] = block.type.name === 'table' ? [{ node: block, pos: 0 }] : []
    if (!block.isTextblock) {
      block.descendants((node, pos) => {
        if (node.type.name === 'table') list.push({ node, pos: pos + 1 })
        return !node.isTextblock
      })
    }
    inside.set(block, (found = list))
  }
  return found
}

export function tablesOf(doc: DocNode): Found[] {
  const tables: Found[] = []
  doc.forEach((block, offset) => {
    for (const { node, pos } of tablesIn(block)) tables.push({ node, pos: pos + offset })
  })
  return tables
}

export const sheetsOf = (doc: DocNode): Found[] =>
  tablesOf(doc).filter(({ node }) => node.attrs[names.sheet])

/** The first name that no table has: `Table3`. */
export function freeName(taken: Iterable<string>): string {
  const names = new Set([...taken].map((name) => name.toLowerCase()))
  let count = names.size + 1
  while (names.has(`table${count}`)) count++
  if (count > names.size + 1) return `Table${count}`
  for (let i = 1; i < count; i++) if (!names.has(`table${i}`)) return `Table${i}`
  return `Table${count}`
}

export const isNameAllowed = (name: string): boolean =>
  /^[^[\]!"{}:\n]{1,60}$/.test(name) && name.trim() === name && !/^[A-Za-z]{1,3}\d+$/.test(name)

/** Calls back for each formula of a table, with the place of its cell. */
export function eachFormula(
  { node, pos }: Found,
  visit: (formula: string, cellPos: number, place: Place) => void
): void {
  const { cells, offsets, width } = readTable(node)
  cells.forEach((row, y) =>
    row.forEach((cell, x) => {
      if (cell?.formula) visit(cell.formula, pos + 1 + offsets[y * width + x], { x, y })
    })
  )
}

/** Where a cell was before a move. */
function placeBefore({ x, y }: Place, move: Move): Place | null {
  const before = { x: move.x.indexOf(x), y: move.y.indexOf(y) }
  return before.x < 0 || before.y < 0 ? null : before
}

const isNamed = (name: string | null, other: string): boolean =>
  name?.toLowerCase() === other.toLowerCase()

/** The formulas of these tables, after the cells of one table went to other places. */
export function followIn(
  tr: Transaction,
  tables: Found[],
  table: string,
  move: Move,
  isFile: (ref: Ref) => boolean
): void {
  for (const found of tables) {
    const isOwn = isNamed(found.node.attrs[names.sheet], table)
    eachFormula(found, (formula, cellPos, place) => {
      const before = !isOwn ? null : move.isTurned ? place : placeBefore(place, move)
      const next = followMove(formula, move, before, (ref) =>
        ref.table ? isFile(ref) && isNamed(ref.table, table) : isOwn && isFile(ref)
      )
      if (next !== formula) tr.setNodeAttribute(cellPos, names.raw, next)
    })
  }
}

export function renameIn(
  tr: Transaction,
  tables: Found[],
  from: string,
  to: string,
  isFile: (ref: Ref) => boolean
): void {
  for (const found of tables) {
    eachFormula(found, (formula, cellPos) => {
      const next = renameTable(formula, to, (ref) => isFile(ref) && isNamed(ref.table, from))
      if (next !== formula) tr.setNodeAttribute(cellPos, names.raw, next)
    })
  }
}

/** The charts of a table: their cells follow it as those of a formula do. */
function eachChart(
  tr: Transaction,
  table: string,
  visit: (range: string, pos: number) => void
): void {
  tr.doc.descendants((node, pos) => {
    const { sourceType, sourcePath, range } = node.attrs
    const isAbout = sourceType === 'table' && isNamed(sourcePath as string, table)
    if (node.type.name === 'chart' && isAbout) visit(String(range ?? ''), pos)
    return !node.isTextblock
  })
}

export function followCharts(tr: Transaction, table: string, move: Move): void {
  eachChart(tr, table, (range, pos) => {
    const next = followMove(range, move, null, () => true)
    if (next !== range && next !== '#REF!') tr.setNodeAttribute(pos, 'range', next)
  })
}

export const renameCharts = (tr: Transaction, from: string, to: string): void =>
  eachChart(tr, from, (_range, pos) => tr.setNodeAttribute(pos, 'sourcePath', to))

/** What moved between two documents: the tables that lost, got or sorted rows or columns. */
export function movesBetween(before: DocNode, after: DocNode): { table: string; move: Move }[] {
  if (before === after) return []
  const old = new Map(sheetsOf(before).map(({ node }) => [String(node.attrs[names.sheet]), node]))
  const moves: { table: string; move: Move }[] = []
  for (const { node } of sheetsOf(after)) {
    const table = String(node.attrs[names.sheet])
    const known = old.get(table)
    if (!known || known === node) continue
    const move = moveOf(readTable(known), readTable(node) as DocTable)
    if (move) moves.push({ table, move })
  }
  return moves
}

/** A copy of a table is another table: it gets a name of its own. */
function nameCopies(tr: Transaction, trs: readonly Transaction[], before: DocNode): void {
  const tables = sheetsOf(tr.doc)
  const byName = new Map<string, Found[]>()
  for (const found of tables) {
    const name = String(found.node.attrs[names.sheet]).toLowerCase()
    byName.set(name, [...(byName.get(name) ?? []), found])
  }
  if (byName.size === tables.length) return
  const old = new Map(
    sheetsOf(before).map(({ node, pos }) => [String(node.attrs[names.sheet]).toLowerCase(), pos])
  )
  const taken = [...byName.keys()]
  for (const [name, same] of byName) {
    if (same.length < 2) continue
    const known = old.get(name)
    const at = known === undefined ? -1 : trs.reduce((pos, one) => one.mapping.map(pos), known)
    const first = same.find(({ pos }) => pos === at) ?? same[0]
    for (const copy of same) {
      if (copy === first) continue
      const next = freeName(taken)
      taken.push(next)
      tr.setNodeAttribute(copy.pos, names.sheet, next)
      const { cells, offsets, width } = readTable(copy.node)
      cells.forEach((row, y) =>
        row.forEach((cell, x) => {
          if (!cell?.variable) return
          tr.setNodeAttribute(copy.pos + 1 + offsets[y * width + x], names.var, null)
        })
      )
    }
  }
}

export function keepRules(
  trs: readonly Transaction[],
  before: EditorState,
  state: EditorState
): Transaction | null {
  if (!sheetsOf(state.doc).length) return null
  const { tr } = state
  for (const { table, move } of movesBetween(before.doc, state.doc)) {
    followIn(tr, sheetsOf(tr.doc), table, move, (ref) => !ref.file)
    followCharts(tr, table, move)
  }
  nameCopies(tr, trs, before.doc)
  return tr.docChanged ? tr : null
}
