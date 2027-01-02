/**
 * Turns an edit into a tracked one, after it was made: what it removed comes
 * back marked as deleted, what it added is marked as inserted. So it works the
 * same for typing, pasting, the ribbon, drag and drop and find and replace.
 */
import type { Mark, Node as PMNode } from '@tiptap/pm/model'
import { AllSelection, Selection, type EditorState, type Transaction } from '@tiptap/pm/state'
import {
  AddMarkStep,
  AttrStep,
  Mapping,
  RemoveMarkStep,
  ReplaceAroundStep,
  ReplaceStep,
  Transform,
  type Step
} from '@tiptap/pm/transform'
import {
  blockChange,
  changeParts,
  markType,
  settle,
  writeLooks,
  type BlockChange,
  type ChangeInfo,
  type ChangeKind
} from './changes'

export interface Edit {
  tr: Transaction
  /** False for what only has to be followed: undo, other people, the editor itself. */
  isTracked: boolean
}

export interface TrackOptions {
  edits: Edit[]
  /** The text before the edits. */
  before: EditorState
  after: EditorState
  author: string
  now: number
  newId: () => string
  /** The Delete key was used: the cursor goes after what it deletes. */
  isForward?: boolean
}

interface Range {
  fromA: number
  toA: number
  fromB: number
  toB: number
  /** The text that moved up to fill what was removed: where it starts, before and after. */
  kept?: { a: number; b: number }
}

/** Rows, columns and cells: taking one out would leave a table that is not one. */
const isTablePart = (doc: PMNode, pos: number): boolean =>
  ['table', 'row'].includes(doc.resolve(pos).parent.type.spec.tableRole)

/** An object that only changed its settings, such as its size. */
function isSameObject(doc: PMNode, { from, to, slice }: ReplaceStep): boolean {
  const old = doc.nodeAt(from)
  const next = slice.content.firstChild
  return Boolean(
    old &&
    next &&
    !old.isText &&
    old.type === next.type &&
    to - from === old.nodeSize &&
    slice.content.childCount === 1 &&
    (old.isAtom || old.content.eq(next.content))
  )
}

/** Whether an edit can be tracked: source code and the grid of a table cannot. */
export function canTrack(tr: Transaction): boolean {
  return tr.steps.every((step, i) => {
    if (!(step instanceof ReplaceStep)) return true
    const doc = tr.docs[i]
    if (isSameObject(doc, step)) return true
    const { parent } = doc.resolve(step.from)
    const insertion = markType(doc.type.schema, 'insert')
    return (
      !isTablePart(doc, step.from) &&
      (!parent.inlineContent || Boolean(insertion && parent.type.allowsMarkType(insertion)))
    )
  })
}

function replacedRanges(edits: Edit[], before: EditorState): Range[] {
  const steps = edits.flatMap(({ tr, isTracked }) =>
    tr.steps.map((step, i) => ({ step, doc: tr.docs[i], isTracked }))
  )
  const maps = steps.map(({ step }) => step.getMap())
  const ranges: Range[] = []
  steps.forEach(({ step, doc, isTracked }, i) => {
    if (!isTracked) return
    // A list or a quote that is made or undone keeps the text: it is not tracked.
    const isMove = step instanceof ReplaceAroundStep && !(step as { structure?: boolean }).structure
    if (!isMove && !(step instanceof ReplaceStep)) return
    if (isTablePart(doc, step.from)) return
    if (step instanceof ReplaceStep && isSameObject(doc, step)) return
    // setContent replaces the document, which is not an edit of it.
    const isAll = step.from === 0 && step.to === doc.content.size && step.to > 0
    if (isAll && !(before.selection instanceof AllSelection)) return
    const later = new Mapping(maps.slice(i + 1))
    const earlier = new Mapping(
      maps
        .slice(0, i)
        .reverse()
        .map((map) => map.invert())
    )
    const fromB = later.map(step.from, 1)
    const fromA = earlier.map(step.from, 1)
    const size = step.slice.size + (isMove ? step.gapTo - step.gapFrom : 0)
    ranges.push({
      fromB,
      toB: Math.max(fromB, later.map(step.from + size, -1)),
      fromA,
      toA: Math.max(fromA, earlier.map(step.to, -1)),
      ...(isMove
        ? { kept: { a: earlier.map(step.gapFrom, 1), b: later.map(step.from + step.insert, 1) } }
        : {})
    })
  })
  ranges.sort((a, b) => a.fromB - b.fromB || a.fromA - b.fromA)
  return ranges.reduce<Range[]>((joined, range) => {
    const last = joined[joined.length - 1]
    if (last && range.fromB <= last.toB && range.fromA <= last.toA) {
      const kept = last.kept && range.kept ? undefined : (last.kept ?? range.kept)
      const other = last.kept ? range : last
      // What is edited before the text that moved does not change where that is.
      last.kept = kept && other.toB <= kept.b && other.toA <= kept.a ? kept : undefined
      last.toB = Math.max(last.toB, range.toB)
      last.fromA = Math.min(last.fromA, range.fromA)
      last.toA = Math.max(last.toA, range.toA)
    } else joined.push({ ...range })
    return joined
  }, [])
}

