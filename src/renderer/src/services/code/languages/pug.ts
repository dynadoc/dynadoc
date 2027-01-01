// A document as Pug.
//
// Only what Pug has to write a page: tags, attributes, texts, comments. What
// it has to run a program ("each", "if", "=", "#{…}") is refused: a document
// is not a program, and a text that was pasted must never run.

import {
  CodeError,
  type CodeLanguage,
  type CodeProblem,
  VOID_TAGS,
  escapeText,
  escapeValue
} from './types'

const INDENT = '  '
/** Blocks whose content is words: it stays on their line. */
const WORDS =
  /^(P|H[1-6]|A|ABBR|B|CITE|CODE|DEL|EM|FONT|I|INS|KBD|LABEL|MARK|Q|S|SMALL|SPAN|STRONG|SUB|SUP|TIME|U|VAR)$/

// ── Printing ────────────────────────────────────────────────────────────────

const isTag = (node: ChildNode): node is HTMLElement => node.nodeType === 1
const isSimple = (name: string): boolean => /^[a-zA-Z_][\w-]*$/.test(name)

const quote = (value: string): string => {
  const text = value
    .replace(/\\/g, '\\\\')
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '\\r')
    .replace(/\t/g, '\\t')
  return text.includes('"') && !text.includes("'") ? `'${text}'` : `"${text.replace(/"/g, '\\"')}"`
}

