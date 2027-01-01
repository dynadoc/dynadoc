// A document as Markdown.
//
// Markdown says little: no color, no width, no merged cell. Such words keep
// their tag in the text, and such blocks are shown as HTML, which Markdown
// allows. Nothing of the document is left out.

import MarkdownIt from 'markdown-it'
import {
  type CodeLanguage,
  type CodeReader,
  type CodeSegment,
  VOID_TAGS,
  escapeValue
} from './types'

const INLINE_TAGS = new Set(
  (
    'a abbr b bdi bdo br cite code data del dfn em font i img ins kbd label mark q s samp small ' +
    'span strong sub sup time u var wbr'
  ).split(' ')
)
const MARKS: Record<string, string> = { STRONG: '**', B: '**', EM: '*', I: '*', S: '~~', DEL: '~~' }

// ── Printing ────────────────────────────────────────────────────────────────

type Place = 'text' | 'line'

function escapeWords(text: string): string {
  return text
    .replace(/[\\`*[\]]/g, '\\$&')
    .replace(/~~/g, '\\~~')
    .replace(/(?<![\p{L}\p{N}])_|_(?![\p{L}\p{N}])/gu, '\\_')
    .replace(/<(?=[a-zA-Z/!?])/g, '\\<')
    .replace(/&(?=#?\w+;)/g, '\\&')
    .replace(/\u00a0/g, '&nbsp;')
}

/** The first letters of a paragraph must not make a title or a list of it. */
const escapeStart = (text: string): string =>
  text.replace(/^(\s*)([#+>=|-]|~~~)/, '$1\\$2').replace(/^(\s*\d{1,9})([.)])(?=\s|$)/, '$1\\$2')

const openTag = (element: Element): string => {
  const attributes = Array.from(
    element.attributes,
    ({ name, value }) => ` ${name}="${escapeValue(value).replace(/\n/g, '&#10;')}"`
  )
  return `<${element.tagName.toLowerCase()}${attributes.join('')}>`
}

const isTag = (node: ChildNode): node is HTMLElement => node.nodeType === 1

function withTag(element: Element, place: Place, way: number): string {
  const tag = element.tagName.toLowerCase()
  const open = openTag(element)
  return VOID_TAGS.has(tag) ? open : `${open}${inlineOf(element, place, way)}</${tag}>`
}

const address = (url: string): string =>
  /[\s()<>\\]/.test(url) ? `<${url.replace(/[\\<>]/g, '\\$&')}>` : url
const caption = (title: string | null): string =>
  title ? ` "${title.replace(/[\\"]/g, '\\$&')}"` : ''

