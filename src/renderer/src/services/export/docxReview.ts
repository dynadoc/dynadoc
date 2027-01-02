/**
 * Tracked changes and comments in an exported Word file. The converter knows
 * text only, so each leaves marks around its text, which become the changes and
 * the comments of Word afterwards.
 */
import type { JSONContent } from '@tiptap/core'
import type { BlockChange, ChangeInfo } from '../../extensions/tiptap/CustomReviewExtension/changes'
import type { CommentEntry } from '../../extensions/tiptap/CustomWordCommentExtension/comments'
import { escapeXml, textStyle } from './docxEdges'

interface TextChange extends ChangeInfo {
  kind: string
  /** The looks from before, for a change of format. */
  before?: JSONContent['marks'] | Record<string, unknown>
}

export interface ReviewNotes {
  changes: TextChange[]
  comments: { resolved: boolean; entries: CommentEntry[] }[]
}

/** S and E are around a text, P is a break before a paragraph, R a row of a table, C and D a comment. */
const MARK = /DDOCREV(\d+)([SEPRCD])/
const MARKS = new RegExp(MARK, 'g')

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const PARAGRAPHS = new Set(['P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6'])

function read<T>(source: string | null, usual: T): T {
  try {
    return source ? (JSON.parse(source) ?? usual) : usual
  } catch {
    return usual
  }
}

/** Takes the changes and the comments out of the page, and leaves their marks. */
export function markReview(page: Document): ReviewNotes {
  const notes: ReviewNotes = { changes: [], comments: [] }
  const mark = (index: number, sign: string): HTMLElement => {
    const element = page.createElement('span')
    element.textContent = `DDOCREV${index}${sign}`
    return element
  }
  const unwrap = (element: Element): void => element.replaceWith(...element.childNodes)

  page.querySelectorAll<HTMLElement>('[data-change]').forEach((element) => {
    const { change: kind = '', id = '', author = '', at, before } = element.dataset
    const index = notes.changes.push({
      kind,
      id,
      author,
      at: Number(at) || Date.now(),
      before: read(before ?? null, [])
    })
    element.prepend(mark(index - 1, 'S'))
    element.append(mark(index - 1, 'E'))
    unwrap(element)
  })

  page.querySelectorAll<HTMLElement>('[data-block-change]').forEach((element) => {
    const change = read<BlockChange | null>(element.dataset.blockChange ?? null, null)
    element.removeAttribute('data-block-change')
    if (!change || change.kind === 'format') return
    const { kind, id, author, at } = change
    const keep = (): number => notes.changes.push({ kind, id, author, at }) - 1
    if (PARAGRAPHS.has(element.tagName)) element.prepend(mark(keep(), 'P'))
    else if (element.matches('table') || element.querySelector('table')) {
      element.querySelectorAll('tr').forEach((row) => {
        const cell = row.querySelector('td, th')
        ;(cell?.querySelector('p') ?? cell)?.prepend(mark(keep(), 'R'))
      })
    } else if (kind === 'delete') element.remove()
  })

  const comments = new Map<string, HTMLElement[]>()
  page.querySelectorAll<HTMLElement>('[data-word-comment-id]').forEach((element) => {
    const id = element.dataset.wordCommentId ?? ''
    comments.set(id, [...(comments.get(id) ?? []), element])
  })
  for (const elements of comments.values()) {
    const [first] = elements
    const entries = read<CommentEntry[]>(first.getAttribute('data-word-comment-thread'), [])
    if (entries.length) {
      const resolved = first.getAttribute('data-word-comment-resolved') === 'true'
      const index = notes.comments.push({ resolved, entries }) - 1
      first.prepend(mark(index, 'C'))
      elements[elements.length - 1].append(mark(index, 'D'))
    }
    elements.forEach(unwrap)
  }
  return notes
}

const when = (at: number): string =>
  new Date(at || Date.now()).toISOString().replace(/\.\d+Z$/, 'Z')