const textOf = (doc: PMNode, from: number, to: number): string =>
  doc.textBetween(from, Math.max(from, to), '', ' ')

/** The end of a range without the edges of blocks that bring it to another level. */
function levelEnd(doc: PMNode, from: number, to: number): number {
  const { depth } = doc.resolve(from)
  let end = to
  while (end > from && doc.resolve(end).depth !== depth) {
    if (!edgeAt(doc, end, -1)) return to
    end -= 1
  }
  return end
}

/** The start or the end of a block at this place, or null for text and objects. */
function edgeAt(doc: PMNode, pos: number, side: 1 | -1): PMNode | null {
  const $pos = doc.resolve(pos)
  const node = side > 0 ? $pos.nodeAfter : $pos.nodeBefore
  if (!node) return $pos.parent
  return node.isLeaf || node.isInline ? null : node
}

/** Leaves out the edges of blocks that are the same before and after. */
function withoutSameEdges(range: Range, before: PMNode, after: PMNode): Range {
  const next = { ...range }
  const isSame = (a: number, b: number, side: 1 | -1): boolean => {
    const old = edgeAt(before, a, side)
    const now = edgeAt(after, b, side)
    const isEnd = (doc: PMNode, pos: number): boolean => {
      const $pos = doc.resolve(pos)
      return !(side > 0 ? $pos.nodeAfter : $pos.nodeBefore)
    }
    return Boolean(old && now && old.sameMarkup(now) && isEnd(before, a) === isEnd(after, b))
  }
  while (next.fromA < next.toA && next.fromB < next.toB && isSame(next.fromA, next.fromB, 1)) {
    next.fromA += 1
    next.fromB += 1
  }
  while (next.fromA < next.toA && next.fromB < next.toB && isSame(next.toA, next.toB, -1)) {
    next.toA -= 1
    next.toB -= 1
  }
  return next
}

/** The change next to this place that the same person goes on with. */
function neighbour(
  doc: PMNode,
  from: number,
  to: number,
  kind: ChangeKind,
  author: string
): ChangeInfo | null {
  const type = markType(doc.type.schema, kind)
  const ofMark = (node: PMNode | null | undefined): ChangeInfo | null => {
    const mark = node?.marks.find((m) => m.type === type && m.attrs.author === author)
    return mark ? (mark.attrs as ChangeInfo) : null
  }
  const ofBlock = (node: PMNode | null | undefined): ChangeInfo | null => {
    const change = blockChange(node)
    return change?.kind === kind && change.author === author ? change : null
  }
  const $from = doc.resolve(from)
  const $to = doc.resolve(to)
  const isAtEnd = $to.parent.isTextblock && $to.parentOffset === $to.parent.content.size
  const next = isAtEnd && $to.depth ? doc.resolve($to.after()).nodeAfter : $to.nodeAfter
  const found =
    ofMark($from.nodeBefore) ??
    ofMark($from.nodeBefore?.lastChild) ??
    ($from.parentOffset ? null : ofBlock($from.parent)) ??
    ofMark($to.nodeAfter) ??
    ofBlock(next)
  return found && { id: found.id, author: found.author, at: found.at }
}

/** A block that comes and goes as one: an object, a table, a closed frame. */
const isWhole = (node: PMNode): boolean =>
  node.isAtom || Boolean(node.type.spec.isolating || node.type.spec.tableRole === 'table')