function inlineOf(parent: Element, place: Place, way: number): string {
  let result = ''
  for (const node of Array.from(parent.childNodes)) {
    if (node.nodeType === 3) {
      result += escapeWords(node.nodeValue || '').replace(/\n/g, ' ')
      continue
    }
    if (!isTag(node)) continue
    const more = (known: string[]): boolean =>
      way > 0 && Array.from(node.attributes).some(({ name }) => !known.includes(name))
    const mark = MARKS[node.tagName]
    if (mark && way < 2 && !more([])) {
      const inner = inlineOf(node, place, way)
      // A mark has to touch the words.
      result += inner && inner === inner.trim() ? mark + inner + mark : withTag(node, place, way)
    } else if (node.tagName === 'BR' && !node.attributes.length) {
      result += place === 'text' ? '\\\n' : '<br>'
    } else if (node.tagName === 'CODE' && !node.children.length && !more([])) {
      const text = node.textContent || ''
      const ticks = '`'.repeat(Math.max(0, ...(text.match(/`+/g) || []).map((t) => t.length)) + 1)
      const space = /^`|`$/.test(text) ? ' ' : ''
      result += text.trim() ? ticks + space + text + space + ticks : withTag(node, place, way)
    } else if (node.tagName === 'A' && node.getAttribute('href') && !more(['href', 'title'])) {
      const href = address(node.getAttribute('href')!)
      result += `[${inlineOf(node, place, way)}](${href}${caption(node.getAttribute('title'))})`
    } else if (
      node.tagName === 'IMG' &&
      node.getAttribute('src') &&
      !more(['src', 'alt', 'title'])
    ) {
      const alt = escapeWords(node.getAttribute('alt') || '')
      const src = address(node.getAttribute('src')!)
      result += `![${alt}](${src}${caption(node.getAttribute('title'))})`
    } else result += withTag(node, place, way)
  }
  return result
}

function fenced(text: string, language: string): string {
  const longest = Math.max(2, ...(text.match(/^\s*`{3,}/gm) || []).map((t) => t.trim().length))
  const fence = '`'.repeat(longest + 1)
  return `${fence}${language}\n${text}${text ? '\n' : ''}${fence}`
}

const indentWith = (text: string, indent: string): string =>
  text.replace(/\n(?=[^\n])/g, `\n${indent}`)

function listOf(list: HTMLElement, way: number): string | null {
  const isTasks = list.dataset.type === 'taskList'
  let number = Number(list.getAttribute('start') ?? 1)
  const items: string[] = []
  for (const item of Array.from(list.children) as HTMLElement[]) {
    if (item.tagName !== 'LI') return null
    let marker = '- '
    if (list.tagName === 'OL') marker = `${number++}. `
    const box = isTasks ? `[${item.dataset.checked === 'true' ? 'x' : ' '}] ` : ''
    const body =
      (isTasks && Array.from(item.children).find((child) => child.tagName === 'DIV')) || item
    const parts = Array.from(body.children).filter((child) => child.tagName !== 'LABEL')
    if (parts[0]?.tagName !== 'P') return null
    let text = ''
    for (const [index, part] of parts.entries()) {
      const isFirst = index === 0
      const inner = isFirst && !part.childNodes.length ? '' : blockOf(part as HTMLElement, way)
      if (inner === null) return null
      // A list goes right below its item; anything else needs room.
      const isList = part.tagName === 'UL' || part.tagName === 'OL'
      text += (isFirst ? '' : isList ? '\n' : '\n\n') + inner
    }
    items.push((marker + indentWith(box + text, ' '.repeat(marker.length))).trimEnd())
  }
  return items.join('\n')
}

function tableOf(table: HTMLElement, way: number): string | null {
  const rows: string[] = []
  let width = 0
  for (const row of Array.from((table as HTMLTableElement).querySelectorAll('tr'))) {
    const cells: string[] = []
    for (const cell of Array.from(row.children)) {
      const spans = ['colspan', 'rowspan'].some((name) => Number(cell.getAttribute(name) || 1) > 1)
      const [line, ...more] = Array.from(cell.children)
      if (spans || more.length || (line && line.tagName !== 'P')) return null
      // Only the bar: a table takes one backslash before it, and leaves the others.
      cells.push(line ? inlineOf(line, 'line', way).split('|').join('\\|') : '')
    }
    if (!cells.length || (width && cells.length !== width)) return null
    width = cells.length
    rows.push(`| ${cells.join(' | ')} |`)
  }
  if (!width) return null
  return [rows[0], `|${' --- |'.repeat(width)}`, ...rows.slice(1)].join('\n')
}

function blockOf(element: HTMLElement, way: number): string | null {
  const { tagName } = element
  if (tagName === 'P') {
    const text = escapeStart(inlineOf(element, 'text', way))
    return text.trim() ? text : null
  }
  const level = /^H([1-6])$/.exec(tagName)?.[1]
  if (level) {
    const text = inlineOf(element, 'line', way).replace(/#+\s*$/, '\\$&')
    return text.trim() ? `${'#'.repeat(Number(level))} ${text}` : null
  }
  if (tagName === 'UL' || tagName === 'OL') return listOf(element, way)
  if (tagName === 'BLOCKQUOTE') {
    const parts = Array.from(element.children).map((child) => blockOf(child as HTMLElement, way))
    if (!parts.length || parts.includes(null)) return null
    return parts
      .join('\n\n')
      .replace(/^(?=.)/gm, '> ')
      .replace(/^$/gm, '>')
  }
  if (tagName === 'HR') return '---'
  if (tagName === 'CODE' && element.hasAttribute('language')) {
    return fenced(element.textContent || '', element.getAttribute('language') || '')
  }
  if (tagName === 'PRE') {
    const code = element.firstElementChild
    const language = /language-(\S+)/.exec(code?.className || '')?.[1] || ''
    return fenced(element.textContent || '', language)
  }
  if (tagName === 'TABLE') return tableOf(element, way)
  if (tagName === 'DIV' && element.children.length === 1) {
    const table = element.firstElementChild as HTMLElement
    if (table.tagName === 'TABLE') return tableOf(table, way)
  }
  return null
}

// ── Reading ─────────────────────────────────────────────────────────────────

const TAG = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][^\s/>]*)((?:"[^"]*"|'[^']*'|[^'">])*)>/g

