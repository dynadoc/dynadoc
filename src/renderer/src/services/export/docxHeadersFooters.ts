/**
 * The headers, footers and page numbers of an exported Word file. The numbers are
 * fields: Word counts the pages again when the text changes. The converter gets
 * the text only, and knows nothing of them.
 *
 * A Word file made from HTML has one section. So it has what is on the first page,
 * when that one is different, and what is on the pages after it.
 */
import {
  hasHeadersFooters,
  isEmptyPart,
  NO_HEADERS_FOOTERS,
  partKey,
  sectionsOf,
  type EdgePart,
  type HeadersFooters
} from '../../extensions/tiptap/CustomPaginationExtension/headersFooters'
import {
  FIRST_SECTION,
  formatOf,
  lookAt,
  sideOf,
  startAt,
  type PageEdge,
  type PageInfo,
  type PageNumberLook,
  type PageNumbers
} from '../../extensions/tiptap/CustomPaginationExtension/pageNumbers'
import { EDGE_NAMESPACES, edgeXml, escapeXml } from './docxEdges'

type HeaderType = 'first' | 'default' | 'even'

export interface WordEdges {
  settings: HeadersFooters
  /** From the edges of the page, in pixels. */
  distances: Record<PageEdge, number>
}

const EDGES: PageEdge[] = ['header', 'footer']
const TWIPS_PER_PIXEL = 15
const TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml'
const RELATION = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const MAIN = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'

/** What Word calls the numerals. */
const WORD_FORMATS: Record<string, string> = {
  'upper-roman': 'upperRoman',
  'lower-roman': 'lowerRoman',
  'full-width': 'decimalFullWidth',
  circled: 'decimalEnclosedCircle',
  ideographic: 'japaneseCounting',
  'upper-alpha': 'upperLetter',
  'lower-alpha': 'lowerLetter',
  stems: 'ideographTraditional',
  branches: 'ideographZodiac',
  legal: 'japaneseLegal',
  aiueo: 'aiueoFullWidth',
  iroha: 'irohaFullWidth',
  ordinal: 'ordinal',
  words: 'cardinalText',
  'ordinal-words': 'ordinalText'
}

