/**
 * Counts the lists of a document and shows the result beside each item.
 *
 * The numbers are worked out here and not with CSS counters: a number can need
 * those of the levels above, go on from another list, or start again half way.
 */
import type { Node as PMNode } from '@tiptap/pm/model'
import { Plugin, PluginKey, type EditorState } from '@tiptap/pm/state'
import { Transform } from '@tiptap/pm/transform'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import {
  isList,
  levelLabel,
  levelStyle,
  type LevelNumber,
  type MarkerFont,
  type ResolvedStyle
} from './listLevels'

export interface ItemNumber {
  pos: number
  item: PMNode
  list: PMNode
  listPos: number
  root: PMNode
  rootPos: number
  level: number
  index: number
  /** Null for a bullet, and for an item that only holds a deeper level. */
  value: number | null
  label: string
  style: ResolvedStyle
  /** Where the text of the level above is. */
  outer: number
}

/** An item without text of its own: its level is only there for the deeper one. */
export const isCarrier = (item: PMNode): boolean => !!item.firstChild && isList(item.firstChild)

// Nodes are never changed in place, so what was found in one stays true.
const holders = new WeakMap<PMNode, boolean>()

function holdsList(node: PMNode): boolean {
  if (node.isTextblock || node.isLeaf) return false
  if (isList(node)) return true
  const known = holders.get(node)
  if (known !== undefined) return known
  let isHolder = false
  node.forEach((child) => {
    isHolder ||= holdsList(child)
  })
  holders.set(node, isHolder)
  return isHolder
}

/** The number before the first one of a list. */
function countBefore(list: PMNode, style: ResolvedStyle, level: number, last: number[]): number {
  const { start, continues, continueAuto } = list.attrs
  // Older versions wrote a start in sub-lists that they did not show.
  const own = level > 0 && continueAuto === true ? null : (start as number | null)
  const goesOn = continues === true || (own === null && style.restart === false && level > 0)
  if (goesOn && last[level] !== undefined) return last[level]
  return (own ?? style.start ?? 1) - 1
}

export function numberItems(doc: PMNode): ItemNumber[] {
  const items: ItemNumber[] = []
  /** The last number of each level, for the lists that go on from another one. */
  const last: number[] = []

  const readList = (
    list: PMNode,
    listPos: number,
    root: PMNode,
    rootPos: number,
    above: (LevelNumber | null)[],
    outer: number
  ): void => {
    const level = above.length
    const style = levelStyle(root, list, level)
    const isNumbered = list.type.name === 'orderedList'
    let count = isNumbered ? countBefore(list, style, level, last) : 0

    list.forEach((item, offset, index) => {
      const pos = listPos + 1 + offset
      const isEmpty = isCarrier(item)
      if (isNumbered && !isEmpty) count = (item.attrs.value as number | null) ?? count + 1
      const path = isNumbered
        ? [...above, { value: isEmpty ? Math.max(count, 1) : count, format: style.format! }]
        : [...above, null]
      const label = isEmpty ? '' : isNumbered ? levelLabel(style, path) : style.text
      items.push({
        pos,
        item,
        list,
        listPos,
        root,
        rootPos,
        level,
        index,
        value: isNumbered && !isEmpty ? count : null,
        label,
        style,
        outer
      })
      if (isNumbered) last[level] = count
      item.forEach((child, childOffset) => {
        const childPos = pos + 1 + childOffset
        if (isList(child)) readList(child, childPos, root, rootPos, path, style.indent)
        else if (holdsList(child)) readBlock(child, childPos + 1)
      })
    })
  }

  const readBlock = (parent: PMNode, start: number): void => {
    parent.forEach((child, offset) => {
      const pos = start + offset
      if (isList(child)) readList(child, pos, child, pos, [], 0)
      else if (holdsList(child)) readBlock(child, pos + 1)
    })
  }

  if (holdsList(doc)) readBlock(doc, 0)
  return items
}

