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

/**
 * Reads a Word document (.docx) without the DocxToHtml converter, which some
 * builds do not have. Headers, footers, comments and charts are not read.
 */

type WordStyle = { name: string; parent?: string; run?: XmlElement; paragraph?: XmlElement }
type ParagraphFormat = {
  align?: string
  indent?: number
  outline?: number
  numbering?: string
  level?: number
  breakBefore?: boolean
}

const HIGHLIGHT: Record<string, string> = {
  yellow: '#ffff00',
  green: '#00ff00',
  cyan: '#00ffff',
  magenta: '#ff00ff',
  blue: '#0000ff',
  red: '#ff0000',
  darkBlue: '#000080',
  darkCyan: '#008080',
  darkGreen: '#008000',
  darkMagenta: '#800080',
  darkRed: '#800000',
  darkYellow: '#808000',
  darkGray: '#808080',
  lightGray: '#c0c0c0',
  black: '#000000'
}
const ALIGN: Record<string, string> = {
  center: 'center',
  right: 'right',
  end: 'right',
  both: 'justify',
  distribute: 'justify'
}
const PAGE_BREAK = '<div data-page-break="true"></div>'

const valueOf = (node: XmlElement | undefined, name = 'w:val'): string | undefined =>
  node?.attributes[name]
/** `<w:b/>` is on, `<w:b w:val="0"/>` is off. */
const isOn = (node: XmlElement): boolean =>
  !['0', 'false', 'off', 'none'].includes(valueOf(node) ?? '1')
const twips = (value?: string): number | undefined =>
  value !== undefined && Number.isFinite(Number(value)) ? Number(value) / 15 : undefined
const hex = (value?: string): string | undefined =>
  value && /^[0-9a-f]{6}$/i.test(value) ? `#${value}` : undefined

class DocxReader {
  private readonly styles = new Map<string, WordStyle>()
  private readonly defaultRun?: XmlElement
  private readonly defaultParagraph?: XmlElement
  private readonly defaultStyle: string = ''
  private readonly numbering = new Map<string, Map<number, boolean>>()
  private readonly noteTexts = new Map<string, XmlElement>()
  private readonly notes: Note[] = []
  private readonly themeFonts: Record<string, string | undefined> = {}
  private targets = new Map<string, string>()
  /** Between the start and the end of a field, only its result is text. */
  private fields: { isResult: boolean; code: string }[] = []

  constructor(
    private readonly parts: Record<string, Uint8Array>,
    private readonly folder: string,
    private readonly images: Images
  ) {
    const sheet = child(this.part('styles.xml'), 'w:styles')
    const defaults = child(sheet, 'w:docDefaults')
    this.defaultRun = child(child(defaults, 'w:rPrDefault'), 'w:rPr')
    this.defaultParagraph = child(child(defaults, 'w:pPrDefault'), 'w:pPr')
    for (const style of descendants(sheet, 'w:style')) {
      const id = style.attributes['w:styleId']
      const isParagraph = style.attributes['w:type'] === 'paragraph'
      if (isParagraph && valueOf(style, 'w:default') === '1') this.defaultStyle = id
      this.styles.set(id, {
        name: (valueOf(child(style, 'w:name')) ?? '').toLowerCase(),
        parent: valueOf(child(style, 'w:basedOn')),
        run: child(style, 'w:rPr'),
        paragraph: child(style, 'w:pPr')
      })
    }
    const fonts = descendants(this.part('theme/theme1.xml'), 'a:fontScheme')[0]
    for (const kind of ['major', 'minor']) {
      this.themeFonts[kind] = valueOf(child(child(fonts, `a:${kind}Font`), 'a:latin'), 'typeface')
    }
    this.readNumbering()
    for (const [file, tag] of [
      ['footnotes.xml', 'w:footnote'],
      ['endnotes.xml', 'w:endnote']
    ]) {
      for (const note of descendants(this.part(file), tag))
        this.noteTexts.set(`${tag}/${note.attributes['w:id']}`, note)
    }
  }

  private part(name: string): XmlElement | undefined {
    const bytes = this.parts[this.folder + name]
    return bytes && parseXml(strFromU8(bytes))
  }

  private readTargets(file: string): void {
    this.targets = new Map()
    for (const { attributes } of descendants(this.part(`_rels/${file}.rels`), 'Relationship'))
      this.targets.set(attributes.Id, attributes.Target)
  }

