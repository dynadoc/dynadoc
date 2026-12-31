/**
 * Changes the structure of lists.
 *
 * In the document a sub-list is inside an item. In Word and WPS a list is a row
 * of paragraphs, each with a level, and every command changes the paragraphs
 * that are selected and no others. So a command here reads the lists as such a
 * row, changes the row, and builds the lists again.
 */
import { Fragment, type Node as PMNode, type Schema } from '@tiptap/pm/model'
import { NodeSelection, TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state'
import {
  isList,
  LEVEL_STEP,
  MAX_LEVELS,
  type LevelStyle,
  type ListKind,
  type ListLevels
} from './listLevels'
import { isCarrier, itemNumbers, type ItemNumber } from './listNumbering'

/** One paragraph of the row. */
interface Row {
  block: PMNode
  pos: number
  /** 0 for the first level, -1 for text that is in no list. */
  level: number
  kind: ListKind
  /** Text of an item after its first paragraph: it has no number. */
  isPlain: boolean
  itemAttrs: Record<string, unknown> | null
  list: PMNode | null
  root: PMNode | null
  isFirst: boolean
  /** A list of its own, even beside one of the same kind. */
  isApart: boolean
  hasMoved: boolean
}

/** Neighbours in one parent: lists, and the text to put in a list. */
interface Range {
  parent: PMNode
  /** The position of the first one. */
  from: number
  to: number
  nodes: PMNode[]
}

interface Change {
  rows: Row[]
  /** The rows of the selection. */
  chosen: Row[]
  isCursor: boolean
  /** Changes the attributes of the outermost lists of the chosen rows. */
  editRoots: (edit: (attrs: Record<string, any>) => Record<string, any>) => void
}

const TEXT_BLOCKS = new Set(['paragraph', 'heading'])

interface Block {
  node: PMNode
  pos: number
}

const isItem = (node: PMNode): boolean =>
  node.type.name === 'listItem' || node.type.name === 'taskItem'

/** The depth of the outermost list around `pos`, or -1. A table in an item starts anew. */
function listDepth(doc: PMNode, pos: number): number {
  const $pos = doc.resolve(pos)
  let found = -1
  for (let depth = $pos.depth; depth > 0; depth -= 1) {
    if (isList($pos.node(depth))) found = depth
    else if (!isItem($pos.node(depth))) break
  }
  return found
}

export const isInList = (state: EditorState): boolean =>
  chosenBlocks(state).some(({ pos }) => listDepth(state.doc, pos) > 0)

/** The paragraphs of the selection. A selected number stands for its paragraph. */
function chosenBlocks(state: EditorState): Block[] {
  const { doc, selection } = state
  const blocks: Block[] = []
  if (selection instanceof NodeSelection && !selection.node.isTextblock) {
    let isDone = false
    selection.node.descendants((node, offset) => {
      if (!isDone && node.isTextblock) {
        blocks.push({ node, pos: selection.from + 1 + offset })
        isDone = true
      }
      return !isDone
    })
    return blocks
  }
  for (const { $from, $to } of selection.ranges) {
    doc.nodesBetween($from.pos, $to.pos, (node, pos) => {
      if (!node.isTextblock) return true
      // A selection that ends at the start of a paragraph does not take it.
      const isTouched = $to.pos === pos + 1 && $from.pos < pos
      if (TEXT_BLOCKS.has(node.type.name) && !isTouched) blocks.push({ node, pos })
      return false
    })
  }
  return blocks
}

/** The neighbours to change, together with the lists right before and after. */
function rangesOf(state: EditorState, blocks: Block[], withText: boolean): Range[] {
  const ranges: Range[] = []
  for (const { pos } of blocks) {
    const $pos = state.doc.resolve(pos)
    const listAt = listDepth(state.doc, pos)
    const isText = listAt < 0
    if (isText && !withText) continue
    const depth = isText ? $pos.depth : listAt - 1
    const parent = $pos.node(depth)
    const start = $pos.start(depth)
    const index = $pos.index(depth)
    if (isText && !parent.canReplaceWith(index, index + 1, state.schema.nodes.bulletList)) continue
    let first = index
    let last = index
    while (first > 0 && isList(parent.child(first - 1))) first -= 1
    while (last < parent.childCount - 1 && isList(parent.child(last + 1))) last += 1
    const offsetOf = (child: number): number => {
      let offset = start
      for (let at = 0; at < child; at += 1) offset += parent.child(at).nodeSize
      return offset
    }
    let from = offsetOf(first)
    let to = offsetOf(last + 1)
    // Only direct neighbours go together: what is between two texts is left alone.
    const previous = ranges[ranges.length - 1]
    const known =
      previous?.parent === parent && from <= previous.to && to >= previous.from ? previous : null
    if (known) {
      from = Math.min(from, known.from)
      to = Math.max(to, known.to)
    }
    const nodes: PMNode[] = []
    parent.forEach((child, offset) => {
      if (start + offset >= from && start + offset < to) nodes.push(child)
    })
    if (known) Object.assign(known, { from, to, nodes })
    else ranges.push({ parent, from, to, nodes })
  }
  return ranges
}

function readRows({ nodes, from }: Range): Row[] {
  const rows: Row[] = []
  const add = (row: Partial<Row> & Pick<Row, 'block' | 'pos' | 'level'>): void => {
    rows.push({
      kind: 'bulletList',
      isPlain: false,
      itemAttrs: null,
      list: null,
      root: null,
      isFirst: false,
      isApart: false,
      hasMoved: false,
      ...row
    })
  }
  const readList = (list: PMNode, pos: number, level: number, root: PMNode): void => {
    let isFirst = true
    list.forEach((item, itemOffset) => {
      const itemPos = pos + 1 + itemOffset
      item.forEach((child, offset, index) => {
        const childPos = itemPos + 1 + offset
        if (isList(child)) {
          readList(child, childPos, level + 1, root)
          return
        }
        const kind = listKind(list)
        const isPlain = index > 0
        add({
          block: child,
          pos: childPos,
          level,
          kind,
          isPlain,
          itemAttrs: isPlain ? null : item.attrs,
          list,
          root,
          isFirst: isFirst && !isPlain
        })
        if (!isPlain) isFirst = false
      })
    })
  }
  let pos = from
  for (const node of nodes) {
    if (isList(node)) readList(node, pos, 0, node)
    else add({ block: node, pos, level: -1 })
    pos += node.nodeSize
  }
  return rows
}

interface OpenItem {
  attrs: Record<string, unknown> | null
  children: (PMNode | OpenList)[]
}
interface OpenList {
  kind: ListKind
  attrs: Record<string, any> | null
  source: PMNode | null
  root: PMNode | null
  isSealed: boolean
  items: OpenItem[]
}

const listKind = (list: PMNode): ListKind => list.type.name as ListKind

/** The attributes a list made from a part of another one starts with. */
function partAttrs(source: PMNode, isStart: boolean): Record<string, any> {
  if (source.type.name !== 'orderedList' || isStart) return { ...source.attrs }
  return { ...source.attrs, start: null, continues: true, continueAuto: false }
}

function buildNodes(
  rows: Row[],
  schema: Schema,
  editRoot: (root: PMNode | null, attrs: Record<string, any>) => Record<string, any>
): PMNode[] {
  const out: (PMNode | OpenList)[] = []
  const stack: OpenList[] = []

  /** The lists that are built already: what is left of them goes on counting. */
  const started = new Set<PMNode>()

  const attrsOf = (source: PMNode): Record<string, any> => {
    const attrs = partAttrs(source, !started.has(source))
    started.add(source)
    return attrs
  }

  const openList = (row: Row): void => {
    const level = stack.length
    // A sub-list without an item above it: an item is made only to hold it.
    const holder = stack[level - 1]
    if (holder && !holder.items.length) holder.items.push({ attrs: null, children: [] })

    const isTarget = level === row.level
    const source = isTarget && !row.hasMoved ? row.list : level === 0 ? row.root : null
    const kind = isTarget ? row.kind : level === 0 && row.root ? listKind(row.root) : row.kind
    let attrs: Record<string, any> | null =
      source && listKind(source) === kind ? attrsOf(source) : null
    if (level === 0 && row.root) {
      const { levels, preset } = row.root.attrs
      attrs = { ...attrs, levels, ...(kind === 'taskList' ? {} : { preset }) }
    } else if (attrs?.levels) {
      attrs = { ...attrs, levels: null }
    }
    const list: OpenList = {
      kind,
      attrs,
      source,
      root: level === 0 ? row.root : null,
      isSealed: row.isApart,
      items: []
    }
    if (holder) holder.items[holder.items.length - 1].children.push(list)
    else out.push(list)
    stack.push(list)
  }

  for (const row of rows) {
    if (row.level < 0 || (row.isPlain && !stack.length)) {
      stack.length = 0
      out.push(row.block)
      continue
    }
    if (row.isPlain) {
      stack.length = Math.min(stack.length, row.level + 1)
      stack[stack.length - 1].items.at(-1)!.children.push(row.block)
      continue
    }
    if (stack.length > row.level + 1) stack.length = row.level + 1
    const current = stack[row.level]
    if (current) {
      const isOtherList =
        row.isFirst && !row.hasMoved && !!current.source && current.source !== row.list
      const isBarrier = row.isApart || (current.isSealed && row.isFirst && !row.hasMoved)
      if (current.kind !== row.kind || isOtherList || isBarrier) {
        stack.pop()
      } else if (!current.source && row.list && row.list.type.name === row.kind) {
        // New items were put before this list: it is that list, with more items.
        current.source = row.list
        current.root = row.root
        current.attrs = attrsOf(row.list)
      }
    }
    while (stack.length <= row.level) openList(row)
    stack[row.level].items.push({ attrs: row.itemAttrs, children: [row.block] })
  }

  const close = (list: OpenList, isRoot: boolean): PMNode => {
    const itemType = schema.nodes[list.kind === 'taskList' ? 'taskItem' : 'listItem']
    const attrs = isRoot ? editRoot(list.root, list.attrs ?? {}) : list.attrs
    const items = list.items.map((item) =>
      itemType.create(
        item.attrs,
        item.children.map((child) => ('items' in child ? close(child, false) : child))
      )
    )
    return schema.nodes[list.kind].create(attrs, items)
  }
  return out.map((entry) => ('items' in entry ? close(entry, true) : entry))
}

/** The places of the paragraphs of `nodes`, in their order. */
function textPlaces(nodes: readonly PMNode[], from: number): number[] {
  const places: number[] = []
  let pos = from
  for (const node of nodes) {
    if (node.isTextblock) places.push(pos)
    else {
      const start = pos + 1
      node.descendants((child, offset) => {
        if (child.isTextblock) places.push(start + offset)
        return !child.isTextblock
      })
    }
    pos += node.nodeSize
  }
  return places
}

/** The item whose number shows before the paragraph at `pos`. */
function itemAt(doc: PMNode, pos: number): number | null {
  const $pos = doc.resolve(pos)
  return $pos.parent.type.name === 'listItem' && $pos.index() === 0 ? $pos.before() : null
}

/**
 * Runs `edit` on the rows of the selection and puts the result in `tr`.
 * The order of the paragraphs never changes, so the cursor keeps its place.
 */
function changeLists(
  state: EditorState,
  tr: Transaction,
  edit: (change: Change) => boolean,
  withText = false
): boolean {
  const blocks = chosenBlocks(state)
  const isCursor = state.selection.empty || state.selection instanceof NodeSelection
  const ranges = rangesOf(state, blocks, withText).sort((a, b) => b.from - a.from)
  const { anchor, head } = state.selection
  const isNumber = state.selection instanceof NodeSelection
  let place = { anchor: isNumber ? (blocks[0]?.pos ?? anchor) + 1 : anchor, head }
  if (isNumber) place.head = place.anchor
  let hasChanged = false

  for (const range of ranges) {
    const rows = readRows(range)
    const chosen = rows.filter((row) => blocks.some(({ pos }) => pos === row.pos))
    if (!chosen.length) continue
    const edits: ((attrs: Record<string, any>) => Record<string, any>)[] = []
    const editRoots: Change['editRoots'] = (next) => edits.push(next)
    if (!edit({ rows, chosen, isCursor, editRoots })) continue

    const editedRoots = new Set(chosen.map((row) => row.root))
    const nodes = buildNodes(rows, state.schema, (root, attrs) =>
      editedRoots.has(root) ? edits.reduce((value, next) => next(value), attrs) : attrs
    )
    const before = textPlaces(range.nodes, range.from)
    const after = textPlaces(nodes, range.from)
    const size = nodes.reduce((sum, node) => sum + node.nodeSize, 0)
    const shift = size - (range.to - range.from)
    const move = (pos: number): number => {
      if (pos >= range.to) return pos + shift
      if (pos < range.from) return pos
      let index = before.length - 1
      while (index > 0 && before[index] > pos) index -= 1
      return after[index] + (pos - before[index])
    }
    place = { anchor: move(place.anchor), head: move(place.head) }

    // What did not change stays, so that it is not drawn or sent again.
    let start = 0
    while (
      start < nodes.length &&
      start < range.nodes.length &&
      nodes[start].eq(range.nodes[start])
    ) {
      start += 1
    }
    let end = 0
    while (
      end < nodes.length - start &&
      end < range.nodes.length - start &&
      nodes[nodes.length - 1 - end].eq(range.nodes[range.nodes.length - 1 - end])
    ) {
      end += 1
    }
    const sizeOf = (list: PMNode[]): number => list.reduce((sum, node) => sum + node.nodeSize, 0)
    const from = range.from + sizeOf(range.nodes.slice(0, start))
    const to = range.to - sizeOf(range.nodes.slice(range.nodes.length - end))
    tr.replaceWith(from, to, Fragment.from(nodes.slice(start, nodes.length - end)))
    hasChanged = true
  }
  if (!hasChanged) return false

  const item = isNumber ? itemAt(tr.doc, place.anchor - 1) : null
  tr.setSelection(
    item !== null
      ? NodeSelection.create(tr.doc, item)
      : TextSelection.between(tr.doc.resolve(place.anchor), tr.doc.resolve(place.head))
  )
  tr.scrollIntoView()
  return true
}

// ── The commands ─────────────────────────────────────────────────────────────

export function moveLevel(state: EditorState, tr: Transaction, step: 1 | -1): boolean {
  return changeLists(state, tr, ({ chosen }) => {
    let hasChanged = false
    for (const row of chosen) {
      const level = row.level + step
      if (level < 0 || level >= MAX_LEVELS) continue
      Object.assign(row, { level, hasMoved: true })
      hasChanged = true
    }
    return hasChanged
  })
}

export function setLevel(state: EditorState, tr: Transaction, level: number): boolean {
  return changeLists(state, tr, ({ chosen }) => {
    const moved = chosen.filter((row) => row.level !== level && !row.isPlain)
    for (const row of moved) Object.assign(row, { level, hasMoved: true })
    return moved.length > 0
  })
}

/** With only a cursor the whole list changes, as when a style is picked in Word. */
function rowsToConvert({ rows, chosen, isCursor }: Change): Row[] {
  const { list, isPlain } = chosen[0]
  if (!isCursor || !list || isPlain) return chosen
  return rows.filter((row) => row.list === list && !row.isPlain)
}

function convert(change: Change, kind: ListKind): void {
  for (const row of rowsToConvert(change)) {
    if (row.level < 0) row.level = 0
    if (row.kind !== kind || row.isPlain) {
      const isTask = kind === 'taskList' || row.kind === 'taskList'
      Object.assign(row, {
        kind,
        isPlain: false,
        hasMoved: true,
        itemAttrs: isTask ? null : row.itemAttrs
      })
    }
  }
}

/** The text of an item stays under the item before it. The first one leaves the list. */
function removeNumber(rows: Row[], row: Row): void {
  const before = rows[rows.indexOf(row) - 1]
  if (row.level > 0 && before && before.level >= 0) row.isPlain = true
  else row.level = -1
  row.hasMoved = true
}

export function removeList(state: EditorState, tr: Transaction): boolean {
  return changeLists(state, tr, ({ rows, chosen }) => {
    const listed = chosen.filter((row) => row.level >= 0)
    for (const row of listed) {
      if (row.isPlain) row.level = -1
      else removeNumber(rows, row)
    }
    return listed.length > 0
  })
}

export function toggleList(state: EditorState, tr: Transaction, kind: ListKind): boolean {
  const blocks = chosenBlocks(state)
  const chosen = rangesOf(state, blocks, true)
    .flatMap(readRows)
    .filter((row) => blocks.some(({ pos }) => pos === row.pos))
  const isOn = chosen.every((row) => row.level >= 0 && row.kind === kind && !row.isPlain)
  if (isOn && chosen.length) return removeList(state, tr)
  return changeLists(
    state,
    tr,
    (change) => {
      convert(change, kind)
      return true
    },
    true
  )
}

const partOf = (kind: ListKind): 'number' | 'bullet' =>
  kind === 'orderedList' ? 'number' : 'bullet'

function withLevel(
  levels: ListLevels | null,
  level: number,
  kind: ListKind,
  style: LevelStyle
): ListLevels {
  const next = Array.from({ length: Math.max(level + 1, levels?.length ?? 0) }, (_value, at) =>
    levels?.[at] ? { ...levels[at] } : null
  )
  next[level] = { ...next[level], [partOf(kind)]: style }
  return next
}

/** Text that joins no list yet gets one of its own when it is to look different. */
function setApart({ rows, chosen }: Change): void {
  if (chosen.some((row) => row.list)) return
  chosen[0].isApart = true
}

/** Gives the levels of the selection the look `styleOf` returns, in their whole list. */
export function applyStyle(
  state: EditorState,
  tr: Transaction,
  kind: 'orderedList' | 'bulletList',
  styleOf: (level: number, current: LevelStyle | undefined) => LevelStyle
): boolean {
  return changeLists(
    state,
    tr,
    (change) => {
      setApart(change)
      convert(change, kind)
      const levels = new Set(change.chosen.map((row) => row.level))
      change.editRoots((attrs) => {
        let next = attrs.levels as ListLevels | null
        for (const level of levels) {
          const current = next?.[level]?.[partOf(kind)] ?? undefined
          next = withLevel(next, level, kind, styleOf(level, current))
        }
        return { ...attrs, levels: next }
      })
      return true
    },
    true
  )
}

/** Gives every level of the list its look at once. */
export function applyLevels(
  state: EditorState,
  tr: Transaction,
  kind: 'orderedList' | 'bulletList',
  levels: ListLevels
): boolean {
  return changeLists(
    state,
    tr,
    (change) => {
      setApart(change)
      const roots = new Set(change.chosen.map((row) => row.root).filter(Boolean))
      const rows = change.isCursor
        ? change.rows.filter((row) => roots.has(row.root) && !row.isPlain)
        : []
      convert({ ...change, chosen: change.chosen, isCursor: false }, kind)
      for (const row of rows) {
        if (row.kind !== 'taskList') row.kind = kind
      }
      change.editRoots((attrs) => ({ ...attrs, levels, preset: 'default', styleType: null }))
      return true
    },
    true
  )
}

/** Enter in an empty item: one level up, and out of the list from the first one. */
export function leaveLevel(state: EditorState, tr: Transaction): boolean {
  const { $from, empty } = state.selection
  if (!empty || $from.parent.content.size) return false
  return changeLists(state, tr, ({ chosen: [row] }) => {
    // An empty line under an item becomes the next item.
    if (row.isPlain) row.isPlain = false
    else row.level -= 1
    row.hasMoved = true
    return true
  })
}

/** Backspace before the first letter of an item: takes its number away. */
export function removeNumberAtStart(state: EditorState, tr: Transaction): boolean {
  const { $from, empty } = state.selection
  if (!empty || $from.parentOffset > 0) return false
  return changeLists(state, tr, ({ rows, chosen: [row] }) => {
    if (row.isPlain) return false
    const before = rows[rows.indexOf(row) - 1]
    if (before && before.level >= 0) row.isPlain = true
    else row.level = -1
    row.hasMoved = true
    return true
  })
}

// ── Numbers ──────────────────────────────────────────────────────────────────

/** The item of the cursor, or the first one of the selection. */
export function currentItem(state: EditorState): ItemNumber | null {
  const [block] = chosenBlocks(state)
  if (!block) return null
  let found: ItemNumber | null = null
  for (const entry of itemNumbers(state)) {
    if (entry.pos > block.pos) break
    if (block.pos < entry.pos + entry.item.nodeSize && !isCarrier(entry.item)) found = entry
  }
  return found
}

const isFirstNumber = ({ list, index }: ItemNumber): boolean => {
  for (let at = 0; at < index; at += 1) if (!isCarrier(list.child(at))) return false
  return true
}

/** The items after this one count on from it. */
export function setNumber(state: EditorState, tr: Transaction, value: number): boolean {
  const entry = currentItem(state)
  if (!entry || entry.list.type.name !== 'orderedList') return false
  const isFirst = isFirstNumber(entry)
  tr.setNodeAttribute(entry.pos, 'value', isFirst ? null : value)
  if (isFirst) {
    tr.setNodeAttribute(entry.listPos, 'start', value)
    tr.setNodeAttribute(entry.listPos, 'continues', false)
    tr.setNodeAttribute(entry.listPos, 'continueAuto', false)
  }
  return true
}

/** Goes on from the item before, or from the list before. */
export function continueNumber(state: EditorState, tr: Transaction): boolean {
  const entry = currentItem(state)
  if (!entry || entry.list.type.name !== 'orderedList') return false
  tr.setNodeAttribute(entry.pos, 'value', null)
  if (isFirstNumber(entry)) {
    tr.setNodeAttribute(entry.listPos, 'start', null)
    tr.setNodeAttribute(entry.listPos, 'continues', true)
    tr.setNodeAttribute(entry.listPos, 'continueAuto', false)
  }
  return true
}

/** True when there is a number before this one to go on from. */
export function canContinue(state: EditorState): boolean {
  const entry = currentItem(state)
  if (!entry || entry.list.type.name !== 'orderedList') return false
  if (!isFirstNumber(entry)) return entry.item.attrs.value !== null
  if (entry.list.attrs.continues) return false
  return itemNumbers(state).some(
    ({ pos, level, value }) => pos < entry.pos && level === entry.level && value !== null
  )
}

// ── Keys ─────────────────────────────────────────────────────────────────────

/** Delete at the end of an item: the next one comes behind it, without its number. */
export function joinNext(state: EditorState, tr: Transaction): boolean {
  const { $from, empty } = state.selection
  if (!empty || $from.parentOffset < $from.parent.content.size) return false
  return changeLists(state, tr, ({ rows, chosen: [row] }) => {
    const next = rows[rows.indexOf(row) + 1]
    if (!next?.block.isTextblock || next.level < 0) return false
    row.block = row.block.copy(row.block.content.append(next.block.content))
    rows.splice(rows.indexOf(next), 1)
    return true
  })
}

/** Backspace at the start of text without a number: it goes behind the text before. */
export function joinPrevious(state: EditorState, tr: Transaction): boolean {
  const { $from, empty } = state.selection
  if (!empty || $from.parentOffset > 0 || listDepth(state.doc, $from.before()) < 0) return false
  let end = -1
  state.doc.nodesBetween(0, $from.before(), (node, pos) => {
    if (node.isTextblock && pos < $from.before()) end = pos + 1 + node.content.size
    return !node.isTextblock
  })
  if (end < 0 || listDepth(state.doc, end) < 0) return false
  const before = Object.create(state, {
    selection: { value: TextSelection.create(state.doc, end) }
  }) as EditorState
  return joinNext(before, tr)
}

/** True for the text of an item after its first paragraph. */
export const isPlainText = (state: EditorState): boolean => {
  const { $from } = state.selection
  return $from.depth > 1 && isItem($from.node(-1)) && $from.index(-1) > 0
}

// ── Text in no list ──────────────────────────────────────────────────────────

const MARGIN = /(?:^|;)\s*margin-left\s*:\s*([\d.]+)pt\s*/i

/** Moves paragraphs that are in no list away from the margin, or back to it. */
export function indentText(state: EditorState, tr: Transaction, step: 1 | -1): boolean {
  let hasChanged = false
  for (const { node, pos } of chosenBlocks(state)) {
    if (listDepth(state.doc, pos) > 0) continue
    const style = (node.attrs.style as string | null) ?? ''
    const margin = Number(MARGIN.exec(style)?.[1] ?? 0)
    const next = Math.max(0, Math.min(20, Math.round(margin / LEVEL_STEP) + step)) * LEVEL_STEP
    if (next === margin) continue
    const rest = style.replace(MARGIN, '').replace(/^;|;\s*$/g, '')
    const parts = [rest, next ? `margin-left: ${next}pt` : ''].filter(Boolean)
    tr.setNodeAttribute(pos, 'style', parts.join('; ') || null)
    hasChanged = true
  }
  return hasChanged
}
