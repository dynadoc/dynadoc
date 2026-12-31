/**
 * Page numbers in an exported Word file, as fields: Word counts the pages again
 * when the text changes. The converter gets the text only, and knows nothing of them.
 *
 * A Word file made from HTML has one section. So it has the number of the first
 * page, when that one is different, and the number of the pages after it.
 */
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

type HeaderType = 'first' | 'default' | 'even'

const EDGES: PageEdge[] = ['header', 'footer']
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

const escape = (text: string): string =>
  text.replace(/[&<>"]/g, (sign) => `&#${sign.charCodeAt(0)};`)

function runStyle({ font, size, color, bold, italic }: PageNumberLook): string {
  const name = font?.split(',')[0].replace(/["']/g, '').trim()
  const hex = /^#([0-9a-f]{6})$/i.exec(color ?? '')?.[1]
  return [
    name && `<w:rFonts w:ascii="${escape(name)}" w:hAnsi="${escape(name)}"/>`,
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
    `<w:r>${style}<w:t xml:space="preserve">${escape(text)}</w:t></w:r>`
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

export async function addPageNumbersToDocx(
  file: Uint8Array,
  numbers: PageNumbers,
  pages: PageInfo[]
): Promise<Uint8Array> {
  if (!numbers.looks.some(({ look }) => look)) return file

  const info = (page: number): PageInfo => pages[page - 1] ?? { section: FIRST_SECTION }
  const usual = Math.min(2, Math.max(1, pages.length))
  const looks = EDGES.map((edge) => ({
    edge,
    first: lookAt(numbers, edge, 1, info(1)),
    other: lookAt(numbers, edge, usual, info(usual))
  }))
  const hasFirst = looks.some(({ first, other }) => JSON.stringify(first) !== JSON.stringify(other))
  const hasEven = looks.some(({ other }) => isMirrored(other))

  const { default: JSZip } = await import('jszip')
  const zip = await JSZip.loadAsync(file)
  const read = async (name: string): Promise<string> =>
    (await zip.file(name)?.async('string')) ?? ''
  let body = await read('word/document.xml')
  let types = await read('[Content_Types].xml')
  let relations = await read('word/_rels/document.xml.rels')
  if (!body || !types || !relations) return file

  const addPart = (name: string, kind: string, xml: string): string => {
    const id = `rIdPageNumber${name.replace(/\W/g, '')}`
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
  const references = looks
    .filter(({ first, other }) => first || other)
    .flatMap(({ edge, first, other }) => {
      const variants: [HeaderType, PageNumberLook | null, number][] = [['default', other, 1]]
      if (hasFirst) variants.push(['first', first, 1])
      if (hasEven) variants.push(['even', other, 2])
      return variants.map(([type, look, page]) => {
        const tag = edge === 'header' ? 'w:hdr' : 'w:ftr'
        const id = addPart(
          `page-number-${edge}-${type}.xml`,
          edge,
          `<${tag} xmlns:w="${MAIN}">${paragraph(look, page)}</${tag}>`
        )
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
  for (const { edge, first, other } of looks) {
    if (first || other) {
      section = section.replace(new RegExp(`<w:${edge}Reference[^>]*/>`, 'g'), '')
    }
  }
  section = section.replace(/^<w:sectPr[^>]*>/, (tag) => tag + references.join(''))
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