const inW = (root: Document | Element, name: string): Element[] => [
  ...root.getElementsByTagNameNS(W, name)
]

/** The part of a paragraph or a row that says how it is, made when there is none. */
function settingsOf(element: Element, name: 'pPr' | 'trPr'): Element {
  const known = [...element.children].find((child) => child.localName === name)
  if (known) return known
  const made = element.ownerDocument.createElementNS(W, `w:${name}`)
  const first = element.firstElementChild
  if (first?.localName === 'tblPrEx') first.after(made)
  else element.prepend(made)
  return made
}

/** Word wants the looks in this order. */
const ORDER =
  'rStyle rFonts b bCs i iCs caps smallCaps strike dstrike color spacing w kern position sz szCs highlight u effect bdr shd vertAlign rtl cs lang'.split(
    ' '
  )

const PARTS_OF: Record<string, string[]> = {
  fontWeight: ['b', 'bCs'],
  fontStyle: ['i', 'iCs'],
  textDecoration: ['u', 'strike'],
  color: ['color'],
  backgroundColor: ['shd', 'highlight'],
  fontSize: ['sz', 'szCs'],
  fontFamily: ['rFonts'],
  verticalAlign: ['vertAlign']
}

/** What the format was: a whole one, or only what differs from the one of now. */
function lookBefore(now: Element, before: TextChange['before']): Element {
  const look = now.ownerDocument.createElementNS(W, 'w:rPr')
  const isWhole = Array.isArray(before)
  // The page reads it with the names that it already knows.
  look.innerHTML = textStyle(isWhole ? before : [{ type: 'textStyle', attrs: before }])
  if (isWhole) return look
  const differs = new Set(Object.keys(before ?? {}).flatMap((name) => PARTS_OF[name] ?? []))
  for (const part of [...look.children]) if (!differs.has(part.localName)) part.remove()
  for (const part of now.children) {
    if (!differs.has(part.localName) && part.localName !== 'rPrChange') {
      look.append(part.cloneNode(true))
    }
  }
  const rank = ({ localName }: Element): number => ORDER.indexOf(localName)
  look.append(...[...look.children].sort((a, b) => rank(a) - rank(b)))
  return look
}

