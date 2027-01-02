/** Two versions of a text as one, where the tracked changes lead from the first to the second. */
import { Fragment, type Node as PMNode } from '@tiptap/pm/model'
import { looksOf, markType, writeLooks, type ChangeInfo } from './changes'
import { ID_NAME } from './tracking'

/** Beyond this, two long parts are not compared piece by piece. */
const MAX_PAIRS = 30_000_000
/** How much two paragraphs share to be the same one, edited. */
const ALIKE = 0.35

type Step<T> = { a?: T; b?: T }

/** What is the same in two lists, and what is only in one, in order. */
function align<T>(a: T[], b: T[], keyOf: (item: T) => string): Step<T>[] {
  const keysA = a.map(keyOf)
  const keysB = b.map(keyOf)
  let start = 0
  while (start < a.length && start < b.length && keysA[start] === keysB[start]) start += 1
  let end = 0
  while (
    end < a.length - start &&
    end < b.length - start &&
    keysA[a.length - 1 - end] === keysB[b.length - 1 - end]
  ) {
    end += 1
  }
  const rows = a.length - start - end
  const columns = b.length - start - end
  const both = (i: number, j: number): Step<T> => ({ a: a[i], b: b[j] })
  const steps = a.slice(0, start).map((_item, i) => both(i, i))

  if (rows * columns > MAX_PAIRS) {
    for (let i = 0; i < rows; i += 1) steps.push({ a: a[start + i] })
    for (let j = 0; j < columns; j += 1) steps.push({ b: b[start + j] })
  } else {
    const width = columns + 1
    const lengths = new Uint32Array((rows + 1) * width)
    for (let i = rows - 1; i >= 0; i -= 1) {
      for (let j = columns - 1; j >= 0; j -= 1) {
        lengths[i * width + j] =
          keysA[start + i] === keysB[start + j]
            ? lengths[(i + 1) * width + j + 1] + 1
            : Math.max(lengths[(i + 1) * width + j], lengths[i * width + j + 1])
      }
    }
    let [i, j] = [0, 0]
    while (i < rows || j < columns) {
      if (i < rows && j < columns && keysA[start + i] === keysB[start + j]) {
        steps.push(both(start + i, start + j))
        i += 1
        j += 1
      } else if (
        i < rows &&
        (j >= columns || lengths[(i + 1) * width + j] >= lengths[i * width + j + 1])
      ) {
        steps.push({ a: a[start + i] })
        i += 1
      } else {
        steps.push({ b: b[start + j] })
        j += 1
      }
    }
  }
  for (let k = end; k > 0; k -= 1) steps.push(both(a.length - k, b.length - k))
  return steps
}

const settingsOf = (attrs: PMNode['attrs']): string =>
  JSON.stringify(
    Object.entries(attrs)
      .filter(([name, value]) => !ID_NAME.test(name) && value !== null && value !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : 1))
  )

/** The same for two nodes that say and look the same. */
const keyOf = (node: PMNode): string => {
  const own = `${node.type.name}${settingsOf(node.attrs)}${writeLooks(node.marks)}${node.text ?? ''}`
  const inside: string[] = []
  // Texts side by side with the same looks are one text.
  node.forEach((child) => inside.push(keyOf(child)))
  return inside.length ? `${own}[${inside.join()}]` : own
}

const WORDS = /[\p{L}\p{N}]+|\s+|./gsu

function piecesOf(block: PMNode): PMNode[] {
  const pieces: PMNode[] = []
  block.forEach((child) => {
    if (!child.isText) {
      pieces.push(child)
      return
    }
    const { schema } = child.type
    for (const [word] of child.text?.matchAll(WORDS) ?? []) {
      pieces.push(schema.text(word, child.marks))
    }
  })
  return pieces
}

const wordOf = (piece: PMNode): string => piece.text ?? piece.type.name + settingsOf(piece.attrs)

const wordsOf = (node: PMNode): string[] => node.textContent.match(/[\p{L}\p{N}]+/gu) ?? []

function likeness(a: PMNode, b: PMNode): number {
  if (a.type !== b.type && !(a.isTextblock && b.isTextblock)) return 0
  const [first, second] = [wordsOf(a), wordsOf(b)]
  if (!first.length && !second.length) return a.type === b.type ? 1 : 0
  const left = new Map<string, number>()
  first.forEach((word) => left.set(word, (left.get(word) ?? 0) + 1))
  let shared = 0
  for (const word of second) {
    const count = left.get(word) ?? 0
    if (count) shared += 1
    left.set(word, count - 1)
  }
  return (2 * shared) / (first.length + second.length)
}

