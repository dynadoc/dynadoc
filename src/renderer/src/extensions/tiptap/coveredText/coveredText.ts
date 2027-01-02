/** What Protect and Visibility share: a text put away in one node, and given back as it was. */
import { Fragment, type Node as PMNode, type Schema } from '@tiptap/pm/model'

export interface TextRange {
  from: number
  to: number
}

/** The attributes that keep a text. `content` is newer than `value` and `marks`. */
export interface CoveredAttrs {
  content?: unknown
  value?: string
  marks?: unknown
}

const parsed = (value: unknown): unknown => {
  if (typeof value !== 'string') return value
  try {
    return JSON.parse(value)
  } catch {
    return null
  }
}

/** A list kept in an attribute: read from a file it is text. */
export const listOf = <T>(value: unknown): T[] => {
  const list = parsed(value)
  return Array.isArray(list) ? list : []
}

/**
 * The text of each paragraph between two places, which `typeName` may replace.
 * Each paragraph keeps its own: so the document keeps its paragraphs, lists and
 * tables. `skipped` counts what cannot be covered: pictures, code.
 */
export function coverableRanges(
  doc: PMNode,
  from: number,
  to: number,
  typeName: string
): { ranges: TextRange[]; skipped: number } {
  const type = doc.type.schema.nodes[typeName]
  const ranges: TextRange[] = []
  let skipped = 0
  doc.nodesBetween(from, to, (node, pos) => {
    if (!node.isTextblock) {
      if (node.isBlock && node.isLeaf) skipped += 1
      return true
    }
    const range = {
      from: Math.max(from, pos + 1),
      to: Math.min(to, pos + 1 + node.content.size)
    }
    if (range.from >= range.to) return false
    const inside = doc.slice(range.from, range.to).content
    let isCovered = true
    inside.forEach((child) => {
      isCovered &&= child.type === type
    })
    if (isCovered) return false
    const start = doc.resolve(range.from).index()
    const end = doc.resolve(range.to).indexAfter()
    if (type && node.canReplaceWith(start, end, type)) ranges.push(range)
    else skipped += 1
    return false
  })
  return { ranges, skipped }
}

const leafText = (node: PMNode): string =>
  node.type.name === 'hardBreak'
    ? '\n'
    : `{${node.attrs.name ?? node.attrs.label ?? node.type.name}}`

/** The text of a range, to put away in a node. */
export function takeText(
  doc: PMNode,
  { from, to }: TextRange
): { content: unknown; value: string } {
  return {
    content: doc.slice(from, to).content.toJSON(),
    value: doc.textBetween(from, to, '\n', leafText)
  }
}

/** The text that a node keeps, with its formatting. */
export function textOf(schema: Schema, attrs: CoveredAttrs): Fragment {
  const content = parsed(attrs.content)
  if (Array.isArray(content) && content.length) {
    try {
      const fragment = Fragment.fromJSON(schema, content)
      fragment.forEach((node) => node.check())
      return fragment
    } catch (error) {
      console.warn('The formatting of a covered text was not read', error)
    }
  }
  if (!attrs.value) return Fragment.empty
  const marks = listOf<{ type: string }>(attrs.marks)
    .filter((mark) => schema.marks[mark?.type])
    .map((mark) => schema.markFromJSON(mark))
  return Fragment.from(schema.text(attrs.value, marks))
}

/** Words as long as the text, which say nothing about it. */
export function maskOf(length: number, letter = '█'): string {
  const size = Math.min(Math.max(Math.round(length), 4), 400)
  return Array.from({ length: size }, (_x, i) => (i % 7 === 6 && i < size - 1 ? ' ' : letter)).join(
    ''
  )
}

/**
 * Makes a copy of the editor what a reader gets: on paper, in a PDF, in the
 * reading view. What was opened to look at it is covered again.
 */
export function asReadersSee(copy: HTMLElement): void {
  copy
    .querySelectorAll('.covered-note, .secured-open, .is-condition-off')
    .forEach((part) => part.remove())
  copy.querySelectorAll('.secured.is-open').forEach((part) => part.classList.remove('is-open'))
  copy.querySelectorAll('.is-condition-off-block').forEach((part) => part.remove())
}
