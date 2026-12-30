import { strFromU8 } from 'fflate'
import {
  Images,
  joinBlocks,
  writeNotes,
  writeParagraph,
  writeTable,
  type Block,
  type Cell,
  type ImportedPage,
  type ImportedText,
  type Note,
  type Piece,
  type TextStyle
} from './html'
import { child, descendants, elements, parseXml, type XmlElement } from './xml'

/** Reads an OpenDocument text (.odt), as LibreOffice and others write it. */

type OdtStyle = {
  parent?: string
  text: Record<string, string>
  paragraph: Record<string, string>
  listStyle?: string
}

const PX_PER_UNIT: Record<string, number> = {
  px: 1,
  pt: 96 / 72,
  pc: 16,
  in: 96,
  cm: 96 / 2.54,
  mm: 96 / 25.4
}

function toPx(value?: string): number | undefined {
  const match = /^(-?[\d.]+)\s*([a-z]+)$/i.exec(value?.trim() ?? '')
  const unit = match && PX_PER_UNIT[match[2].toLowerCase()]
  return unit ? Number(match[1]) * unit : undefined
}

const ALIGN: Record<string, string> = {
  center: 'center',
  end: 'right',
  right: 'right',
  justify: 'justify'
}
const count = (value?: string): number => Math.min(Math.max(Number(value) || 1, 1), 1000)

class OdtReader {
  private readonly styles = new Map<string, OdtStyle>()
  private readonly defaults: Record<string, string> = {}
  private readonly fonts = new Map<string, string>()
  private readonly lists = new Map<string, boolean[]>()
  private readonly notes: Note[] = []
  private listCount = 0