export function compareDocs(before: PMNode, after: PMNode, info: ChangeInfo): PMNode {
  const { schema } = before.type
  const marks = {
    insert: markType(schema, 'insert'),
    delete: markType(schema, 'delete'),
    format: markType(schema, 'format')
  }

  const markPiece = (piece: PMNode, kind: 'insert' | 'delete'): PMNode => {
    const mark = marks[kind]?.create({ ...info })
    return mark ? piece.mark(mark.addToSet(piece.marks)) : piece
  }

  const markAll = (node: PMNode, kind: 'insert' | 'delete'): PMNode => {
    if (node.isInline) return markPiece(node, kind)
    const change = { kind, ...info }
    if (node.isTextblock) {
      const canMark = marks[kind] && node.type.allowsMarkType(marks[kind])
      const pieces: PMNode[] = []
      node.forEach((child) => pieces.push(canMark ? markPiece(child, kind) : child))
      return node.type.create({ ...node.attrs, change }, pieces, node.marks)
    }
    if (node.isAtom || node.type.spec.isolating || node.type.spec.tableRole) {
      return node.type.create({ ...node.attrs, change }, node.content, node.marks)
    }
    const children: PMNode[] = []
    node.forEach((child) => children.push(markAll(child, kind)))
    return node.type.create(node.attrs, children, node.marks)
  }

  const compareTexts = (a: PMNode, b: PMNode): PMNode => {
    const pieces = align(piecesOf(a), piecesOf(b), wordOf).map(({ a: old, b: next }) => {
      if (!old) return markPiece(next as PMNode, 'insert')
      if (!next) return markPiece(old, 'delete')
      const was = writeLooks(old.marks)
      if (was === writeLooks(next.marks) || !marks.format) return old
      const kept = old.marks.filter((mark) => !looksOf([mark]).length)
      const looks = looksOf(next.marks).reduce((set, mark) => mark.addToSet(set), kept)
      return old.mark(marks.format.create({ ...info, before: was }).addToSet(looks))
    })
    const isSame = a.type === b.type && settingsOf(a.attrs) === settingsOf(b.attrs)
    const change = isSame
      ? (a.attrs.change ?? null)
      : {
          kind: 'format',
          ...info,
          before: { type: a.type.name, attrs: { ...a.attrs, change: null } }
        }
    // A fragment made this way joins the words again.
    return b.type.create(
      { ...(isSame ? a.attrs : b.attrs), change },
      Fragment.fromArray(joined(pieces)),
      a.marks
    )
  }

  const compareNodes = (a: PMNode, b: PMNode): PMNode[] => {
    const canMark = marks.insert && a.type.allowsMarkType(marks.insert)
    if (a.isTextblock && b.isTextblock && canMark && b.type.allowsMarkType(marks.insert!)) {
      return [compareTexts(a, b)]
    }
    const role = a.type.spec.tableRole
    const isGrid = role === 'table' || role === 'row'
    const canGoIn =
      a.type === b.type &&
      !a.isAtom &&
      !a.isTextblock &&
      (!a.type.spec.isolating || Boolean(role)) &&
      (!isGrid || a.childCount === b.childCount)
    if (!canGoIn) return [markAll(a, 'delete'), markAll(b, 'insert')]
    if (!isGrid) return [a.copy(Fragment.fromArray(compareLists(a, b)))]
    const children: PMNode[] = []
    for (let i = 0; i < a.childCount; i += 1) {
      const both = compareNodes(a.child(i), b.child(i))
      // A row that is not like the other: the whole table is another one.
      if (both.length > 1) return [markAll(a, 'delete'), markAll(b, 'insert')]
      children.push(both[0])
    }
    return [a.copy(Fragment.fromArray(children))]
  }

  const compareLists = (a: PMNode, b: PMNode): PMNode[] => {
    const childrenOf = (node: PMNode): PMNode[] => {
      const children: PMNode[] = []
      node.forEach((child) => children.push(child))
      return children
    }
    const result: PMNode[] = []
    let [gone, added]: [PMNode[], PMNode[]] = [[], []]
    const flush = (): void => {
      let from = 0
      for (const old of gone) {
        let best = -1
        let most = ALIKE
        for (let j = from; j < added.length && j < from + 40; j += 1) {
          const alike = likeness(old, added[j])
          if (alike > most) [best, most] = [j, alike]
        }
        if (best < 0) {
          result.push(markAll(old, 'delete'))
          continue
        }
        for (; from < best; from += 1) result.push(markAll(added[from], 'insert'))
        result.push(...compareNodes(old, added[best]))
        from = best + 1
      }
      for (; from < added.length; from += 1) result.push(markAll(added[from], 'insert'))
      gone = []
      added = []
    }
    for (const { a: old, b: next } of align(childrenOf(a), childrenOf(b), keyOf)) {
      if (old && next) {
        flush()
        result.push(old)
      } else if (old) gone.push(old)
      else if (next) added.push(next)
    }
    flush()
    return result
  }

  return before.copy(Fragment.fromArray(compareLists(before, after)))
}

const KINDS: Record<string, string> = {
  insertion: 'insert',
  deletion: 'delete',
  formatChange: 'format'
}

type Json = ReturnType<PMNode['toJSON']>

/** Gives each difference its own name: one that goes on over several paragraphs has one. */
export function nameChanges(json: Json, newId: () => string): Json {
  let run: Record<string, string | undefined> = {}
  const nameOf = (kind: string): string => (run[kind] ??= newId())
  const walk = (node: Json): void => {
    const change = node.attrs?.change
    const isNew = change?.id === ''
    const marks = (node.marks ?? []).filter((mark: Json) => mark.attrs?.id === '')
    if (isNew) change.id = nameOf(change.kind)
    // Something that did not change is between this and what comes next.
    else if (!marks.length && !node.content?.some((child: Json) => !child.marks)) run = {}
    for (const mark of marks) mark.attrs.id = nameOf(KINDS[mark.type])
    node.content?.forEach(walk)
  }
  walk(json)
  return json
}

/** Puts words with the same marks back together. */
function joined(pieces: PMNode[]): PMNode[] {
  return pieces.reduce<PMNode[]>((list, piece) => {
    const last = list[list.length - 1]
    if (last?.isText && piece.isText && last.sameMarkup(piece)) {
      list[list.length - 1] = piece.type.schema.text(`${last.text}${piece.text}`, last.marks)
    } else list.push(piece)
    return list
  }, [])
}