  private readNumbering(): void {
    const sheet = child(this.part('numbering.xml'), 'w:numbering')
    const orderedLevels = (node: XmlElement): Map<number, boolean> =>
      new Map(
        descendants(node, 'w:lvl').map((level) => {
          const format = valueOf(child(level, 'w:numFmt')) ?? 'decimal'
          return [Number(level.attributes['w:ilvl']), format !== 'bullet' && format !== 'none']
        })
      )
    const shared = new Map<string, Map<number, boolean>>()
    for (const item of elements(sheet).filter(({ name }) => name === 'w:abstractNum'))
      shared.set(item.attributes['w:abstractNumId'], orderedLevels(item))
    for (const item of elements(sheet).filter(({ name }) => name === 'w:num')) {
      const base = shared.get(valueOf(child(item, 'w:abstractNumId')) ?? '') ?? []
      this.numbering.set(item.attributes['w:numId'], new Map([...base, ...orderedLevels(item)]))
    }
  }

  private chain(id?: string): WordStyle[] {
    const found: WordStyle[] = []
    while (id && found.length < 30) {
      const style = this.styles.get(id)
      if (!style) break
      found.unshift(style)
      id = style.parent
    }
    return found
  }

  private applyRun(base: TextStyle, properties?: XmlElement): TextStyle {
    const style = { ...base }
    for (const item of elements(properties)) {
      switch (item.name) {
        case 'w:b':
          style.bold = isOn(item)
          break
        case 'w:i':
          style.italic = isOn(item)
          break
        case 'w:u':
          style.underline = isOn(item)
          break
        case 'w:strike':
        case 'w:dstrike':
          style.strike = isOn(item)
          break
        case 'w:vertAlign':
          style.position = { superscript: 'super', subscript: 'sub' }[
            valueOf(item) ?? ''
          ] as TextStyle['position']
          break
        case 'w:color':
          style.color = hex(valueOf(item))
          break
        case 'w:highlight':
          style.background = HIGHLIGHT[valueOf(item) ?? '']
          break
        case 'w:shd':
          style.background = hex(valueOf(item, 'w:fill')) ?? style.background
          break
        case 'w:sz':
          style.size = Number(valueOf(item)) / 2 || style.size
          break
        case 'w:rFonts': {
          const theme = item.attributes['w:asciiTheme']
          const themeFont = theme && this.themeFonts[theme.startsWith('major') ? 'major' : 'minor']
          style.font = themeFont || item.attributes['w:ascii'] || style.font
          break
        }
      }
    }
    return style
  }

  private format(properties: XmlElement | undefined, chain: WordStyle[]): ParagraphFormat {
    const format: ParagraphFormat = {}
    for (const source of [this.defaultParagraph, ...chain.map((s) => s.paragraph), properties]) {
      for (const item of elements(source)) {
        if (item.name === 'w:jc') format.align = ALIGN[valueOf(item) ?? ''] ?? ''
        else if (item.name === 'w:ind')
          format.indent =
            twips(item.attributes['w:left'] ?? item.attributes['w:start']) ?? format.indent
        else if (item.name === 'w:outlineLvl') format.outline = Number(valueOf(item))
        else if (item.name === 'w:pageBreakBefore') format.breakBefore = isOn(item)
        else if (item.name === 'w:numPr') {
          format.numbering = valueOf(child(item, 'w:numId')) ?? format.numbering
          format.level = Number(valueOf(child(item, 'w:ilvl')) ?? format.level ?? 0)
        }
      }
    }
    return format
  }

  private picture(node: XmlElement): Piece[] {
    const extent = descendants(node, 'wp:extent')[0]
    const width = Number(extent?.attributes.cx) / 9525 || undefined
    const alt = descendants(node, 'wp:docPr')[0]?.attributes.descr
    const ids = [
      ...descendants(node, 'a:blip').map(({ attributes }) => attributes['r:embed']),
      ...descendants(node, 'v:imagedata').map(({ attributes }) => attributes['r:id'])
    ]
    const pictures = ids.flatMap((id): Piece[] => {
      const target = this.targets.get(id ?? '') ?? ''
      const part = target.startsWith('/') ? target.slice(1) : this.folder + target
      const html = target && this.images.write(part, width, alt)
      return html ? [{ block: html }] : []
    })
    const boxes = descendants(node, 'w:txbxContent').slice(0, 1)
    return [...pictures, ...boxes.map((box) => ({ block: joinBlocks(this.blocks(box)) }))]
  }

