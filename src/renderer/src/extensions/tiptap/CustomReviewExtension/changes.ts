/**
 * Tracked changes in the document: how they are stored, found and settled.
 *
 * Text and inline objects carry a mark (`insertion`, `deletion`,
 * `formatChange`). A block carries a `change` attribute: on a paragraph it is
 * about the break before it, on any other block about the whole block.
 */
import type { Attrs, Mark, MarkType, Node as PMNode, Schema } from '@tiptap/pm/model'
import { EditorState, type Transaction } from '@tiptap/pm/state'

export type ChangeKind = 'insert' | 'delete' | 'format'

export interface ChangeInfo {
  id: string
  author: string
  /** When, in milliseconds. */
  at: number
}

export interface BlockChange extends ChangeInfo {
  kind: ChangeKind
  /** What the paragraph was, for a change of its format. */
  before?: { type: string; attrs: Attrs }
  /** The change that this one covers, back if it is rejected. */
  over?: BlockChange
}

export interface ChangePart extends ChangeInfo {
  kind: ChangeKind
  from: number
  to: number
  mark?: Mark
  block?: BlockChange
  /** What is there, and the paragraph around it: finding them again is slow in a long text. */
  node: PMNode
  paragraph: { node: PMNode; pos: number } | null
}

/** What one person did in one go, in one or several places. */
export interface Change extends ChangeInfo {
  kind: ChangeKind
  from: number
  to: number
  text: string
  parts: ChangePart[]
}

/** Written on the transaction that settles changes, which is not tracked. */
export const REVIEW_DECISION = 'reviewDecision'

export const MARK_OF: Record<ChangeKind, string> = {
  insert: 'insertion',
  delete: 'deletion',
  format: 'formatChange'
}
const KIND_OF: Record<string, ChangeKind> = {
  insertion: 'insert',
  deletion: 'delete',
  formatChange: 'format'
}

/** Marks that are not the look of the text. */
const NOT_A_LOOK = new Set(['insertion', 'deletion', 'formatChange', 'wordComment', 'condition'])
export const looksOf = (marks: readonly Mark[]): Mark[] =>
  marks.filter((mark) => !NOT_A_LOOK.has(mark.type.name))

export const markType = (schema: Schema, kind: ChangeKind): MarkType | undefined =>
  schema.marks[MARK_OF[kind]]

export const blockChange = (node: PMNode | null | undefined): BlockChange | null =>
  (node?.attrs.change as BlockChange | null | undefined) ?? null

/** Every marked place between two positions, in document order. */
export function changeParts(doc: PMNode, from = 0, to = doc.content.size): ChangePart[] {
  const parts: ChangePart[] = []
  let paragraph: ChangePart['paragraph'] = null
  doc.nodesBetween(from, to, (node, pos) => {
    const end = pos + node.nodeSize
    if (node.isTextblock) paragraph = { node, pos }
    const block = node.isBlock ? blockChange(node) : null
    if (block && pos >= from) {
      parts.push({ ...block, from: pos, to: end, block, node, paragraph: null })
    }
    if (!node.isInline) return
    for (const mark of node.marks) {
      const kind = KIND_OF[mark.type.name]
      if (!kind) continue
      const { id, author, at } = mark.attrs as ChangeInfo
      parts.push({
        id,
        author,
        at,
        kind,
        mark,
        node: node.isText ? node.cut(Math.max(0, from - pos), Math.min(end, to) - pos) : node,
        paragraph,
        from: Math.max(pos, from),
        to: Math.min(end, to)
      })
    }
  })
  return parts
}

const textOf = ({ node, block }: ChangePart): string => {
  if (block && node.isTextblock && block.kind !== 'format') return ''
  if (node.isText) return node.text ?? ''
  if (block) return node.textBetween(0, node.content.size, ' ')
  return String(node.attrs.title ?? node.attrs.alt ?? node.attrs.name ?? '') || node.textContent
}

/** The changes of the document, in the order of the text. */
export function listChanges(doc: PMNode): Change[] {
  const found = new Map<string, Change>()
  for (const part of changeParts(doc)) {
    const key = `${part.kind}:${part.id}`
    const text = textOf(part)
    const change = found.get(key)
    if (!change) {
      const { id, author, at, kind, from, to } = part
      found.set(key, { id, author, at, kind, from, to, text, parts: [part] })
      continue
    }
    const last = change.parts[change.parts.length - 1]
    change.text += last.to < part.from && change.text && text ? ` ${text}` : text
    change.to = Math.max(change.to, part.to)
    change.parts.push(part)
  }
  return [...found.values()]
}

/** Nothing can be joined into or out of these. */
const isClosed = (node: PMNode): boolean =>
  Boolean(node.type.spec.isolating || node.type.spec.tableRole)

/** Where the text before a block ends, when the block could continue it. */
function textBefore(doc: PMNode, pos: number): number | null {
  let at = pos
  for (;;) {
    const $at = doc.resolve(at)
    let node = $at.nodeBefore
    if (node) {
      at -= 1
      while (node && !node.isTextblock) {
        if (node.isLeaf || isClosed(node)) return null
        node = node.lastChild
        at -= 1
      }
      return node ? at : null
    }
    if (!$at.depth || isClosed($at.parent)) return null
    at = $at.before()
  }
}