interface Numbering {
  doc: PMNode
  items: ItemNumber[]
  marks: DecorationSet
}

const numberingKey = new PluginKey<Numbering>('listNumbering')

export function itemNumbers(state: EditorState): ItemNumber[] {
  const known = numberingKey.getState(state)
  // In a chain of commands the document can be newer than the state of the plugin.
  return known?.doc === state.doc ? known.items : numberItems(state.doc)
}

/** What an item needs to draw its number. Only plain values: they are compared. */
export interface ItemMark {
  listItem: true
  label: string
  at: number
  width: number
  align: string
  follow: string
  font: string
  size: string
  color: string
  bold: boolean
  italic: boolean
}

const isBold = (weight: unknown): boolean => weight === 'bold' || Number(weight) >= 600

/** The look all the text of a paragraph shares: its number has it too. */
function textFont(block: PMNode | null): MarkerFont {
  const looks: MarkerFont[] = []
  block?.forEach((child) => {
    if (!child.isText || !child.text?.trim()) return
    const style = child.marks.find((mark) => mark.type.name === 'textStyle')?.attrs ?? {}
    looks.push({
      family: style.fontFamily ?? undefined,
      size: style.fontSize ?? undefined,
      color: style.color ?? undefined,
      bold: isBold(style.fontWeight),
      italic: style.fontStyle === 'italic'
    })
  })
  const [first] = looks
  if (!first) return {}
  return Object.fromEntries(
    Object.entries(first).filter(([name, value]) =>
      looks.every((look) => look[name as keyof MarkerFont] === value)
    )
  )
}

function toMark({ item, label, style, outer }: ItemNumber): ItemMark {
  const own = item.attrs
  const font: MarkerFont = {
    ...(own.matchContent === false ? {} : textFont(item.firstChild)),
    ...style.font
  }
  return {
    listItem: true,
    label,
    at: style.at - outer,
    width: Math.max(0, style.indent - style.at),
    align: style.align ?? 'left',
    follow: style.follow ?? 'tab',
    font: (!own.markerFont && font.family) || '',
    size: (!own.markerSize && font.size) || '',
    color: (!own.markerColor && font.color) || '',
    bold: !own.markerWeight && font.bold === true,
    italic: !own.markerStyle && font.italic === true
  }
}

function read(doc: PMNode): Numbering {
  const items = numberItems(doc)
  const marks = items
    .filter(({ item }) => item.type.name === 'listItem')
    .map((entry) => Decoration.node(entry.pos, entry.pos + entry.item.nodeSize, {}, toMark(entry)))
  return {
    doc,
    items,
    marks: items.length ? DecorationSet.create(doc, marks) : DecorationSet.empty
  }
}

export function listNumberingPlugin(): Plugin {
  return new Plugin({
    key: numberingKey,
    state: {
      init: (_config, state) => read(state.doc),
      apply: (tr, value) => (tr.docChanged ? read(tr.doc) : value)
    },
    props: {
      decorations: (state) => numberingKey.getState(state)?.marks
    }
  })
}

/**
 * The document for a program that only knows plain HTML lists: each list says
 * the number it starts from, and its format when HTML has it.
 */
export function withPlainNumbers(doc: PMNode): PMNode {
  const tr = new Transform(doc)
  const seen = new Set<number>()
  for (const { list, listPos, item, value, style } of numberItems(doc)) {
    if (seen.has(listPos) || isCarrier(item)) continue
    seen.add(listPos)
    const isNumbered = list.type.name === 'orderedList'
    if (!isNumbered && list.type.name !== 'bulletList') continue
    tr.setNodeMarkup(listPos, undefined, {
      ...list.attrs,
      ...(isNumbered ? { start: value } : {}),
      styleType: isNumbered ? style.format : `"${style.text.replace(/["\\]/g, '')} "`
    })
  }
  return tr.doc
}