/** Writes the changes and where the comments are into the text of Word. */
export function writeReview(page: Document, notes: ReviewNotes): void {
  let id = 9000
  const make = (name: string, attributes: Record<string, string> = {}): Element => {
    const element = page.createElementNS(W, `w:${name}`)
    for (const [key, value] of Object.entries(attributes)) {
      element.setAttributeNS(W, `w:${key}`, value)
    }
    return element
  }
  const signed = (name: string, { author, at }: ChangeInfo): Element =>
    make(name, { id: String(id++), author: author || 'dynadoc', date: when(at) })

  // Each comment is one of Word, and each of its replies too.
  const firstComment: number[] = []
  let count = 0
  for (const { entries } of notes.comments) {
    firstComment.push(count)
    count += entries.length
  }

  const track = (run: Element, open: TextChange[]): void => {
    for (const change of open) {
      if (change.kind === 'format') {
        const look =
          [...run.children].find(({ localName }) => localName === 'rPr') ??
          run.insertBefore(make('rPr'), run.firstChild)
        const old = signed('rPrChange', change)
        old.append(lookBefore(look, change.before))
        look.append(old)
        continue
      }
      const isOut = change.kind === 'delete'
      if (isOut) {
        inW(run, 't').forEach((text) => {
          const gone = make('delText')
          gone.setAttribute('xml:space', 'preserve')
          gone.textContent = text.textContent
          text.replaceWith(gone)
        })
      }
      const wrapper = signed(isOut ? 'del' : 'ins', change)
      // An addition that was deleted afterwards is a deletion inside an addition.
      const inner = run.parentElement
      const outer = inner?.localName === 'del' && !isOut ? inner : run
      outer.replaceWith(wrapper)
      wrapper.append(outer)
    }
  }

  const open = new Map<number, TextChange>()
  const breaks: [Element, TextChange][] = []
  for (const run of inW(page, 'r')) {
    const pieces = piecesOf(run)
    if (!pieces.length && !open.size) continue
    if (!pieces.length) {
      track(run, [...open.values()])
      continue
    }
    const tracked: [Element, TextChange[]][] = []
    const nodes: Element[] = []
    for (const piece of pieces) {
      if (typeof piece !== 'string') {
        nodes.push(piece)
        tracked.push([piece, [...open.values()]])
        continue
      }
      const [, number, sign] = MARK.exec(piece) ?? []
      const index = Number(number)
      const change = notes.changes[index]
      if (sign === 'S' && change) open.set(index, change)
      else if (sign === 'E') open.delete(index)
      else if (sign === 'P' && change) breaks.push([run, change])
      else if (sign === 'R' && change) {
        const row = above(run, 'tr')
        if (row)
          settingsOf(row, 'trPr').append(signed(change.kind === 'delete' ? 'del' : 'ins', change))
      } else if ((sign === 'C' || sign === 'D') && notes.comments[index]) {
        const from = firstComment[index]
        const ids = notes.comments[index].entries.map((_entry, i) => String(from + i))
        if (sign === 'C') nodes.push(...ids.map((one) => make('commentRangeStart', { id: one })))
        else {
          for (const one of ids) {
            const reference = make('r')
            reference.append(make('commentReference', { id: one }))
            nodes.push(make('commentRangeEnd', { id: one }), reference)
          }
        }
      }
    }
    // The break is found from its run before the run is taken away.
    breaks.splice(0).forEach(([from, change]) => {
      const before = above(from, 'p')?.previousElementSibling
      if (before?.localName !== 'p') return
      const settings = settingsOf(before, 'pPr')
      const children = [...settings.children]
      let look = children.find(({ localName }) => localName === 'rPr')
      if (!look) {
        look = make('rPr')
        const next = children.find(({ localName }) => /^(sectPr|pPrChange)$/.test(localName))
        settings.insertBefore(look, next ?? null)
      }
      look.prepend(signed(change.kind === 'delete' ? 'del' : 'ins', change))
    })
    run.replaceWith(...nodes)
    tracked.forEach(([piece, changes]) => track(piece, changes))
  }
}

function above(element: Element, name: string): Element | null {
  let at = element.parentElement
  while (at && at.localName !== name) at = at.parentElement
  return at
}

/** A run in parts, between its marks. Empty when it has no mark. */
function piecesOf(run: Element): (Element | string)[] {
  if (!MARK.test(run.textContent ?? '')) return []
  const look = [...run.children].find(({ localName }) => localName === 'rPr')
  const pieces: (Element | string)[] = []
  let part: Element | null = null
  const add = (node: Node): void => {
    if (!part) {
      part = run.cloneNode(false) as Element
      if (look) part.append(look.cloneNode(true))
      pieces.push(part)
    }
    part.append(node)
  }
  for (const child of [...run.children]) {
    if (child === look) continue
    const text = child.textContent ?? ''
    if (child.localName !== 't' || !MARK.test(text)) {
      add(child.cloneNode(true))
      continue
    }
    let at = 0
    for (const found of text.matchAll(MARKS)) {
      if (found.index > at) add(textOf(child, text.slice(at, found.index)))
      pieces.push(found[0])
      part = null
      at = found.index + found[0].length
    }
    if (at < text.length) add(textOf(child, text.slice(at)))
  }
  return pieces
}

function textOf(like: Element, text: string): Element {
  const element = like.cloneNode(false) as Element
  element.setAttribute('xml:space', 'preserve')
  element.textContent = text
  return element
}

const W14 = 'http://schemas.microsoft.com/office/word/2010/wordml'
const W15 = 'http://schemas.microsoft.com/office/word/2012/wordml'
/** Older programs leave these parts out. */
const IGNORABLE =
  'xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" mc:Ignorable'
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'