function runStyle({ font, size, color, bold, italic }: PageNumberLook): string {
  const name = font?.split(',')[0].replace(/["']/g, '').trim()
  const hex = /^#([0-9a-f]{6})$/i.exec(color ?? '')?.[1]
  return [
    name && `<w:rFonts w:ascii="${escapeXml(name)}" w:hAnsi="${escapeXml(name)}"/>`,
    bold && '<w:b/>',
    italic && '<w:i/>',
    hex && `<w:color w:val="${hex.toUpperCase()}"/>`,
    `<w:sz w:val="${Math.round((size ?? 10.5) * 2)}"/>`
  ]
    .filter(Boolean)
    .join('')
}

function paragraph(look: PageNumberLook | null, page: number): string {
  if (!look) return '<w:p/>'
  const style = `<w:rPr>${runStyle(look)}</w:rPr>`
  const run = (text: string): string =>
    `<w:r>${style}<w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r>`
  const field = (name: string): string =>
    `<w:fldSimple w:instr=" ${name} ">${run('1')}</w:fldSimple>`
  const runs = (look.text ?? formatOf(look.format).text)
    .split(/([%$])/)
    .filter(Boolean)
    .map((part) => (part === '%' ? field('PAGE') : part === '$' ? field('NUMPAGES') : run(part)))
  return `<w:p><w:pPr><w:jc w:val="${sideOf(look.align, page)}"/></w:pPr>${runs.join('')}</w:p>`
}

const isMirrored = (look: PageNumberLook | null): boolean =>
  look?.align === 'inside' || look?.align === 'outside'

/** Elements of the settings that come after w:evenAndOddHeaders. */
const LATER_SETTINGS =
  /<w:(?:bookFold|drawingGrid|doNot|noPunctuation|characterSpacing|printTwo|strictFirst|noLineBreaks|savePreview|hdrShape|footnotePr|endnotePr|compat|docVars|rsids|themeFontLang|clrScheme|shapeDefaults|decimalSymbol|listSeparator)|<m:mathPr|<\/w:settings>/

export async function addHeadersFootersToDocx(
  file: Uint8Array,
  numbers: PageNumbers,
  pages: PageInfo[],
  { settings, distances }: Partial<WordEdges> = {}
): Promise<Uint8Array> {
  const edgesOf = settings ?? NO_HEADERS_FOOTERS
  if (!numbers.looks.some(({ look }) => look) && !hasHeadersFooters(edgesOf)) return file

  const info = (page: number): PageInfo => pages[page - 1] ?? { section: FIRST_SECTION }
  const usual = Math.min(2, Math.max(1, pages.length))
  const [section1] = sectionsOf(pages)
  const partFor = (edge: PageEdge, type: HeaderType): EdgePart | null => {
    const isOwn =
      type === 'first' ? edgesOf.isFirstDifferent : type === 'even' ? edgesOf.isEvenDifferent : true
    const part = edgesOf.parts[partKey(section1, edge, isOwn ? type : 'default')]
    return isEmptyPart(part) ? null : part
  }
  const looks = EDGES.map((edge) => {
    const first = lookAt(numbers, edge, 1, info(1))
    const other = lookAt(numbers, edge, usual, info(usual))
    const types: HeaderType[] = ['default', 'first', 'even']
    return { edge, first, other, isUsed: !!first || !!other || types.some((t) => partFor(edge, t)) }
  })
  const hasFirst =
    (!!edgesOf.isFirstDifferent && hasHeadersFooters(edgesOf)) ||
    looks.some(({ first, other }) => JSON.stringify(first) !== JSON.stringify(other))
  const hasEven =
    (!!edgesOf.isEvenDifferent && hasHeadersFooters(edgesOf)) ||
    looks.some(({ other }) => isMirrored(other))

  const { default: JSZip } = await import('jszip')
  const zip = await JSZip.loadAsync(file)
  const read = async (name: string): Promise<string> =>
    (await zip.file(name)?.async('string')) ?? ''
  let body = await read('word/document.xml')
  let types = await read('[Content_Types].xml')
  let relations = await read('word/_rels/document.xml.rels')
  if (!body || !types || !relations) return file

  const addPart = (name: string, kind: string, xml: string): string => {
    const id = `rIdDynadoc${name.replace(/\W/g, '')}`
    zip.file(`word/${name}`, `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>${xml}`)
    types = types.replace(
      '</Types>',
      `<Override PartName="/word/${name}" ContentType="${TYPE}.${kind}+xml"/></Types>`
    )
    relations = relations.replace(
      '</Relationships>',
      `<Relationship Id="${id}" Type="${RELATION}/${kind}" Target="${name}"/></Relationships>`
    )
    return id
  }

  // ── The headers and footers ──
  let pictures = 0
  let objects = 9001
  const draw = (
    edge: PageEdge,
    name: string,
    part: EdgePart | null,
    look: PageNumberLook | null,
    page: number
  ): string => {
    let own = ''
    const text = part
      ? edgeXml(part, edge, objects, (bytes, extension) => {
          const id = `rId${++pictures}`
          const target = `media/edge-${pictures}.${extension}`
          zip.file(`word/${target}`, bytes)
          own += `<Relationship Id="${id}" Type="${RELATION}/image" Target="${target}"/>`
          if (!new RegExp(`Extension="${extension}"`, 'i').test(types)) {
            types = types.replace(
              /<Types[^>]*>/,
              (tag) => `${tag}<Default Extension="${extension}" ContentType="image/${extension}"/>`
            )
          }
          return id
        })
      : ''
    objects += part?.objects?.length ?? 0
    if (own) {
      zip.file(
        `word/_rels/${name}.rels`,
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${own}</Relationships>`
      )
    }
    if (!look && text) return text
    // The number is at the side of the edge of the page, and the line at that of the text.
    const number = paragraph(look, page)
    return edge === 'header' ? number + text : text + number
  }
  const references = looks
    .filter(({ isUsed }) => isUsed)
    .flatMap(({ edge, first, other }) => {
      const variants: [HeaderType, PageNumberLook | null, number][] = [['default', other, 1]]
      if (hasFirst) variants.push(['first', first, 1])
      if (hasEven) variants.push(['even', other, 2])
      return variants.map(([type, look, page]) => {
        const tag = edge === 'header' ? 'w:hdr' : 'w:ftr'
        const name = `${edge}-${type}.xml`
        const xml = draw(edge, name, partFor(edge, type), look, page)
        const id = addPart(name, edge, `<${tag} ${EDGE_NAMESPACES}>${xml}</${tag}>`)
        return `<w:${edge}Reference xmlns:r="${RELATION}" w:type="${type}" r:id="${id}"/>`
      })
    })

  // ── The section, which keeps the order Word wants ──
  const start = startAt(numbers, 1, pages)
  const format = looks
    .flatMap(({ other, first }) => [other, first])
    .map((look) => look && WORD_FORMATS[look.format])
    .find(Boolean)
  const count = [format && ` w:fmt="${format}"`, start !== undefined && ` w:start="${start}"`]
    .filter(Boolean)
    .join('')

  if (!/<w:sectPr[\s>/]/.test(body)) body = body.replace('</w:body>', '<w:sectPr/></w:body>')
  const at = body.lastIndexOf('<w:sectPr')
  let section = body.slice(at).replace(/^<w:sectPr([^>]*)\/>/, '<w:sectPr$1></w:sectPr>')
  const end = section.indexOf('</w:sectPr>')
  const after = section.slice(end)
  section = section.slice(0, end)
  for (const { edge, isUsed } of looks) {
    if (isUsed) {
      section = section.replace(new RegExp(`<w:${edge}Reference[^>]*/>`, 'g'), '')
    }
  }
  section = section.replace(/^<w:sectPr[^>]*>/, (tag) => tag + references.join(''))
  if (distances && hasHeadersFooters(edgesOf)) {
    section = section.replace(/<w:pgMar\b[^>]*>/, (tag) =>
      EDGES.reduce(
        (margins, edge) =>
          margins.replace(
            new RegExp(` w:${edge}="[^"]*"|(?=\\s*/?>)`),
            ` w:${edge}="${Math.round(distances[edge] * TWIPS_PER_PIXEL)}"`
          ),
        tag
      )
    )
  }
  if (count) {
    section = section.replace(/<w:pgNumType[^>]*\/>/g, '')
    const next = section.search(
      /<w:(?:cols|formProt|vAlign|noEndnote|titlePg|textDirection|bidi|rtlGutter|docGrid|printerSettings)\b/
    )
    const place = next < 0 ? section.length : next
    section = `${section.slice(0, place)}<w:pgNumType${count}/>${section.slice(place)}`
  }
  if (hasFirst && !section.includes('<w:titlePg')) {
    const next = section.search(/<w:(?:textDirection|bidi|rtlGutter|docGrid|printerSettings)\b/)
    const place = next < 0 ? section.length : next
    section = `${section.slice(0, place)}<w:titlePg/>${section.slice(place)}`
  }
  zip.file('word/document.xml', body.slice(0, at) + section + after)

  if (hasEven) {
    const settings = await read('word/settings.xml')
    if (!settings) {
      addPart(
        'settings.xml',
        'settings',
        `<w:settings xmlns:w="${MAIN}"><w:evenAndOddHeaders/></w:settings>`
      )
    } else if (!settings.includes('<w:evenAndOddHeaders')) {
      zip.file(
        'word/settings.xml',
        settings.replace(LATER_SETTINGS, (tag) => `<w:evenAndOddHeaders/>${tag}`)
      )
    }
  }

  zip.file('[Content_Types].xml', types)
  zip.file('word/_rels/document.xml.rels', relations)
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' })
}