const escapeMarks = (html: string): string => html.replace(/[#!](?=[[{])/g, '\\$&')

function head(element: Element): string {
  const tag = element.tagName.toLowerCase()
  let marks = ''
  const attributes: string[] = []
  for (const { name, value } of Array.from(element.attributes)) {
    const classes = value.split(' ')
    if (name === 'id' && isSimple(value)) marks = `#${value}${marks}`
    else if (name === 'class' && classes.every(isSimple)) marks += `.${classes.join('.')}`
    else attributes.push(`${name}=${quote(value)}`)
  }
  const name = tag === 'div' && marks ? '' : tag
  return name + marks + (attributes.length ? `(${attributes.join(' ')})` : '')
}

function words(parent: Element, isInside: boolean): string {
  let result = ''
  for (const node of Array.from(parent.childNodes)) {
    if (isTag(node)) {
      const inner = words(node, true)
      result += `#[${head(node)}${inner && ` ${inner}`}]`
    } else if (node.nodeType === 3) {
      let text = escapeMarks(escapeText(node.nodeValue || '')).replace(/\n/g, '&#10;')
      if (isInside) text = text.replace(/\]/g, '&#93;')
      result += text
    }
  }
  return result
}

function linesOf(node: ChildNode): string[] {
  if (!isTag(node))
    return [`| ${escapeMarks(escapeText(node.nodeValue || '')).replace(/\n/g, '&#10;')}`]
  const start = head(node)
  const children = Array.from(node.childNodes)
  if (!children.length) return [start]
  const text = node.textContent || ''
  if (text.includes('\n') && children.every((child) => child.nodeType === 3)) {
    // The first line gives the indent of the others, and the last has no line end.
    const kept = escapeMarks(escapeText(text))
      .replace(/^[ \n]/, (char) => (char === ' ' ? '&#32;' : '&#10;'))
      .replace(/\n$/, '&#10;')
    return [`${start}.`, ...kept.split('\n').map((line) => (line ? INDENT + line : ''))]
  }
  if (WORDS.test(node.tagName) || children.some((child) => child.nodeType === 3)) {
    return [`${start} ${words(node, false)}`]
  }
  return [start, ...children.flatMap(linesOf).map((line) => (line ? INDENT + line : ''))]
}

// ── Reading ─────────────────────────────────────────────────────────────────

const RUNS =
  /^(?:(?:each|for|while|if|else|unless|case|when|default|mixin|include|extends|block|append|prepend|yield)\b(?![-=(.#:])|[-=+:]|!=|&attributes)/

class PugReader {
  private at = 0

  constructor(private readonly text: string) {}

  private fail(kind: CodeProblem['kind'], offset = this.at, length = 1, tag = ''): never {
    throw new CodeError({ kind, offset, length: Math.max(1, length), tag } as CodeProblem)
  }

  private get lineEnd(): number {
    const end = this.text.indexOf('\n', this.at)
    return end < 0 ? this.text.length : end
  }

  /** Goes to the next line with something on it and gives its indent, or -1. */
  private nextLine(): number {
    for (;;) {
      if (this.at >= this.text.length) return -1
      const end = this.lineEnd
      const line = this.text.slice(this.at, end)
      if (line.trim()) return /^[ \t]*/.exec(line)![0].length
      this.at = end + 1
    }
  }

  read(): string {
    return this.children(-1)
  }

  /** The lines that are deeper than `parent`. */
  private children(parent: number): string {
    let html = ''
    let level = -1
    let wasText = false
    for (let indent = this.nextLine(); indent > parent; indent = this.nextLine()) {
      if (level < 0) level = indent
      if (indent !== level) this.fail('indent', this.at, indent)
      this.at += indent
      const isText = this.text[this.at] === '|' || this.text[this.at] === '<'
      if (isText && wasText) html += '\n'
      html += this.statement(indent)
      wasText = isText
      if (this.at < this.text.length) this.at = this.lineEnd + 1
    }
    return html
  }

  /** Lines below that are text, whatever is in them. The end of the last one is where it stops. */
  private textBelow(indent: number, each: (line: string, offset: number) => string): string {
    const lines: string[] = []
    let filled = 0
    let strip = -1
    let stop = this.lineEnd
    let at = stop + 1
    while (at <= this.text.length) {
      const next = this.text.indexOf('\n', at)
      const end = next < 0 ? this.text.length : next
      const line = this.text.slice(at, end)
      if (line.trim()) {
        const depth = /^[ \t]*/.exec(line)![0].length
        if (depth <= indent) break
        if (strip < 0) strip = depth
        const cut = Math.min(strip, depth)
        lines.push(each(line.slice(cut), at + cut))
        filled = lines.length
        stop = end
      } else lines.push('')
      at = end + 1
    }
    this.at = stop
    return lines.slice(0, filled).join('\n')
  }

  /** From here to the end of the line, and what belongs to it below. */
  private statement(indent: number): string {
    const { text, at } = this
    const rest = text.slice(at, this.lineEnd)
    if (rest.startsWith('//')) {
      const isShown = rest[2] !== '-'
      const first = rest.slice(isShown ? 2 : 3)
      const below = this.textBelow(indent, (line) => line)
      return isShown ? `<!--${first}${below && `\n${below}`}-->` : ''
    }
    if (rest[0] === '|') {
      this.at += rest[1] === ' ' ? 2 : 1
      return this.words(this.lineEnd)
    }
    if (rest[0] === '<') {
      const html = this.words(this.lineEnd)
      this.at = this.lineEnd + 1
      const below = this.children(indent)
      this.at = Math.max(0, this.at - 1)
      return below ? `${html}\n${below}` : html
    }
    if (/^doctype\b/.test(rest)) {
      this.at = this.lineEnd
      return ''
    }
    return this.element(indent, false)
  }

  private element(indent: number, isInside: boolean): string {
    const { text } = this
    const start = this.at
    const line = text.slice(start, this.lineEnd)
    if (RUNS.test(line)) this.fail('script', start, /^\S*/.exec(line)![0].length)
    let tag = /^\w(?:[-:\w]*\w)?/.exec(line)?.[0] || ''
    this.at += tag.length
    const classes: string[] = []
    const attributes = new Map<string, string>()
    for (;;) {
      const mark = /^([#.])(-?[_a-zA-Z][\w-]*)/.exec(text.slice(this.at, this.at + 200))
      if (mark) {
        if (mark[1] === '#') attributes.set('id', escapeValue(mark[2]))
        else classes.push(mark[2])
        this.at += mark[0].length
      } else if (text[this.at] === '(') this.attributes(attributes, classes)
      else break
      tag ||= 'div'
    }
    if (!tag) this.fail(/^[#!]\{/.test(line) ? 'script' : 'line', start, line.length)
    if (classes.length) attributes.set('class', escapeValue(classes.join(' ')))
    let open = `<${tag}`
    for (const [name, value] of attributes) open += ` ${name}="${value}"`
    open += '>'

    const char = text[this.at]
    let inner = ''
    if (text.startsWith('&attributes', this.at)) this.fail('script', this.at, 11)
    if (char === '=' || text.startsWith('!=', this.at)) this.fail('script', this.at, 1)
    if (char === '/') this.at++
    else if (char === ':') {
      const gap = /^:[ \t]+(?=\S)/.exec(text.slice(this.at, this.lineEnd))
      if (!gap) this.fail('line', start, this.lineEnd - start)
      this.at += gap[0].length
      inner = isInside ? this.element(indent, true) : this.statement(indent)
      if (VOID_TAGS.has(tag)) return open
      return `${open}${inner}</${tag}>`
    } else if (!isInside && char === '.' && !text.slice(this.at + 1, this.lineEnd).trim()) {
      inner = this.textBelow(indent, (line, offset) => {
        const here = new PugReader(text)
        here.at = offset
        return here.words(offset + line.length)
      })
      return `${open}${inner}</${tag}>`
    } else if (char === ' ' || char === '\t') {
      this.at++
      inner = this.words(this.lineEnd, isInside)
    } else if (char !== undefined && char !== '\n' && !(isInside && char === ']')) {
      this.fail('line', start, this.lineEnd - start)
    }
    if (!isInside) {
      if (text.slice(this.at, this.lineEnd).trim()) this.fail('line', start, this.lineEnd - start)
      const line = this.lineEnd
      this.at = line + 1
      inner += this.children(indent)
      this.at = Math.max(line, this.at - 1)
    }
    return VOID_TAGS.has(tag) ? open : `${open}${inner}</${tag}>`
  }

  /** Text with "#[tag …]" in it. Inside such a tag it goes to its "]". */
  private words(end: number, isInside = false): string {
    const { text } = this
    let html = ''
    while (this.at < end) {
      const two = text.slice(this.at, this.at + 2)
      if (isInside && two[0] === ']') return html
      if (two[0] === '\\' && /^[#!][[{]/.test(text.slice(this.at + 1, this.at + 3))) {
        html += text.slice(this.at + 1, this.at + 3)
        this.at += 3
      } else if (two === '#{' || two === '!{') this.fail('script', this.at, 2)
      else if (two === '#[') {
        const start = this.at
        this.at += 2
        html += this.element(0, true)
        if (text[this.at] !== ']') this.fail('unfinished', start, 2)
        this.at++
      } else {
        html += two[0]
        this.at++
      }
    }
    return html
  }

  private attributes(result: Map<string, string>, classes: string[]): void {
    const { text } = this
    const start = this.at++
    const skip = (pattern: RegExp): void => {
      while (this.at < text.length && pattern.test(text[this.at])) this.at++
    }
    for (;;) {
      skip(/[\s,]/)
      if (this.at >= text.length) this.fail('unfinished', start, 1)
      if (text[this.at] === ')') {
        this.at++
        return
      }
      const from = this.at
      const named = /^(?:"([^"\n]*)"|'([^'\n]*)'|([^\s=,()!"'`+*/%&|?<>;]+))/.exec(
        text.slice(this.at)
      )
      if (!named) {
        const isProgram = /[(+*/%&|?<>;]/.test(text[this.at])
        this.fail(isProgram ? 'script' : 'unfinished', isProgram ? this.at : start)
      }
      const name = named[1] ?? named[2] ?? named[3]
      this.at += named[0].length
      const before = this.at
      skip(/\s/)
      const isRaw = text.startsWith('!=', this.at)
      if (!isRaw && text[this.at] !== '=') {
        this.at = before
        result.set(name, '')
        continue
      }
      this.at += isRaw ? 2 : 1
      skip(/\s/)
      const value = this.value(start)
      if (!/[\s,)]/.test(text[this.at] ?? ' ')) this.fail('script', from, this.at - from + 1)
      if (value === false) continue
      if (name === 'class')
        classes.push(...(value === true ? [] : value.split(/\s+/).filter(Boolean)))
      else result.set(name, value === true ? '' : isRaw ? value : escapeValue(value))
    }
  }

  /** A text, a number, or yes and no. Anything else is a program. */
  private value(start: number): string | boolean {
    const { text, at } = this
    const mark = text[at]
    if (mark === '"' || mark === "'" || mark === '`') {
      let value = ''
      for (this.at++; text[this.at] !== mark; this.at++) {
        const char = text[this.at]
        if (char === undefined || (char === '\n' && mark !== '`')) this.fail('unfinished', start, 1)
        if (mark === '`' && text.startsWith('${', this.at)) this.fail('script', this.at, 2)
        if (char !== '\\') {
          value += char
          continue
        }
        const next = text[++this.at]
        const code = /^(?:x([\da-f]{2})|u([\da-f]{4}))/i.exec(text.slice(this.at, this.at + 5))
        if (code) {
          value += String.fromCharCode(parseInt(code[1] || code[2], 16))
          this.at += code[0].length - 1
        } else
          value +=
            ({ n: '\n', r: '\r', t: '\t', '\n': '' } as Record<string, string>)[next] ?? next ?? ''
      }
      this.at++
      return value
    }
    const word = /^(?:true|false|null|undefined|-?\d+(?:\.\d+)?)(?![\w.])/.exec(
      text.slice(at, at + 40)
    )?.[0]
    if (!word) {
      if (at >= text.length || /[\s,)]/.test(mark)) this.fail('unfinished', start, 1)
      this.fail('script', at, /^[^\s,)]*/.exec(text.slice(at))![0].length)
    }
    this.at += word.length
    return word === 'true' ? true : /^[fnu]/.test(word) ? false : word
  }
}

export const pugToHtml = (text: string): string => new PugReader(text).read()

export const pug: CodeLanguage = {
  id: 'pug',
  after: '',
  ways: 1,
  print(root) {
    if (root.nodeType === 8) {
      const text = root.nodeValue || ''
      return text.includes('\n') ? null : `//${text}`
    }
    return isTag(root) ? linesOf(root).join('\n') : null
  },
  markup: (html) => escapeMarks(html).replace(/^/gm, '| '),
  inline(element) {
    const inner = words(element, true)
    return `#[${head(element)}${inner && ` ${inner}`}]`
  },
  read: (text) => {
    const html = pugToHtml(text)
    return html.trim() ? [{ html, isMarkup: true }] : []
  }
}
