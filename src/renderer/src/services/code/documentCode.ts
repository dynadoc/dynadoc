// The code of a document, kept in step with the document in both directions.
//
// The document is printed block by block and each piece of text remembers the
// blocks it stands for. A change on one side is carried over to that piece
// alone: typing in the code replaces a few letters of the document and not
// the document, so the cursor, the undo history, the comments and the people
// writing at the same time are left in peace, in a document of any length.
//
// No Svelte and no Monaco here: the smoke test runs this with a real editor.

import { DOMParser, DOMSerializer, Fragment, type Node, type Schema } from 'prosemirror-model'
import type { EditorState, Transaction } from 'prosemirror-state'
import {
  decodeCommentsInHtml,
  prepareHtmlForEditor
} from '../../extensions/tiptap/CustomHtmlCommentExtension/CustomHtmlCommentExtension'
import {
  decodeStyleBlocksInHtml,
  prepareStyleHtmlForEditor
} from '../../extensions/tiptap/CustomHtmlStyleExtension/CustomHtmlStyleExtension'
import { findHtmlProblem } from './htmlProblem'
import { CodeError, type CodeLanguage, type CodeProblem } from './languages/types'

/** A block and the line it starts on, both counted from the start of a piece. */
type Anchor = { pos: number; line: number }
type Printed = { text: string; lines: number; anchors: Anchor[] }
type Piece = Printed & { nodes: Node[] }

/** Lines `from` to `to` (the last one not included) become `text`. */
export type CodeEdit = { from: number; to: number; text: string }

export type ApplyResult =
  | { state: 'same' }
  | { state: 'problem'; problem: CodeProblem }
  | { state: 'changed'; transaction: Transaction }

const INDENT = '  '
const MARK = '\u0001'
const TOKEN = '~'
const IDS = /="([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|data:[^"]{120,})"/gi
/** Given by the editor to each block. They are kept when the code leaves them out. */
const KEPT = ['uuid', 'data-uuid', 'dataUuid', 'id', 'data-toc-id']
const SHORT_IDS = / (?:data-)?(?:uuid|id|toc-id)="~\d+"/g
/** What Markdown says of a block. Anything else it has is kept: it does not show there. */
const SAID: Record<string, string[]> = {
  heading: ['level'],
  orderedList: ['start'],
  taskItem: ['checked'],
  codeBlock: ['language'],
  monacoCodeBlock: ['language']
}

export const DOCUMENT_CODE_META = 'documentCode'

const countLines = (text: string): number => {
  let count = 1
  for (let at = text.indexOf('\n'); at >= 0; at = text.indexOf('\n', at + 1)) count++
  return count
}

const MARK_TAGS: [name: string, value: RegExp, tag: string][] = [
  ['font-weight', /^(bold|700)$/, 'strong'],
  ['font-style', /^italic$/, 'em'],
  ['text-decoration', /^line-through$/, 's'],
  ['text-decoration-line', /^line-through$/, 's']
]

/** A word that is only bold, slanted or struck gets the tag for it. */
function plainMarks(root: HTMLElement): void {
  for (const span of Array.from(root.querySelectorAll('span'))) {
    const style = (span.getAttribute('style') || '')
      .split(';')
      .map((part) => part.split(':').map((text) => text.trim()))
      .filter(([name]) => name)
    const tags = style.map(
      ([name, value]) => MARK_TAGS.find((mark) => mark[0] === name && mark[1].test(value))?.[2]
    )
    const others = span
      .getAttributeNames()
      .filter((name) => !/^(style|font-?\w+|text-?\w+)$/i.test(name))
    if (!tags.length || tags.includes(undefined) || others.length) continue
    let inner: ChildNode[] = Array.from(span.childNodes)
    for (const tag of new Set(tags.reverse())) {
      const mark = span.ownerDocument.createElement(tag!)
      mark.append(...inner)
      inner = [mark]
    }
    span.replaceWith(...inner)
  }
}

