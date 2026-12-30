/** What the .docx and .odt readers have in common: the HTML they write. */

export type ImportedImage = { name: string; bytes: Uint8Array }

/** Lengths in CSS pixels. */
export type ImportedPage = {
  pageWidth?: number
  pageHeight?: number
  marginTop?: number
  marginBottom?: number
  marginLeft?: number
  marginRight?: number
}

export type ImportedText = { html: string; images: ImportedImage[]; page: ImportedPage }

export type TextStyle = {
  bold?: boolean
  italic?: boolean
  underline?: boolean
  strike?: boolean
  position?: 'super' | 'sub' | ''
  color?: string
  background?: string
  font?: string
  /** In points. */
  size?: number
}

/** A piece of a line, or something that stands between two paragraphs. */
export type Piece = { text: string; style: TextStyle; href?: string } | { block: string }

/** A list paragraph waits for the next ones: they may be in the same list. */
export type Block =
  { html: string } | { list: { level: number; ordered: boolean; key: string }; html: string }

/** Pictures a browser can show. Others (EMF, WMF, TIFF) have no reader here. */
const IMAGE = /\.(png|jpe?g|gif|bmp|webp|svg)$/i

export const escapeHtml = (text: string): string =>
  text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)

const isSafeLink = (href: string): boolean => /^(https?:|mailto:|tel:|#)/i.test(href.trim())
const colorOf = (value?: string): string => (/^#[0-9a-f]{6}$/i.test(value ?? '') ? value! : '')

function css(style: TextStyle): string {
  const rules: string[] = []
  if (style.font) rules.push(`font-family: ${style.font.replace(/[^\p{L}\p{N} _-]/gu, '')}`)
  if (style.size) rules.push(`font-size: ${Math.round(style.size * 10) / 10}pt`)
  if (colorOf(style.color)) rules.push(`color: ${style.color}`)
  if (colorOf(style.background)) rules.push(`background-color: ${style.background}`)
  return rules.join('; ')
}

function writePiece(text: string, style: TextStyle, href?: string): string {
  // Two spaces are one in HTML, and a tab is a space.
  let html = escapeHtml(text)
    .replace(/\t/g, '\u00a0\u00a0\u00a0\u00a0')
    .replace(/ {2,}/g, (spaces) => '\u00a0'.repeat(spaces.length - 1) + ' ')
    .replace(/\n/g, '<br>')
  const rules = css(style)
  if (rules) html = `<span style="${rules}">${html}</span>`
  if (style.position)
    html = `<${style.position === 'sub' ? 'sub' : 'sup'}>${html}</${style.position === 'sub' ? 'sub' : 'sup'}>`
  if (style.strike) html = `<s>${html}</s>`
  if (style.underline && !href) html = `<u>${html}</u>`
  if (style.italic) html = `<em>${html}</em>`
  if (style.bold) html = `<strong>${html}</strong>`
  if (href && isSafeLink(href)) html = `<a href="${escapeHtml(href)}">${html}</a>`
  return html
}

const sameStyle = (a: Piece, b: Piece): boolean =>
  'text' in a &&
  'text' in b &&
  a.href === b.href &&
  JSON.stringify(a.style) === JSON.stringify(b.style)

/** A paragraph or a heading. A picture in it goes between two parts of it. */
export function writeParagraph(pieces: Piece[], tag: string, align = '', indent = 0): string {
  const rules = [
    align && align !== 'left' && `text-align: ${align}`,
    indent > 0 && `margin-left: ${Math.round(indent)}px`
  ].filter(Boolean)
  const start = `<${tag}${rules.length ? ` style="${rules.join('; ')}"` : ''}>`
  let html = ''
  let line = ''
  let hasBlock = false
  // Word cuts a sentence into many runs with the same look.
  const merged: Piece[] = []
  for (const piece of pieces) {
    const last = merged[merged.length - 1]
    if (last && sameStyle(last, piece))
      (last as { text: string }).text += (piece as { text: string }).text
    else merged.push({ ...piece })
  }
  for (const piece of merged) {
    if ('text' in piece) {
      line += writePiece(piece.text, piece.style, piece.href)
      continue
    }
    if (line) html += `${start}${line}</${tag}>`
    html += piece.block
    line = ''
    hasBlock = true
  }
  return line || !hasBlock ? `${html}${start}${line}</${tag}>` : html
}

/** Puts the paragraphs of a list in one list, inside each other by level. */
export function joinBlocks(blocks: Block[]): string {
  let html = ''
  const open: { tag: string; key: string }[] = []
  const closeTo = (depth: number): void => {
    while (open.length > depth) html += `</li></${open.pop()!.tag}>`
  }
  for (const block of blocks) {
    if (!('list' in block)) {
      closeTo(0)
      html += block.html
      continue
    }
    const { level, ordered, key } = block.list
    const tag = ordered ? 'ol' : 'ul'
    closeTo(level + 1)
    const current = open[level]
    if (current && (current.tag !== tag || (level === 0 && current.key !== key))) closeTo(level)
    else if (current) html += '</li><li>'
    while (open.length <= level) {
      html += `<${tag}><li>`
      open.push({ tag, key })
      // An item needs a paragraph of its own before a list inside it.
      if (open.length <= level) html += '<p></p>'
    }
    html += block.html
  }
  closeTo(0)
  return html
}

export type Cell = { html: string; columns: number; rows: number; isHeader?: boolean }

export function writeTable(rows: Cell[][]): string {
  const writeCell = ({ html, columns, rows: high, isHeader }: Cell): string => {
    const tag = isHeader ? 'th' : 'td'
    const spans =
      (columns > 1 ? ` colspan="${columns}"` : '') + (high > 1 ? ` rowspan="${high}"` : '')
    return `<${tag}${spans}>${html || '<p></p>'}</${tag}>`
  }
  const lines = rows
    .filter((row) => row.length)
    .map((row) => `<tr>${row.map(writeCell).join('')}</tr>`)
  return lines.length ? `<table><tbody>${lines.join('')}</tbody></table>` : ''
}

/** The pictures of a document. Each one is written once. */
export class Images {
  readonly list: ImportedImage[] = []
  private readonly names = new Map<string, string>()

  constructor(
    private readonly parts: Record<string, Uint8Array>,
    private readonly folder: string
  ) {}

  /** `part` is its place in the file, `width` in pixels. '' when it cannot be shown. */
  write(part: string, width?: number, alt = ''): string {
    const bytes = this.parts[part]
    const extension = IMAGE.exec(part)?.[0].toLowerCase()
    if (!bytes || !extension) return ''
    let name = this.names.get(part)
    if (!name) {
      name = `image${this.list.length + 1}${extension}`
      this.names.set(part, name)
      this.list.push({ name, bytes })
    }
    const size = width ? ` width="${Math.round(width)}"` : ''
    return `<img src="${escapeHtml(this.folder + name)}" alt="${escapeHtml(alt)}"${size}>`
  }
}

export type Note = { mark: string; html: string }

export const writeNotes = (notes: Note[]): string =>
  notes.length
    ? `<hr>${notes.map(({ mark, html }) => `<p><sup>${escapeHtml(mark)}</sup></p>${html}`).join('')}`
    : ''