  private note(kind: string, id: string, style: TextStyle): Piece[] {
    const text = this.noteTexts.get(`${kind}/${id}`)
    if (!text) return []
    const entry: Note = { mark: `${this.notes.length + 1}`, html: '' }
    this.notes.push(entry)
    entry.html = joinBlocks(this.blocks(text))
    return [{ text: entry.mark, style: { ...style, position: 'super' } }]
  }

  private run(run: XmlElement, base: TextStyle, href?: string): Piece[] {
    const properties = child(run, 'w:rPr')
    const named = this.chain(valueOf(child(properties, 'w:rStyle'))).reduce(
      (style, { run: own }) => this.applyRun(style, own),
      base
    )
    const style = this.applyRun(named, properties)
    const isCapital = elements(properties).some((item) => item.name === 'w:caps' && isOn(item))
    const isHidden = elements(properties).some((item) => item.name === 'w:vanish' && isOn(item))
    return elements(run).flatMap((item): Piece[] => {
      const field = this.fields[this.fields.length - 1]
      if (item.name === 'w:fldChar') {
        const type = item.attributes['w:fldCharType']
        if (type === 'begin') this.fields.push({ isResult: false, code: '' })
        else if (type === 'separate' && field) field.isResult = true
        else if (type === 'end') this.fields.pop()
        return []
      }
      if (item.name === 'w:instrText') {
        if (field) field.code += item.children.join('')
        return []
      }
      if (isHidden || (field && !field.isResult)) return []
      const link = href ?? this.fieldLink()
      switch (item.name) {
        case 'w:t': {
          const text = item.children.filter((part) => typeof part === 'string').join('')
          return [{ text: isCapital ? text.toUpperCase() : text, style, href: link }]
        }
        case 'w:tab':
          return [{ text: '\t', style, href: link }]
        case 'w:noBreakHyphen':
          return [{ text: '\u2011', style, href: link }]
        case 'w:br':
        case 'w:cr':
          if (item.attributes['w:type'] === 'page') return [{ block: PAGE_BREAK }]
          return [{ text: '\n', style, href: link }]
        case 'w:sym': {
          const code = parseInt(item.attributes['w:char'] ?? '', 16)
          // Symbol fonts use a private range that other fonts have nothing for.
          return code && code < 0xe000
            ? [{ text: String.fromCharCode(code), style, href: link }]
            : []
        }
        case 'w:drawing':
        case 'w:pict':
        case 'w:object':
          return this.picture(item)
        case 'mc:AlternateContent': {
          const choice = child(item, 'mc:Choice')
          const found = choice ? this.picture(choice) : []
          return found.length ? found : this.picture(child(item, 'mc:Fallback') ?? item)
        }
        case 'w:footnoteReference':
          return this.note('w:footnote', item.attributes['w:id'], style)
        case 'w:endnoteReference':
          return this.note('w:endnote', item.attributes['w:id'], style)
        default:
          return []
      }
    })
  }