/** The box of a task is drawn by the editor: the item says if it is done. */
function plainTasks(root: HTMLElement): void {
  for (const item of Array.from(root.querySelectorAll('li[data-checked]'))) {
    const [label, content, ...more] = Array.from(item.children)
    if (label?.tagName !== 'LABEL' || content?.tagName !== 'DIV' || more.length) continue
    item.replaceChildren(...Array.from(content.childNodes))
  }
}

export class DocumentCode {
  private pieces: Piece[] = []
  /** What `apply` took from the code, until the document has it. */
  private typed: { piece: Piece; index: number; after: number } | null = null
  /** The blocks before the last change of `apply`. */
  private before: Piece[] = []
  private readonly printed = new WeakMap<Node, Printed>()
  private readonly serializer: DOMSerializer
  private readonly parser: DOMParser
  // Long values that say nothing to a reader are shown as ~1, ~2…
  private readonly tokens = new Map<string, string>()
  private readonly values = new Map<string, string>()
  private readonly told = new WeakMap<Node, Printed>()

  constructor(
    private readonly schema: Schema,
    private readonly language: CodeLanguage | null = null,
    private readonly document: Document = window.document
  ) {
    this.serializer = DOMSerializer.fromSchema(schema)
    this.parser = DOMParser.fromSchema(schema)
  }

  // ── Printing ──────────────────────────────────────────────────────────────

  private shorten(html: string): string {
    return html.replace(IDS, (_match, value: string) => {
      let token = this.tokens.get(value)
      if (!token) {
        token = TOKEN + (this.tokens.size + 1)
        this.tokens.set(value, token)
        this.values.set(token, value)
      }
      return `="${token}"`
    })
  }