/** The comments, and which ones answer another one or are resolved. */
export function commentFiles({ comments }: ReviewNotes): { comments: string; links: string } {
  let id = 0
  const texts: string[] = []
  const links: string[] = []
  const nameOf = (number: number): string =>
    (0x10000000 + number).toString(16).toUpperCase().padStart(8, '0')
  for (const { entries, resolved } of comments) {
    const first = nameOf(id)
    for (const [i, entry] of entries.entries()) {
      const name = nameOf(id)
      const author = entry.author || 'dynadoc'
      const initials = author
        .split(/\s+/)
        .map((word) => [...word][0] ?? '')
        .join('')
        .slice(0, 3)
      const lines = entry.text.split('\n')
      const text = lines
        .map(
          (line, at) =>
            `<w:p${at === lines.length - 1 ? ` w14:paraId="${name}"` : ''}><w:r><w:t xml:space="preserve">${escapeXml(line)}</w:t></w:r></w:p>`
        )
        .join('')
      texts.push(
        `<w:comment w:id="${id}" w:author="${escapeXml(author)}" w:date="${when(entry.createdAt)}" w:initials="${escapeXml(initials)}">${text}</w:comment>`
      )
      links.push(
        `<w15:commentEx w15:paraId="${name}"${i ? ` w15:paraIdParent="${first}"` : ''} w15:done="${resolved ? 1 : 0}"/>`
      )
      id += 1
    }
  }
  return {
    comments: `${HEAD}<w:comments xmlns:w="${W}" xmlns:w14="${W14}" ${IGNORABLE}="w14">${texts.join('')}</w:comments>`,
    links: `${HEAD}<w15:commentsEx xmlns:w15="${W15}" ${IGNORABLE}="w15">${links.join('')}</w15:commentsEx>`
  }
}

export async function addReviewToDocx(file: Uint8Array, notes: ReviewNotes): Promise<Uint8Array> {
  const { default: JSZip } = await import('jszip')
  const zip = await JSZip.loadAsync(file)
  const source = await zip.file('word/document.xml')?.async('string')
  if (!source) return file
  const page = new DOMParser().parseFromString(source, 'application/xml')
  if (page.getElementsByTagName('parsererror').length) throw new Error('The text cannot be read')
  writeReview(page, notes)
  zip.file('word/document.xml', new XMLSerializer().serializeToString(page))

  if (notes.comments.length) {
    const files = commentFiles(notes)
    const office = 'application/vnd.openxmlformats-officedocument.wordprocessingml'
    const parts = [
      {
        name: 'comments.xml',
        text: files.comments,
        type: `${office}.comments+xml`,
        link: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments'
      },
      {
        name: 'commentsExtended.xml',
        text: files.links,
        type: `${office}.commentsExtended+xml`,
        link: 'http://schemas.microsoft.com/office/2011/relationships/commentsExtended'
      }
    ]
    const change = async (
      path: string,
      usual: string,
      by: (xml: string) => string
    ): Promise<void> => void zip.file(path, by((await zip.file(path)?.async('string')) ?? usual))
    await change('[Content_Types].xml', '', (xml) =>
      xml.replace(
        '</Types>',
        `${parts.map(({ name, type }) => `<Override PartName="/word/${name}" ContentType="${type}"/>`).join('')}</Types>`
      )
    )
    await change(
      'word/_rels/document.xml.rels',
      `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>`,
      (xml) =>
        xml.replace(
          /<\/Relationships>|<Relationships([^>]*)\/>/,
          (_end, attributes) =>
            `${attributes ? `<Relationships${attributes}>` : ''}${parts.map(({ link, name }, i) => `<Relationship Id="ddocReview${i}" Type="${link}" Target="${name}"/>`).join('')}</Relationships>`
        )
    )
    parts.forEach(({ name, text }) => zip.file(`word/${name}`, text))
  }
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' })
}