/** Whether the text is in a block that is new itself. */
function isInNewBlock(doc: PMNode, pos: number): boolean {
  const $pos = doc.resolve(pos)
  for (let depth = $pos.depth; depth > 0; depth -= 1) {
    const node = $pos.node(depth)
    if (isWhole(node) && blockChange(node)?.kind === 'insert') return true
  }
  return false
}

function markPlaces(
  tr: Transaction,
  from: number,
  to: number,
  kind: 'insert' | 'delete',
  info: ChangeInfo
): void {
  const { doc } = tr
  const { schema } = doc.type
  const type = markType(schema, kind)
  if (!type) return
  const others = (['insert', 'delete', 'format'] as const).flatMap((k) => markType(schema, k) ?? [])

  doc.nodesBetween(from, to, (node, pos, parent) => {
    const end = pos + node.nodeSize
    if (node.isInline) {
      if (!parent?.type.allowsMarkType(type)) return false
      const [start, stop] = [Math.max(pos, from), Math.min(end, to)]
      if (kind === 'insert') {
        others.forEach((other) => tr.removeMark(start, stop, other))
        tr.addMark(start, stop, type.create({ ...info }))
      } else if (!type.isInSet(node.marks)) {
        tr.addMark(start, stop, type.create({ ...info }))
      }
      return false
    }
    if (pos < from) return true
    const isOne = isWhole(node) && end <= to
    if (!isOne && !node.isTextblock) return true
    const over = blockChange(node)
    if (kind === 'insert') tr.setNodeAttribute(pos, 'change', { kind, ...info })
    // What its own author takes back is not a change any more.
    else if (over?.kind !== 'delete' && !(over?.kind === 'insert' && over.author === info.author)) {
      const change: BlockChange = { kind, ...info, ...(over ? { over } : {}) }
      tr.setNodeAttribute(pos, 'change', change)
    }
    return !isOne
  })
}

/** Marks what is back as deleted. What its author had added is gone for good. */
function markRemoved(
  tr: Transaction,
  from: number,
  to: number,
  author: string,
  makeInfo: () => ChangeInfo
): void {
  markPlaces(tr, from, to, 'delete', neighbour(tr.doc, from, to, 'delete', author) ?? makeInfo())
  const own = changeParts(tr.doc, from, to).filter(
    (part) =>
      part.kind === 'insert' &&
      part.author === author &&
      (part.to <= to || tr.doc.nodeAt(part.from)?.isTextblock)
  )
  settle(tr, own, false)
}

function markAdded(
  tr: Transaction,
  from: number,
  to: number,
  author: string,
  makeInfo: () => ChangeInfo
): void {
  if (to <= from || isInNewBlock(tr.doc, from)) return
  markPlaces(tr, from, to, 'insert', neighbour(tr.doc, from, to, 'insert', author) ?? makeInfo())
}

export const ID_NAME = /^(change|id|uuid|uid|.*Id)$/
const sameAttrs = (a: PMNode['attrs'], b: PMNode['attrs']): boolean =>
  Object.keys(a).every(
    (key) => ID_NAME.test(key) || JSON.stringify(a[key]) === JSON.stringify(b[key])
  )

const stepRange = (step: Step): [number, number] | null => {
  if (step instanceof AddMarkStep || step instanceof RemoveMarkStep) return [step.from, step.to]
  if (step instanceof ReplaceAroundStep) return [step.from, step.to]
  if (step instanceof AttrStep) return [step.pos, step.pos + 1]
  return null
}