  private expand(html: string): string {
    return html.replace(/=(["'])(~\d+)\1/g, (match, quote: string, token: string) => {
      const value = this.values.get(token)
      return value ? `=${quote}${value}${quote}` : match
    })
  }

  private readable(html: string): string {
    return this.shorten(decodeStyleBlocksInHtml(decodeCommentsInHtml(html)))
  }

  private print(node: Node): Printed {
    const known = this.printed.get(node)
    if (known) return known
    const printed = this.printNew(node)
    this.printed.set(node, printed)
    return printed
  }

  private printNew(node: Node): Printed {
    const whole = (): Printed => {
      const host = this.document.createElement('div')
      host.appendChild(this.serializer.serializeNode(node, { document: this.document }))
      const text = this.readable(host.innerHTML)
      return { text, lines: countLines(text), anchors: [{ pos: 0, line: 0 }] }
    }
    // Spaces count between the words of a paragraph, and inside a block that
    // reads its own content: both stay as they are.
    if (node.isLeaf || node.isAtom || node.isTextblock || !node.childCount || node.marks.length) {
      return whole()
    }
    const spec = this.serializer.nodes[node.type.name]?.(node)
    if (!spec) return whole()
    const { dom, contentDOM } = DOMSerializer.renderSpec(this.document, spec)
    if (!contentDOM) return whole()
    contentDOM.textContent = MARK
    const host = this.document.createElement('div')
    host.appendChild(dom)
    const [start, end, ...more] = this.readable(host.innerHTML).split(MARK)
    if (end === undefined || more.length) return whole()

    const lines = [start]
    const anchors: Anchor[] = [{ pos: 0, line: 0 }]
    let line = countLines(start)
    node.forEach((child, offset) => {
      const inner = this.print(child)
      for (const anchor of inner.anchors) {
        anchors.push({ pos: offset + 1 + anchor.pos, line: line + anchor.line })
      }
      lines.push(this.indent(inner.text))
      line += inner.lines
    })
    lines.push(end)
    const text = lines.join('\n')
    return { text, lines: line + countLines(end), anchors }
  }

  /** Code blocks and styles keep the lines they have. */
  private indent(text: string): string {
    if (!text.includes('\n')) return INDENT + text
    let verbatim = ''
    return text
      .split('\n')
      .map((line) => {
        const before = verbatim
        for (const [, close, tag] of line.matchAll(/<(\/?)(pre|textarea|style)\b/gi)) {
          if (close) verbatim = ''
          else if (!verbatim) verbatim = tag
        }
        return before ? line : INDENT + line
      })
      .join('\n')
  }

  private piece(node: Node): Piece {
    return { ...(this.language ? this.tell(node) : this.print(node)), nodes: [node] }
  }

  // ── Other languages ───────────────────────────────────────────────────────

  private tell(node: Node): Printed {
    const known = this.told.get(node)
    if (known) return known
    const text = this.say(node) + this.language!.after
    const printed = { text, lines: countLines(text), anchors: this.findAnchors(node, text) }
    this.told.set(node, printed)
    return printed
  }

  /** The easiest text to read that still gives the same block when it is read back. */
  private say(node: Node): string {
    const language = this.language!
    const html = this.htmlOf([node])
    // Two blocks are the same when a file would hold the same of them: the
    // editor also notes how a style was spelled, which is of no importance.
    let readAgain: string | null = null
    const isBlock = (got: Node[]): boolean => {
      if (got.length === 1 && got[0].eq(node)) return true
      const saved = this.htmlOf(got)
      if (saved === html) return true
      readAgain ??= this.htmlOf(this.withIds(html, [node]))
      return saved === readAgain
    }
    const isSame = (text: string): boolean => {
      try {
        return isBlock(this.parse(text, [node]))
      } catch (error) {
        if (error instanceof CodeError) return false
        throw error
      }
    }
    // Identifiers say nothing to a reader, and a block keeps its own.
    const short = html.replace(SHORT_IDS, '')
    const plain = this.simplify(short, (simpler) => isBlock(this.withIds(simpler, [node])))
    for (const source of new Set([plain, short, html])) {
      const { childNodes } = this.bodyOf(source)
      if (childNodes.length !== 1) break
      for (let way = 0; way < language.ways; way++) {
        const text = language.print(childNodes[0], way)
        if (text !== null && isSame(text)) return text
      }
    }
    const { text } = this.print(node)
    const bare = language.markup(text.replace(SHORT_IDS, ''))
    return isSame(bare) ? bare : language.markup(text)
  }

  private htmlOf(nodes: Node[]): string {
    const host = this.document.createElement('div')
    for (const node of nodes) {
      host.appendChild(this.serializer.serializeNode(node, { document: this.document }))
    }
    return this.readable(host.innerHTML)
  }

  /** What was found to change nothing when it is left out. */
  private readonly useless = new Map<string, boolean>()

  /**
   * The editor writes all it knows: its defaults, its own classes, a bold word
   * as a style. What can be left out, or said with a plain tag, is.
   */
  private simplify(html: string, isSame: (html: string) => boolean): string {
    const body = this.bodyOf(html)
    const elements = Array.from(body.querySelectorAll('*'))
    let tries = 40
    /** Tries once for each kind of thing, and remembers. */
    const leaveOut = (kind: string, change: (root: HTMLElement) => void): void => {
      let isUseless = this.useless.get(kind)
      if (isUseless === undefined) {
        if (tries-- <= 0) return
        const copy = this.bodyOf(body.innerHTML)
        change(copy)
        isUseless = isSame(copy.innerHTML)
        this.useless.set(kind, isUseless)
      }
      if (isUseless) change(body)
    }

    if (elements.some((element) => element.tagName === 'SPAN')) leaveOut('span', plainMarks)
    if (elements.some((element) => element.tagName === 'LABEL')) leaveOut('label', plainTasks)
    for (const group of new Set(
      elements.filter((each) => each.tagName === 'COLGROUP').map((each) => each.outerHTML)
    )) {
      leaveOut(group, (root) => {
        for (const each of Array.from(root.querySelectorAll('colgroup'))) {
          if (each.outerHTML === group) each.remove()
        }
      })
    }
    const seen = new Set<string>()
    for (const element of Array.from(body.querySelectorAll('*'))) {
      for (const { name, value } of Array.from(element.attributes)) {
        const tag = element.tagName
        const kind = `${tag} ${name}=${value}`
        if (seen.has(kind)) continue
        seen.add(kind)
        leaveOut(kind, (root) => {
          for (const each of Array.from(root.getElementsByTagName(tag))) {
            if (each.getAttribute(name) === value) each.removeAttribute(name)
          }
        })
      }
    }
    // What was true of another block may not be of this one: `say` looks again.
    return body.innerHTML
  }

  /** Each text of the block is looked for on the lines, from the top to the bottom. */
  private findAnchors(node: Node, text: string): Anchor[] {
    const anchors: Anchor[] = [{ pos: 0, line: 0 }]
    if (node.isTextblock || node.isAtom) return anchors
    const lines = text.split('\n')
    let line = 0
    node.descendants((child, pos) => {
      if (!child.isTextblock) return !child.isAtom
      const word = /[\p{L}\p{N}]+/u.exec(child.textContent)?.[0]
      const found = word ? lines.findIndex((each, at) => at >= line && each.includes(word)) : -1
      if (found >= 0) {
        line = found
        anchors.push({ pos: pos + 1, line })
      }
      return false
    })
    return anchors
  }

  private readonly reader = {
    fence: (language: string, text: string): string => {
      const type = this.schema.nodes.monacoCodeBlock || this.schema.nodes.codeBlock
      const host = this.document.createElement('div')
      const node = type.create(
        language
          ? { language }
          : type.name === 'monacoCodeBlock'
            ? { language: 'plaintext' }
            : null,
        text ? this.schema.text(text) : null
      )
      host.appendChild(this.serializer.serializeNode(node, { document: this.document }))
      return host.innerHTML
    }
  }

  /** Starts again from the document and gives its code. */
  read(doc: Node): string {
    this.pieces = []
    doc.forEach((node) => this.pieces.push(this.piece(node)))
    return this.text
  }

  get text(): string {
    return this.pieces.map((piece) => piece.text).join('\n')
  }

  // ── From the document to the code ─────────────────────────────────────────

  /**
   * The lines to change after the document changed. `code` is the text now
   * shown: where it was edited and not used yet, it is left as it is.
   */
  follow(doc: Node, code: string = this.text): CodeEdit | null {
    const before = this.pieces.flatMap((piece) => piece.nodes)
    const after: Node[] = []
    doc.forEach((node) => after.push(node))
    const same = (a: Node, b: Node): boolean => a === b || a.eq(b)

    let start = 0
    const shortest = Math.min(before.length, after.length)
    while (start < shortest && same(before[start], after[start])) start++
    let tail = 0
    while (
      tail < shortest - start &&
      same(before[before.length - 1 - tail], after[after.length - 1 - tail])
    ) {
      tail++
    }
    if (start === before.length && start === after.length) return null

    // From blocks to the pieces that hold them.
    let first = 0
    let firstNode = 0
    while (
      first < this.pieces.length &&
      firstNode + this.pieces[first].nodes.length <= start &&
      (firstNode + this.pieces[first].nodes.length < before.length || start === before.length)
    ) {
      firstNode += this.pieces[first].nodes.length
      first++
    }
    let last = first
    let lastNode = firstNode
    while (last < this.pieces.length && lastNode < before.length - tail) {
      lastNode += this.pieces[last].nodes.length
      last++
    }
    const fresh = after.slice(firstNode, after.length - (before.length - lastNode))

    const edited = this.compare(code)
    if (edited && edited.first < last && edited.last > first) {
      // The user is writing in these very lines: theirs are kept, and will be
      // used when they are complete.
      const from = Math.min(first, edited.first)
      const to = Math.max(last, edited.last)
      const nodesBefore = this.pieces.slice(from, first).flatMap((piece) => piece.nodes)
      const nodesAfter = this.pieces.slice(last, to).flatMap((piece) => piece.nodes)
      const text = this.pieces
        .slice(from, to)
        .map((piece) => piece.text)
        .join('\n')
      this.pieces.splice(from, to - from, {
        text,
        lines: countLines(text),
        anchors: [{ pos: 0, line: 0 }],
        nodes: [...nodesBefore, ...fresh, ...nodesAfter]
      })
      return null
    }

    const printed = fresh.map((node) => this.piece(node))
    const shift = edited && edited.last <= first ? edited.shift : 0
    const line = this.lineOf(first) + shift
    const removed = this.pieces.slice(first, last)
    const removedLines = removed.reduce((sum, piece) => sum + piece.lines, 0)
    this.pieces.splice(first, last - first, ...printed)
    const text = printed.map((piece) => piece.text).join('\n')
    if (removed.length && printed.length) {
      if (text === removed.map((piece) => piece.text).join('\n')) return null
    }
    return {
      from: line,
      to: line + removedLines,
      text: printed.length ? text + '\n' : ''
    }
  }

  private lineOf(piece: number): number {
    let line = 0
    for (let index = 0; index < piece; index++) line += this.pieces[index].lines
    return line
  }

  // ── From the code to the document ─────────────────────────────────────────

  /** Which pieces differ from `code`, and the text that is there instead. */
  private compare(
    code: string
  ): { first: number; last: number; text: string; lines: number; shift: number } | null {
    let start = 0
    let first = 0
    for (; first < this.pieces.length; first++) {
      const { text } = this.pieces[first]
      const end = start + text.length
      if (!code.startsWith(text, start)) break
      if (end !== code.length && code[end] !== '\n') break
      start = end + 1
      if (start > code.length) {
        first++
        break
      }
    }
    if (first === this.pieces.length && start > code.length) return null
    let end = code.length
    let last = this.pieces.length
    for (; last > first; last--) {
      const { text } = this.pieces[last - 1]
      const from = end - text.length
      if (from < start || !code.startsWith(text, from)) break
      if (from > 0 && code[from - 1] !== '\n') break
      end = from - 1
    }
    const text = end < start ? '' : code.slice(start, end)
    const lines = end < start ? 0 : countLines(text)
    const known = this.pieces.slice(first, last).reduce((sum, piece) => sum + piece.lines, 0)
    return { first, last, text, lines, shift: lines - known }
  }

  /**
   * In Markdown and Pug a line can belong to the one above: the text of a
   * change then takes in its neighbours.
   */
  private widen(edited: ReturnType<DocumentCode['compare']>): typeof edited {
    if (!this.language || !edited?.lines) return edited
    let { first, last, text } = edited
    const lines = text.split('\n')
    if (first && /^[ \t]+\S/.test(lines.find((line) => line.trim()) || '')) {
      text = `${this.pieces[--first].text}\n${text}`
    }
    if (this.language.after && last < this.pieces.length && lines[lines.length - 1].trim()) {
      text += `\n${this.pieces[last++].text}`
    }
    return { ...edited, first, last, text, lines: countLines(text) }
  }

  private bodyOf(html: string): HTMLElement {
    // A document of its own: nothing in it runs or is fetched.
    return new (this.document.defaultView || window).DOMParser().parseFromString(
      `<body>${html}</body>`,
      'text/html'
    ).body
  }

  private parseHtml(html: string): Node[] {
    if (!html.trim()) return []
    const body = this.bodyOf(prepareStyleHtmlForEditor(prepareHtmlForEditor(this.expand(html))))
    const nodes: Node[] = []
    this.parser.parse(body as any).forEach((node) => nodes.push(node))
    return nodes
  }

  /** The blocks that `text` stands for, in the place of `old`. Throws where it is not finished. */
  private parse(text: string, old: Node[]): Node[] {
    const segments = this.language
      ? this.language.read(text, this.reader)
      : [{ html: text, isMarkup: true }]
    const nodes: Node[] = []
    const markup = new Map<Node, string>()
    for (const { html, isMarkup } of segments) {
      const problem = findHtmlProblem(html)
      if (problem) {
        if (!this.language) throw new CodeError(problem)
        // The place in the HTML is not the one in the text.
        const at = text.lastIndexOf(
          problem.kind === 'unopened' ? `</${problem.tag}` : `<${problem.tag}`
        )
        throw new CodeError({ ...problem, offset: Math.max(0, at), length: problem.tag.length + 1 })
      }
      const source = this.expand(html)
      for (const node of this.parseHtml(html)) {
        nodes.push(node)
        if (isMarkup) markup.set(node, source)
      }
    }
    const pairs = this.pair(nodes, old)
    return nodes.map((node, at) => {
      const source = markup.get(node)
      return source === undefined
        ? this.keepAll(node, pairs[at])
        : this.keepIds(node, pairs[at], source)
    })
  }

  private withIds(html: string, old: Node[]): Node[] {
    const nodes = this.parseHtml(html)
    const pairs = this.pair(nodes, old)
    return nodes.map((node, at) => this.keepIds(node, pairs[at], this.expand(html)))
  }

  /** For each block, the one it was: the same words first, then the same place. */
  private pair(nodes: readonly Node[], old: readonly Node[]): (Node | undefined)[] {
    if (nodes.length === 1 && old.length === 1) return [old[0]]
    const alike = (a: Node, b: Node): boolean =>
      a.type === b.type && a.textContent === b.textContent
    const pairs: (Node | undefined)[] = new Array(nodes.length)
    let start = 0
    while (start < nodes.length && start < old.length && alike(nodes[start], old[start])) {
      pairs[start] = old[start]
      start++
    }
    let end = 0
    while (
      end < nodes.length - start &&
      end < old.length - start &&
      alike(nodes[nodes.length - 1 - end], old[old.length - 1 - end])
    ) {
      pairs[nodes.length - 1 - end] = old[old.length - 1 - end]
      end++
    }
    const left = new Set(old.slice(start, old.length - end))
    for (let at = start; at < nodes.length - end; at++) {
      for (const one of left) {
        if (!nodes[at].textContent || !alike(nodes[at], one)) continue
        pairs[at] = one
        left.delete(one)
        break
      }
    }
    for (let at = start; at < nodes.length - end; at++) {
      if (!pairs[at] && left.has(old[at])) {
        pairs[at] = old[at]
        left.delete(old[at])
      }
    }
    return pairs
  }

  /** A block written in Markdown keeps all that Markdown does not show. */
  private keepAll(node: Node, old: Node | undefined): Node {
    if (node.isInline || !old) return old ? this.keepIds(node, old, '') : node
    const isCell =
      /^table(Cell|Header)$/.test(node.type.name) && /^table(Cell|Header)$/.test(old.type.name)
    if (old.type !== node.type && !isCell) return node
    const attrs = { ...old.attrs }
    for (const name of SAID[node.type.name] || []) attrs[name] = node.attrs[name]
    const children: Node[] = []
    node.forEach((child) => children.push(child))
    const before: Node[] = []
    old.forEach((child) => before.push(child))
    const pairs = this.pair(children, before)
    const kept = children.map((child, at) =>
      child.isText ? child : this.keepAll(child, pairs[at])
    )
    return old.type.create(attrs, Fragment.from(kept), node.marks)
  }

  /**
   * Blocks whose identifier the code leaves out keep the one they had. A new
   * one may have been made for them: it is not in `source`, the code.
   */
  private keepIds(node: Node, old: Node | undefined, source: string): Node {
    if (!old || old.type !== node.type) return node
    let attrs: Record<string, any> | null = null
    for (const name of KEPT) {
      const now = node.attrs[name]
      const before = old.attrs[name]
      if (before == null || now === before) continue
      if (now == null || !source.includes(String(now))) {
        attrs = { ...(attrs || node.attrs), [name]: before }
      }
    }
    const children: Node[] = []
    let changed = false
    node.forEach((child, _offset, index) => {
      const kept = child.isText
        ? child
        : this.keepIds(child, old.maybeChild(index) || undefined, source)
      if (kept !== child) changed = true
      children.push(kept)
    })
    if (!attrs && !changed) return node
    const { type, marks } = node
    return type.create(attrs || node.attrs, changed ? Fragment.from(children) : node.content, marks)
  }

  /** What the document has to change to be what `code` says. */
  apply(code: string, state: EditorState): ApplyResult {
    const edited = this.widen(this.compare(code))
    if (!edited) return { state: 'same' }
    const { first, last, text } = edited
    const old = this.pieces.slice(first, last).flatMap((piece) => piece.nodes)
    const index = this.pieces.slice(0, first).reduce((sum, piece) => sum + piece.nodes.length, 0)
    let nodes: Node[]
    try {
      nodes = this.parse(text, old)
    } catch (error) {
      if (!(error instanceof CodeError)) throw error
      const { problem } = error
      const before = this.pieces
        .slice(0, first)
        .reduce((sum, piece) => sum + piece.text.length + 1, 0)
      return { state: 'problem', problem: { ...problem, offset: problem.offset + before } }
    }
    const { doc } = state
    const children: Node[] = []
    doc.forEach((node) => children.push(node))
    children.splice(index, old.length, ...nodes)
    const target = children.length
      ? doc.type.create(doc.attrs, children)
      : (doc.type.createAndFill(doc.attrs) as Node)

    const typed: Piece = {
      text,
      lines: countLines(text),
      anchors: [{ pos: 0, line: 0 }],
      nodes: old
    }
    this.before = [...this.pieces]
    this.pieces.splice(first, last - first, ...(edited.lines ? [typed] : []))
    this.typed = { piece: typed, index, after: children.length - index - nodes.length }
    const from = doc.content.findDiffStart(target.content)
    if (from === null) return { state: 'same' }
    const ends = doc.content.findDiffEnd(target.content as any) as { a: number; b: number }
    let { a, b } = ends
    const overlap = from - Math.min(a, b)
    if (overlap > 0) {
      a += overlap
      b += overlap
    }
    let transaction = state.tr
    try {
      transaction.replace(from, a, target.slice(from, b))
      if (!transaction.doc.content.eq(target.content)) throw new Error('not the same')
    } catch {
      // A change across blocks of different kinds: the blocks are replaced.
      const { start, end } = this.range(doc, index, index + old.length)
      transaction = state.tr.replaceWith(
        start,
        end,
        target.children.slice(index, index + nodes.length)
      )
    }
    return { state: 'changed', transaction: transaction.setMeta(DOCUMENT_CODE_META, true) }
  }

  private range(doc: Node, from: number, to: number): { start: number; end: number } {
    let start = 0
    let end = 0
    for (let index = 0; index < to; index++) {
      const { nodeSize } = doc.child(index)
      if (index < from) start += nodeSize
      end += nodeSize
    }
    return { start, end }
  }

  /** The document did not take the change of `apply`: it is asked again with the next one. */
  refused(): void {
    this.pieces = this.before
    this.typed = null
  }

  /**
   * After a change made by `apply`: the text stays as the user typed it, and
   * stands for the blocks the document has there now. Gives the lines to
   * change when the editor changed other blocks as well.
   */
  settle(doc: Node, code: string): CodeEdit | null {
    if (this.typed) {
      const { piece, index, after } = this.typed
      piece.nodes = doc.children.slice(index, Math.max(index, doc.childCount - after))
      this.typed = null
    }
    return this.follow(doc, code)
  }

  // ── Places ────────────────────────────────────────────────────────────────

  /** The line (from 0) of a position of the document. */
  lineAt(pos: number): number {
    let start = 0
    let line = 0
    for (const piece of this.pieces) {
      const size = piece.nodes.reduce((sum, node) => sum + node.nodeSize, 0)
      if (size && pos < start + size) {
        let found = 0
        for (const anchor of piece.anchors) if (start + anchor.pos <= pos) found = anchor.line
        return line + found
      }
      start += size
      line += piece.lines
    }
    return Math.max(0, line - 1)
  }

  /** The position of the block a line (from 0) belongs to. */
  blockAt(line: number): number | null {
    let start = 0
    let top = 0
    for (const piece of this.pieces) {
      const size = piece.nodes.reduce((sum, node) => sum + node.nodeSize, 0)
      if (line < top + piece.lines) {
        if (!size) return null
        let found = 0
        for (const anchor of piece.anchors) if (top + anchor.line <= line) found = anchor.pos
        return start + found
      }
      start += size
      top += piece.lines
    }
    return null
  }

  /** The code of a block, for a snippet. */
  codeOf(node: Node): string {
    return this.language ? this.say(node) : this.printNew(node).text
  }

  /** A piece of HTML to put between words. */
  inline(element: Element): string {
    return this.language ? this.language.inline(element) : element.outerHTML
  }
}