  private fieldLink(): string | undefined {
    for (const { code } of this.fields) {
      const target = /^\s*HYPERLINK\s+"([^"]+)"/i.exec(code)
      if (target) return target[1]
    }
    return undefined
  }

  private pieces(node: XmlElement, base: TextStyle, href?: string): Piece[] {
    return elements(node).flatMap((item): Piece[] => {
      switch (item.name) {
        case 'w:r':
          return this.run(item, base, href)
        case 'w:hyperlink': {
          const anchor = item.attributes['w:anchor']
          const target = this.targets.get(item.attributes['r:id'] ?? '')
          return this.pieces(item, base, target ?? (anchor && `#${anchor}`))
        }
        // A text that was removed with the changes tracked.
        case 'w:del':
        case 'w:moveFrom':
        case 'w:pPr':
          return []
        case 'm:oMath':
        case 'm:oMathPara':
          return [
            {
              text: descendants(item, 'm:t')
                .flatMap((t) => t.children)
                .join(''),
              style: base
            }
          ]
        default:
          return this.pieces(item, base, href)
      }
    })
  }

  private paragraph(node: XmlElement): Block[] {
    const properties = child(node, 'w:pPr')
    const chain = this.chain(valueOf(child(properties, 'w:pStyle')) ?? this.defaultStyle)
    const format = this.format(properties, chain)
    const base = [this.defaultRun, ...chain.map(({ run }) => run)].reduce<TextStyle>(
      (style, run) => this.applyRun(style, run),
      {}
    )
    const heading = chain
      .map(({ name }) => /^heading ([1-9])$/.exec(name)?.[1])
      .filter(Boolean)
      .pop()
    const isTitle = chain.some(({ name }) => name === 'title')
    const outline = format.outline !== undefined && format.outline < 9 ? format.outline + 1 : 0
    const level = Number(heading) || (isTitle ? 1 : outline)
    const tag = level ? `h${Math.min(level, 6)}` : 'p'
    const levels = this.numbering.get(format.numbering ?? '')
    const isList = Boolean(levels) && format.numbering !== '0' && !level
    const html = writeParagraph(
      this.pieces(node, base),
      tag,
      format.align,
      isList ? 0 : format.indent
    )
    const blocks: Block[] = format.breakBefore ? [{ html: PAGE_BREAK }] : []
    if (!isList) return [...blocks, { html }]
    const depth = Math.min(format.level ?? 0, 8)
    const list = { level: depth, ordered: levels!.get(depth) ?? false, key: format.numbering! }
    return [...blocks, { list, html }]
  }

  private table(table: XmlElement): string {
    // A cell that goes on from the row above is counted in the first one.
    const above = new Map<number, Cell>()
    const rows = elements(table)
      .flatMap((item) => (item.name === 'w:sdt' ? elements(child(item, 'w:sdtContent')) : [item]))
      .filter(({ name }) => name === 'w:tr')
      .map((row) => {
        const isHeader = Boolean(child(child(row, 'w:trPr'), 'w:tblHeader'))
        let column = Number(valueOf(child(child(row, 'w:trPr'), 'w:gridBefore'))) || 0
        return descendantsCells(row).flatMap((cell): Cell[] => {
          const properties = child(cell, 'w:tcPr')
          const columns = Math.max(Number(valueOf(child(properties, 'w:gridSpan'))) || 1, 1)
          const merge = child(properties, 'w:vMerge')
          const at = column
          column += columns
          const first = above.get(at)
          if (merge && valueOf(merge) !== 'restart' && first) {
            first.rows += 1
            return []
          }
          const made: Cell = { html: joinBlocks(this.blocks(cell)), columns, rows: 1, isHeader }
          if (merge) above.set(at, made)
          else above.delete(at)
          return [made]
        })
      })
    return writeTable(rows)
  }

  private blocks(node: XmlElement | undefined): Block[] {
    return elements(node).flatMap((item): Block[] => {
      switch (item.name) {
        case 'w:p':
          return this.paragraph(item)
        case 'w:tbl':
          return [{ html: this.table(item) }]
        case 'w:sdt':
          return this.blocks(child(item, 'w:sdtContent'))
        case 'w:ins':
        case 'w:moveTo':
        case 'w:customXml':
          return this.blocks(item)
        default:
          return []
      }
    })
  }

  private page(body: XmlElement): ImportedPage {
    const section = child(body, 'w:sectPr') ?? descendants(body, 'w:sectPr')[0]
    const size = child(section, 'w:pgSz')?.attributes ?? {}
    const margins = child(section, 'w:pgMar')?.attributes ?? {}
    return {
      pageWidth: twips(size['w:w']),
      pageHeight: twips(size['w:h']),
      marginTop: twips(margins['w:top']),
      marginBottom: twips(margins['w:bottom']),
      marginLeft: twips(margins['w:left'] ?? margins['w:start']),
      marginRight: twips(margins['w:right'] ?? margins['w:end'])
    }
  }

  read(file: string): ImportedText {
    this.readTargets(file)
    const body = child(child(this.part(file), 'w:document'), 'w:body')
    if (!body) throw new Error('This file is not a Word document.')
    const html = joinBlocks(this.blocks(body))
    return { html: html + writeNotes(this.notes), images: this.images.list, page: this.page(body) }
  }
}

const descendantsCells = (row: XmlElement): XmlElement[] =>
  elements(row).flatMap((item) => {
    if (item.name === 'w:tc') return [item]
    return item.name === 'w:sdt' ? elements(child(item, 'w:sdtContent')) : []
  })

/** `imageFolder` is where the caller puts the pictures, with its last slash. */
export function readDocx(parts: Record<string, Uint8Array>, imageFolder: string): ImportedText {
  const links = parts['_rels/.rels'] ? parseXml(strFromU8(parts['_rels/.rels'])) : undefined
  const main = descendants(links, 'Relationship').find(({ attributes }) =>
    attributes.Type?.endsWith('/officeDocument')
  )
  const file = (main?.attributes.Target ?? 'word/document.xml').replace(/^\//, '')
  if (!parts[file]) throw new Error('This file is not a Word document.')
  const at = file.lastIndexOf('/') + 1
  const images = new Images(parts, imageFolder)
  return new DocxReader(parts, file.slice(0, at), images).read(file.slice(at))
}