/** Notes how the text and the paragraphs looked before. */
function trackLooks(tr: Transaction, options: TrackOptions): void {
  const before = options.before.doc
  const ranges = options.edits
    .filter(({ isTracked }) => isTracked)
    .flatMap((edit) => edit.tr.steps.flatMap((step) => [stepRange(step)]))
  // A list, a quote or a move changes more than the looks: it is not tracked.
  if (!ranges.length || ranges.includes(null) || before.content.size !== tr.doc.content.size) return
  const spans = ranges as [number, number][]
  const from = Math.min(...spans.map(([start]) => start))
  const to = Math.min(tr.doc.content.size, Math.max(...spans.map(([, end]) => end)))
  const info = { id: options.newId(), author: options.author, at: options.now }
  const { schema } = tr.doc.type
  const type = markType(schema, 'format')
  const insertion = markType(schema, 'insert')
  if (!type || !insertion) return

  before.nodesBetween(from, to, (old, pos, parent) => {
    const end = pos + old.nodeSize
    if (old.isInline) {
      if (!parent?.type.allowsMarkType(type)) return false
      tr.doc.nodesBetween(Math.max(pos, from), Math.min(end, to), (node, at) => {
        if (!node.isInline) return
        const [start, stop] = [Math.max(at, pos, from), Math.min(at + node.nodeSize, end, to)]
        const noted = type.isInSet(node.marks) as Mark | undefined
        if (start >= stop || insertion.isInSet(node.marks)) return
        const looks = writeLooks(node.marks)
        if (looks === writeLooks(old.marks)) return
        if (noted && noted.attrs.before === looks) tr.removeMark(start, stop, noted)
        else if (!noted)
          tr.addMark(start, stop, type.create({ ...info, before: writeLooks(old.marks) }))
      })
      return false
    }
    const node = tr.doc.nodeAt(pos)
    if (!old.isTextblock || !node || pos < from) return true
    const noted = blockChange(node)
    if (noted && noted.kind !== 'format') return true
    const was = noted?.before ?? { type: old.type.name, attrs: { ...old.attrs, change: null } }
    const isBack = node.type.name === was.type && sameAttrs(node.attrs, was.attrs)
    if (isBack && noted) tr.setNodeAttribute(pos, 'change', null)
    else if (!isBack && !noted) {
      tr.setNodeAttribute(pos, 'change', { kind: 'format', ...info, before: was })
    }
    return true
  })
}

/** The transaction that makes these edits tracked ones, or null if there is nothing to do. */
export function track(options: TrackOptions): Transaction | null {
  const { edits, before, after, author } = options
  const { tr } = after
  const ranges = replacedRanges(edits, before).map((range) =>
    range.kept ? range : withoutSameEdges(range, before.doc, after.doc)
  )
  const id = options.newId()
  const makeInfo = (): ChangeInfo => ({ id, author, at: options.now })
  const head = after.selection.empty ? after.selection.head : null
  let isCursorBefore = false
  let cursor: number | null = null

  for (const { fromA, toA, fromB, toB, kept } of ranges.reverse()) {
    const old = before.doc.slice(fromA, toA)
    // The added text stays where it is, and the removed one comes back before it.
    const isSimple =
      !kept && (!old.size || !new ReplaceStep(fromB, fromB, old).apply(tr.doc).failed)
    if (isSimple) {
      markAdded(tr, fromB, toB, author, makeInfo)
      if (!old.size) continue
      tr.step(new ReplaceStep(fromB, fromB, old))
      markRemoved(tr, fromB, fromB + old.size, author, makeInfo)
      if (head !== fromB || toB > fromB) continue
      const was = before.selection
      isCursorBefore = was.empty ? was.head !== fromA : !options.isForward
      continue
    }
    // The paragraphs do not line up any more: first as it was, then the added text.
    const changed = tr.doc
    if (tr.maybeStep(new ReplaceStep(fromB, toB, old)).failed) continue
    const at = kept ? fromB + kept.a - fromA : fromB
    const size = kept ? 0 : old.size
    const words = textOf(tr.doc, at, at + size)
    const putBack = (to: number): Transform =>
      new Transform(tr.doc).replace(at, at, changed.slice(fromB, to))
    const oldEndIn = (by: Transform): number => by.mapping.map(at + size, -1)
    let back = putBack(kept?.b ?? toB)
    const isInLine = textOf(back.doc, back.mapping.map(at, 1), oldEndIn(back)) === words
    if (!isInLine) back = putBack(levelEnd(changed, fromB, toB))
    back.steps.forEach((step) => tr.step(step))
    const end = back.mapping.map(at, 1)
    const oldEnd = oldEndIn(back)
    markAdded(tr, at, end, author, makeInfo)
    if (kept) markRemoved(tr, fromB, at, author, makeInfo)
    else markRemoved(tr, end, oldEnd, author, makeInfo)
    cursor = kept ? end : at
  }
  if (!ranges.length) trackLooks(tr, options)
  if (!tr.docChanged) return null
  if (cursor !== null) {
    tr.setSelection(Selection.near(tr.doc.resolve(Math.min(cursor, tr.doc.content.size)), -1))
  } else if (head !== null && isCursorBefore) {
    tr.setSelection(Selection.near(tr.doc.resolve(tr.mapping.map(head, -1)), -1))
  }
  if (after.storedMarks) tr.setStoredMarks(after.storedMarks)
  return tr
}