/** Where the element that starts at `at` ends, or -1. */
function elementEnd(text: string, at: number): number {
  TAG.lastIndex = at
  let depth = 0
  let name = ''
  for (let found = TAG.exec(text); found; found = TAG.exec(text)) {
    const tag = found[2]?.toLowerCase()
    if (!tag) continue
    if (!name) {
      if (found.index !== at || found[1]) return -1
      name = tag
      if (VOID_TAGS.has(tag)) return TAG.lastIndex
      if (tag === 'style' || tag === 'script' || tag === 'textarea') {
        const end = text.toLowerCase().indexOf(`</${tag}>`, at)
        return end < 0 ? -1 : end + tag.length + 3
      }
    }
    if (tag !== name) continue
    depth += found[1] ? -1 : 1
    if (!depth) return TAG.lastIndex
  }
  return -1
}

const reader = new MarkdownIt({ html: true })
// The document decides which addresses it takes, in every language alike.
reader.validateLink = () => true
reader.normalizeLink = (url) => url
reader.normalizeLinkText = (text) => text

// A block of HTML goes on to its closing tag, over empty lines as well.
reader.block.ruler.before(
  'table',
  'element',
  (state, startLine, _endLine, silent) => {
    if (state.level || state.blkIndent || state.sCount[startLine] >= 4) return false
    const at = state.bMarks[startLine] + state.tShift[startLine]
    const tag = /^<([a-zA-Z][^\s/>]*)(\s[^>]*)?/.exec(state.src.slice(at, at + 400))
    if (!tag) return false
    const name = tag[1].toLowerCase()
    const isCode = name === 'code' && /\slanguage=/.test(tag[2] || '')
    if (INLINE_TAGS.has(name) && !isCode) return false
    const end = elementEnd(state.src, at)
    if (end < 0) return false
    let line = startLine
    while (state.eMarks[line] < end) line++
    if (state.src.slice(end, state.eMarks[line]).trim()) return false
    if (silent) return true
    state.line = line + 1
    const token = state.push('html_block', '', 0)
    token.map = [startLine, state.line]
    token.content = state.src.slice(at, end)
    return true
  },
  { alt: ['paragraph'] }
)

const ALIASES: Record<string, string> = {
  js: 'javascript',
  ts: 'typescript',
  py: 'python',
  rs: 'rust',
  cs: 'csharp',
  'c++': 'cpp',
  sh: 'shell',
  bash: 'shell',
  zsh: 'shell',
  md: 'markdown',
  tex: 'latex',
  text: 'plaintext',
  txt: 'plaintext'
}

for (const rule of ['fence', 'code_block']) {
  reader.renderer.rules[rule] = (tokens, index, _options, env: CodeReader) => {
    const { info, content } = tokens[index]
    const language = info.trim().split(/\s/)[0]
    return env.fence(ALIASES[language.toLowerCase()] || language, content.replace(/\n$/, ''))
  }
}

const BOX = /^\s*\[([ xX])\](?:\s|$)/

/** "- [x] done" becomes a task of the document. */
function withTasks(html: string): string {
  if (!/\[[ xX]\]/.test(html)) return html
  const { body } = new window.DOMParser().parseFromString(html, 'text/html')
  for (const list of Array.from(body.querySelectorAll('ul'))) {
    const items = Array.from(list.children) as HTMLElement[]
    const texts = items.map((item) => {
      const first = item.firstElementChild?.tagName === 'P' ? item.firstElementChild : item
      const text = Array.from(first.childNodes).find(
        (node) => node.nodeValue?.trim() || isTag(node)
      )
      return text?.nodeType === 3 && BOX.test(text.nodeValue || '') ? text : null
    })
    if (!items.length || texts.includes(null)) continue
    list.setAttribute('data-type', 'taskList')
    for (const [index, item] of items.entries()) {
      const text = texts[index]!
      item.setAttribute('data-type', 'taskItem')
      item.setAttribute('data-checked', String(BOX.exec(text.nodeValue!)![1] !== ' '))
      text.nodeValue = text.nodeValue!.replace(BOX, '')
    }
  }
  return body.innerHTML
}

function read(text: string, env: CodeReader): CodeSegment[] {
  const tokens = reader.parse(text, env)
  const segments: CodeSegment[] = []
  let start = 0
  let depth = 0
  tokens.forEach((token, index) => {
    depth += token.nesting
    if (depth) return
    const html = reader.renderer.render(tokens.slice(start, index + 1), reader.options, env)
    const isMarkup = token.type === 'html_block'
    start = index + 1
    if (html.trim()) segments.push({ html: isMarkup ? html : withTasks(html), isMarkup })
  })
  return segments
}

export const markdown: CodeLanguage = {
  id: 'markdown',
  after: '\n',
  ways: 3,
  print: (root, way) => (isTag(root) ? blockOf(root, way) : null),
  markup: (html) => html,
  inline: (element) => withTag(element, 'text', 1),
  read
}