  constructor(
    private readonly content: XmlElement,
    private readonly styleSheet: XmlElement,
    private readonly images: Images
  ) {
    for (const part of [styleSheet, content]) {
      for (const { attributes } of descendants(part, 'style:font-face')) {
        const family = attributes['svg:font-family'] ?? ''
        this.fonts.set(attributes['style:name'], family.replace(/['"]/g, '').split(',')[0].trim())
      }
      for (const style of descendants(part, 'style:default-style')) {
        if (style.attributes['style:family'] !== 'paragraph') continue
        Object.assign(this.defaults, child(style, 'style:text-properties')?.attributes)
      }
      for (const style of descendants(part, 'style:style')) this.addStyle(style)
      for (const list of descendants(part, 'text:list-style')) {
        const ordered = elements(list).map(({ name }) => name === 'text:list-level-style-number')
        this.lists.set(list.attributes['style:name'], ordered)
      }
    }
  }

  private addStyle(style: XmlElement): void {
    const { attributes } = style
    this.styles.set(`${attributes['style:family']}/${attributes['style:name']}`, {
      parent: attributes['style:parent-style-name'],
      text: child(style, 'style:text-properties')?.attributes ?? {},
      paragraph: child(style, 'style:paragraph-properties')?.attributes ?? {},
      listStyle: attributes['style:list-style-name']
    })
  }

  /** A style and those it is based on, the most general first. */
  private chain(family: string, name?: string): { name: string; style: OdtStyle }[] {
    const found: { name: string; style: OdtStyle }[] = []
    while (name && found.length < 30) {
      const style = this.styles.get(`${family}/${name}`)
      if (!style) break
      found.unshift({ name, style })
      name = style.parent
    }
    return found
  }

  private applyText(base: TextStyle, properties: Record<string, string>): TextStyle {
    const style = { ...base }
    const has = (name: string): boolean => properties[name] !== undefined
    if (has('fo:font-weight')) style.bold = /bold|[6-9]00/.test(properties['fo:font-weight'])
    if (has('fo:font-style')) style.italic = /italic|oblique/.test(properties['fo:font-style'])
    if (has('style:text-underline-style'))
      style.underline = properties['style:text-underline-style'] !== 'none'
    if (has('style:text-line-through-style'))
      style.strike = properties['style:text-line-through-style'] !== 'none'
    if (has('fo:color')) style.color = properties['fo:color']
    if (has('fo:background-color')) style.background = properties['fo:background-color']
    if (has('style:text-position')) {
      const [place] = properties['style:text-position'].split(' ')
      const isUp = place === 'super' || parseFloat(place) > 0
      style.position = isUp ? 'super' : place === 'sub' || parseFloat(place) < 0 ? 'sub' : ''
    }
    const font = this.fonts.get(properties['style:font-name']) ?? properties['fo:font-family']
    if (font) style.font = font
    const size = properties['fo:font-size'] ?? ''
    if (size.endsWith('%')) style.size = ((base.size ?? 12) * parseFloat(size)) / 100
    else if (toPx(size)) style.size = (toPx(size)! * 72) / 96
    return style
  }

  private styleOf(family: string, name: string | undefined, base: TextStyle): TextStyle {
    return this.chain(family, name).reduce(
      (result, { style }) => this.applyText(result, style.text),
      base
    )
  }

  private pieces(node: XmlElement, style: TextStyle, href?: string): Piece[] {
    return node.children.flatMap((item): Piece[] => {
      // Line ends of the file itself are spaces.
      if (typeof item === 'string') return [{ text: item.replace(/\s+/g, ' '), style, href }]
      const { name, attributes } = item
      switch (name) {
        case 'text:s':
          return [{ text: ' '.repeat(count(attributes['text:c'])), style, href }]
        case 'text:tab':
          return [{ text: '\t', style, href }]
        case 'text:line-break':
          return [{ text: '\n', style, href }]
        case 'text:span':
          return this.pieces(item, this.styleOf('text', attributes['text:style-name'], style), href)
        case 'text:a':
          return this.pieces(item, style, attributes['xlink:href'])
        case 'text:note':
          return [this.note(item, style)]
        case 'draw:frame':
          return this.frame(item)
        case 'draw:a':
        case 'draw:g':
          return this.pieces(item, style, href)
        // Comments, and the marks of a text that was removed.
        case 'office:annotation':
        case 'text:tracked-changes':
        case 'text:ruby-text':
          return []
        default:
          return this.pieces(item, style, href)
      }
    })
  }

  private frame(frame: XmlElement): Piece[] {
    const box = child(frame, 'draw:text-box')
    if (box) return [{ block: joinBlocks(this.blocks(box)) }]
    const alt = descendants(frame, 'svg:title').concat(descendants(frame, 'svg:desc'))[0]
    const width = toPx(frame.attributes['svg:width'])
    // The same picture in several types: the first one that can be shown.
    for (const image of elements(frame).filter(({ name }) => name === 'draw:image')) {
      const part = (image.attributes['xlink:href'] ?? '').replace(/^\.\//, '')
      const label = alt?.children.find((text) => typeof text === 'string') as string | undefined
      const html = this.images.write(part, width, label)
      if (html) return [{ block: html }]
    }
    return []
  }

  private note(note: XmlElement, style: TextStyle): Piece {
    const citation = child(note, 'text:note-citation')
    const mark =
      citation?.children.filter((text) => typeof text === 'string').join('') ||
      `${this.notes.length + 1}`
    const entry: Note = { mark, html: '' }
    this.notes.push(entry)
    entry.html = joinBlocks(this.blocks(child(note, 'text:note-body')))
    return { text: mark, style: { ...style, position: 'super' } }
  }

  private paragraph(node: XmlElement): string {
    const styleName = node.attributes['text:style-name']
    const chain = this.chain('paragraph', styleName)
    const paragraph: Record<string, string> = Object.assign(
      {},
      ...chain.map(({ style }) => style.paragraph)
    )
    const base = this.styleOf('paragraph', styleName, this.applyText({}, this.defaults))
    const level = Number(node.attributes['text:outline-level']) || 1
    const isTitle = chain.some(({ name }) => name === 'Title')
    const tag = node.name === 'text:h' ? `h${Math.min(level, 6)}` : isTitle ? 'h1' : 'p'
    const breakBefore =
      paragraph['fo:break-before'] === 'page' ? '<div data-page-break="true"></div>' : ''
    const html = writeParagraph(
      this.pieces(node, base),
      tag,
      ALIGN[paragraph['fo:text-align']] ?? '',
      toPx(paragraph['fo:margin-left'])
    )
    return breakBefore + html
  }

  private list(list: XmlElement, level: number, styleName: string, key: string): Block[] {
    const name = list.attributes['text:style-name'] ?? styleName
    const ordered = this.lists.get(name)?.[level] ?? false
    return elements(list).flatMap((item): Block[] => {
      let isFirst = true
      return elements(item).flatMap((content): Block[] => {
        if (content.name === 'text:list') return this.list(content, level + 1, name, key)
        const [html] = [joinBlocks(this.blocks({ name: '', attributes: {}, children: [content] }))]
        if (!html) return []
        const place = { level, ordered, key }
        // A second paragraph of one item is not another item.
        if (!isFirst) return [{ list: { ...place, level: -1 }, html }]
        isFirst = false
        return [{ list: place, html }]
      })
    })
  }

  private cells(row: XmlElement, isHeader: boolean): Cell[] {
    return elements(row).flatMap((cell): Cell[] => {
      if (cell.name !== 'table:table-cell') return []
      const { attributes } = cell
      const made: Cell = {
        html: joinBlocks(this.blocks(cell)),
        columns: count(attributes['table:number-columns-spanned']),
        rows: count(attributes['table:number-rows-spanned']),
        isHeader
      }
      return Array.from(
        { length: Math.min(count(attributes['table:number-columns-repeated']), 60) },
        () => made
      )
    })
  }

  private rows(node: XmlElement, isHeader = false): Cell[][] {
    return elements(node).flatMap((item): Cell[][] => {
      if (item.name === 'table:table-row') return [this.cells(item, isHeader)]
      if (item.name === 'table:table-header-rows') return this.rows(item, true)
      if (item.name === 'table:table-rows' || item.name === 'table:table-row-group')
        return this.rows(item, isHeader)
      return []
    })
  }

  private blocks(node: XmlElement | undefined): Block[] {
    return elements(node).flatMap((item): Block[] => {
      switch (item.name) {
        case 'text:p':
        case 'text:h':
          return [{ html: this.paragraph(item) }]
        case 'text:list':
          return mergeItems(this.list(item, 0, '', `list${this.listCount++}`))
        case 'table:table':
          return [{ html: writeTable(this.rows(item)) }]
        case 'draw:frame':
          return this.frame(item).map((piece) => ({ html: 'block' in piece ? piece.block : '' }))
        case 'text:section':
        case 'text:index-body':
        case 'text:index-title':
          return this.blocks(item)
        // A table of contents, an index: as it was when the file was saved.
        default:
          return child(item, 'text:index-body') ? this.blocks(child(item, 'text:index-body')) : []
      }
    })
  }

  private page(): ImportedPage {
    const master = descendants(this.styleSheet, 'style:master-page')
    const main =
      master.find(({ attributes }) => attributes['style:name'] === 'Standard') ?? master[0]
    const layout = descendants(this.styleSheet, 'style:page-layout').find(
      ({ attributes }) => attributes['style:name'] === main?.attributes['style:page-layout-name']
    )
    const values = child(layout, 'style:page-layout-properties')?.attributes ?? {}
    const margin = (side: string): number | undefined =>
      toPx(values[`fo:margin-${side}`]) ?? toPx(values['fo:margin'])
    return {
      pageWidth: toPx(values['fo:page-width']),
      pageHeight: toPx(values['fo:page-height']),
      marginTop: margin('top'),
      marginBottom: margin('bottom'),
      marginLeft: margin('left'),
      marginRight: margin('right')
    }
  }

  read(): ImportedText {
    const body = child(
      child(child(this.content, 'office:document-content'), 'office:body'),
      'office:text'
    )
    if (!body) throw new Error('This file is not an OpenDocument text.')
    const html = joinBlocks(this.blocks(body))
    return { html: html + writeNotes(this.notes), images: this.images.list, page: this.page() }
  }
}

/** Puts the further paragraphs of an item in it. */
function mergeItems(blocks: Block[]): Block[] {
  const merged: Block[] = []
  for (const block of blocks) {
    const last = merged[merged.length - 1]
    if ('list' in block && block.list.level < 0 && last) last.html += block.html
    else merged.push(block)
  }
  return merged
}

/** `imageFolder` is where the caller puts the pictures, with its last slash. */
export function readOdt(parts: Record<string, Uint8Array>, imageFolder: string): ImportedText {
  const manifest = parts['META-INF/manifest.xml']
  if (manifest && strFromU8(manifest).includes('encryption-data'))
    throw new Error('This file is protected by a password. Remove it and try again.')
  if (!parts['content.xml']) throw new Error('This file is not an OpenDocument text.')
  const content = parseXml(strFromU8(parts['content.xml']))
  const styles = parseXml(parts['styles.xml'] ? strFromU8(parts['styles.xml']) : '')
  return new OdtReader(content, styles, new Images(parts, imageFolder)).read()
}