/** Removes a block, and what holds nothing without it. Returns false if it has to stay. */
function removeBlock(tr: Transaction, pos: number): boolean {
  let $pos = tr.doc.resolve(pos)
  while ($pos.depth && $pos.parent.childCount === 1 && !isClosed($pos.parent)) {
    $pos = tr.doc.resolve($pos.before())
  }
  const node = $pos.nodeAfter
  if (!node || !$pos.parent.canReplace($pos.index(), $pos.index() + 1)) return false
  tr.delete($pos.pos, $pos.pos + node.nodeSize)
  return true
}

const setBlockChange = (tr: Transaction, pos: number, change: BlockChange | null): void => {
  tr.setNodeAttribute(pos, 'change', change)
}

function settleBlock(tr: Transaction, pos: number, change: BlockChange, isAccepted: boolean): void {
  const node = tr.doc.nodeAt(pos)
  if (!node) return
  if (change.kind === 'format') {
    const type = change.before && tr.doc.type.schema.nodes[change.before.type]
    if (isAccepted || !type) return setBlockChange(tr, pos, null)
    tr.setNodeMarkup(pos, type, { ...change.before?.attrs, change: null }, node.marks)
    return
  }
  const isGone = (change.kind === 'delete') === isAccepted
  if (!isGone) return setBlockChange(tr, pos, isAccepted ? null : (change.over ?? null))
  if (!node.isTextblock || !node.content.size) {
    if (!removeBlock(tr, pos)) setBlockChange(tr, pos, null)
    return
  }
  const end = textBefore(tr.doc, pos)
  const before = end === null ? null : tr.doc.resolve(end).parent
  if (end === null || !before) setBlockChange(tr, pos, null)
  else if (!before.content.size && !blockChange(before) && end + 1 === pos) {
    // Nothing to join: the empty one goes, and this one keeps its looks.
    setBlockChange(tr, pos, null)
    tr.delete(end - 1, pos)
  } else tr.delete(end, pos + 1)
}

function settleInline(
  tr: Transaction,
  from: number,
  to: number,
  { kind, mark }: ChangePart,
  isAccepted: boolean
): void {
  if (!mark) return
  if (kind !== 'format' && (kind === 'delete') === isAccepted) {
    tr.delete(from, to)
    return
  }
  if (kind === 'format' && !isAccepted) {
    const { schema } = tr.doc.type
    tr.doc.nodesBetween(from, to, (node, pos) => {
      if (!node.isInline) return
      const [start, end] = [Math.max(pos, from), Math.min(pos + node.nodeSize, to)]
      looksOf(node.marks).forEach((look) => tr.removeMark(start, end, look))
      readLooks(schema, mark.attrs.before, node.marks).forEach((look) =>
        tr.addMark(start, end, look)
      )
    })
  }
  tr.removeMark(from, to, mark)
}

/** Accepts or rejects these places. */
export function settle(tr: Transaction, parts: ChangePart[], isAccepted: boolean): Transaction {
  const start = tr.mapping.maps.length
  const now = (pos: number, side: number): number => tr.mapping.slice(start).map(pos, side)

  for (const part of parts) {
    if (part.block) continue
    const from = now(part.from, 1)
    const to = now(part.to, -1)
    if (from < to) settleInline(tr, from, to, part, isAccepted)
  }
  for (const part of [...parts].reverse()) {
    if (!part.block) continue
    const at = tr.mapping.slice(start).mapResult(part.from, 1)
    if (at.deleted) continue
    const change = blockChange(tr.doc.nodeAt(at.pos))
    if (change?.id === part.id && change.kind === part.kind) {
      settleBlock(tr, at.pos, change, isAccepted)
    }
  }
  return tr
}

export const writeLooks = (marks: readonly Mark[]): string =>
  JSON.stringify(looksOf(marks).map((mark) => mark.toJSON()))

/**
 * The looks from before. A Word file says only what differs from the looks of
 * now: then it is an object instead of a list.
 */
export function readLooks(schema: Schema, value: unknown, now: readonly Mark[] = []): Mark[] {
  try {
    const looks = JSON.parse(String(value || '[]')) as { type: string }[] | Attrs
    if (Array.isArray(looks)) {
      return looks.filter(({ type }) => schema.marks[type]).map((look) => schema.markFromJSON(look))
    }
    const { textStyle } = schema.marks
    const style = now.find(({ type }) => type === textStyle)
    const others = looksOf(now).filter((look) => look !== style)
    return [...others, ...(textStyle ? [textStyle.create({ ...style?.attrs, ...looks })] : [])]
  } catch {
    return []
  }
}

/** The text as its readers get it: every change accepted, and no comment. */
export function finalText(doc: PMNode): PMNode {
  const { tr } = EditorState.create({ doc })
  settle(tr, changeParts(doc), true)
  const comment = doc.type.schema.marks.wordComment
  return comment ? tr.removeMark(0, tr.doc.content.size, comment).doc : tr.doc
}
