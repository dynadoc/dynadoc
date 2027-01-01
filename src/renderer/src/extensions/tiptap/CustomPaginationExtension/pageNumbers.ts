/**
 * Page numbers: what is set for a document, and what each page shows.
 *
 * A document has no page number until one is added. `looks` says where and how
 * a number is drawn, `starts` where the count starts again. Both apply in
 * order: for a page, the last one that covers it wins. So "from this page" is
 * one more entry, and the pages before it keep what they had.
 */
import { formatNumber, type NumberFormat } from '../CustomListStyleExtension/listLevels'

export type PageEdge = 'header' | 'footer'
/** Inside is the side of the binding: left on odd pages, right on even ones. */
export type PageNumberAlign = 'left' | 'center' | 'right' | 'inside' | 'outside'

/** Pages counted from 1. Without `to`, up to the end of the document. */
export type PageScope = { page: number; to?: number } | { section: string }

export interface PageNumberLook {
  align: PageNumberAlign
  /** An id of PAGE_NUMBER_FORMATS. */
  format: string
  /** `%` is the number and `$` the count of pages. Without it, that of the format. */
  text?: string
  font?: string
  /** In points. */
  size?: number
  color?: string
  bold?: boolean
  italic?: boolean
  /** The number of the heading of this level comes first: 2-1. */
  chapter?: { level: number; separator: string }
}

export interface LookRule {
  scope: PageScope
  edge: PageEdge
  /** null: no number on these pages. */
  look: PageNumberLook | null
}

export interface StartRule {
  scope: PageScope
  value: number
}

export interface PageNumbers {
  looks: LookRule[]
  starts: StartRule[]
}

/** What the layout says about a page. */
export interface PageInfo {
  /** Id of the section the page is in; the first one is FIRST_SECTION. */
  section: string
  /** For each heading level, the number of the chapter of the page. */
  chapters?: Record<number, number>
}

export interface PageLabel {
  value: number
  header: { look: PageNumberLook; text: string } | null
  footer: { look: PageNumberLook; text: string } | null
}

export const FIRST_SECTION = 'first'
export const NO_PAGE_NUMBERS: PageNumbers = { looks: [], starts: [] }
export const WHOLE_DOCUMENT: PageScope = { page: 1 }
export const MAX_START = 99999
export const CHAPTER_SEPARATORS = ['-', '.', ':', '–', '—']

// ── Formats ──────────────────────────────────────────────────────────────────

type Numeral =
  | NumberFormat
  | 'full-width'
  | 'stems'
  | 'branches'
  | 'legal'
  | 'aiueo'
  | 'iroha'
  | 'ordinal'
  | 'words'
  | 'ordinal-words'

export interface PageNumberFormat {
  id: string
  numeral: Numeral
  text: string
}

/** In the order of the list of WPS. */
export const PAGE_NUMBER_FORMATS: PageNumberFormat[] = [
  { id: 'decimal', numeral: 'decimal', text: '%' },
  { id: 'dash', numeral: 'decimal', text: '- % -' },
  { id: 'long-dash', numeral: 'decimal', text: '— % —' },
  { id: 'upper-roman', numeral: 'upper-roman', text: '%' },
  { id: 'lower-roman', numeral: 'lower-roman', text: '%' },
  { id: 'page', numeral: 'decimal', text: 'Page %' },
  { id: 'page-of', numeral: 'decimal', text: 'Page % of $' },
  { id: 'slash', numeral: 'decimal', text: '% / $' },
  { id: 'full-width', numeral: 'full-width', text: '%' },
  { id: 'circled', numeral: 'circled', text: '%' },
  { id: 'ideographic', numeral: 'ideographic', text: '%' },
  { id: 'upper-alpha', numeral: 'upper-alpha', text: '%' },
  { id: 'lower-alpha', numeral: 'lower-alpha', text: '%' },
  { id: 'stems', numeral: 'stems', text: '%' },
  { id: 'branches', numeral: 'branches', text: '%' },
  { id: 'legal', numeral: 'legal', text: '%' },
  { id: 'aiueo', numeral: 'aiueo', text: '%' },
  { id: 'iroha', numeral: 'iroha', text: '%' },
  { id: 'ordinal', numeral: 'ordinal', text: '%' },
  { id: 'words', numeral: 'words', text: '%' },
  { id: 'ordinal-words', numeral: 'ordinal-words', text: '%' }
]

export const formatOf = (id: string): PageNumberFormat =>
  PAGE_NUMBER_FORMATS.find((format) => format.id === id) ?? PAGE_NUMBER_FORMATS[0]

const SIGNS: Partial<Record<Numeral, string>> = {
  stems: '甲乙丙丁戊己庚辛壬癸',
  branches: '子丑寅卯辰巳午未申酉戌亥',
  aiueo:
    'アイウエオカキクケコサシスセソタチツテトナニヌネノハヒフヘホマミムメモヤユヨラリルレロワヲン',
  iroha:
    'イロハニホヘトチリヌルヲワカヨタレソツネナラムウヰノオクヤマケフコエテアサキユメミシヱヒモセス'
}
const LEGAL: Record<string, string> = { 一: '壱', 二: '弐', 三: '参', 十: '拾' }

const ONES = [
  '',
  'one',
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'nine',
  'ten',
  'eleven',
  'twelve',
  'thirteen',
  'fourteen',
  'fifteen',
  'sixteen',
  'seventeen',
  'eighteen',
  'nineteen'
]
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety']
const ORDINALS: Record<string, string> = {
  one: 'first',
  two: 'second',
  three: 'third',
  five: 'fifth',
  eight: 'eighth',
  nine: 'ninth',
  twelve: 'twelfth'
}

function words(value: number): string {
  if (value < 20) return ONES[value]
  if (value < 100) return [TENS[Math.floor(value / 10)], ONES[value % 10]].filter(Boolean).join('-')
  const [part, name] = value < 1000 ? [100, 'hundred'] : [1000, 'thousand']
  return [words(Math.floor(value / part)), name, words(value % part)].filter(Boolean).join(' ')
}

const ordinalWords = (value: number): string =>
  words(value).replace(/[a-z]+$/, (last) =>
    last in ORDINALS
      ? ORDINALS[last]
      : last.endsWith('y')
        ? `${last.slice(0, -1)}ieth`
        : `${last}th`
  )

function ordinal(value: number): string {
  const teen = value % 100 > 10 && value % 100 < 14
  return value + ((!teen && ['', 'st', 'nd', 'rd'][value % 10]) || 'th')
}

const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1)

/** A number the numeral cannot write is written in digits. */
export function writeNumber(value: number, numeral: Numeral): string {
  if (value < 1) return String(value)
  const signs = SIGNS[numeral]
  if (signs) return value <= signs.length ? signs[value - 1] : String(value)
  switch (numeral) {
    case 'full-width':
      return String(value).replace(/\d/g, (digit) =>
        String.fromCharCode(digit.charCodeAt(0) + 0xfee0)
      )
    case 'legal':
      return formatNumber(value, 'ideographic').replace(/[一二三十]/g, (sign) => LEGAL[sign])
    case 'ordinal':
      return ordinal(value)
    case 'words':
      return value > MAX_START ? String(value) : capital(words(value))
    case 'ordinal-words':
      return value > MAX_START ? String(value) : capital(ordinalWords(value))
    default:
      // The ones with signs are written above.
      return formatNumber(value, numeral as NumberFormat)
  }
}

/** The text of a number, as on a page. */
export function pageNumberText(
  look: PageNumberLook,
  value: number,
  total: number,
  chapter?: number
): string {
  const { numeral, text } = formatOf(look.format)
  const own = writeNumber(value, numeral)
  const number = look.chapter && chapter ? `${chapter}${look.chapter.separator}${own}` : own
  return (look.text ?? text).replace(/[%$]/g, (sign) => (sign === '%' ? number : String(total)))
}

/** "1, 2, 3 ..." or "Page 1", for a list of formats. */
export function formatExample({ numeral }: PageNumberFormat, own: string): string {
  const write = (value: number): string =>
    own.replace(/[%$]/g, (sign) => (sign === '%' ? writeNumber(value, numeral) : 'x'))
  return /[$\p{L}]/u.test(own) ? write(1) : `${[1, 2, 3].map(write).join(', ')} ...`
}

// ── What a page shows ────────────────────────────────────────────────────────

const covers = (scope: PageScope, page: number, info: PageInfo): boolean =>
  'section' in scope
    ? scope.section === info.section
    : page >= scope.page && page <= (scope.to ?? Infinity)

const firstPageOf = (scope: PageScope, pages: PageInfo[]): number =>
  'section' in scope ? pages.findIndex(({ section }) => section === scope.section) + 1 : scope.page

export function lookAt(
  { looks }: PageNumbers,
  edge: PageEdge,
  page: number,
  info: PageInfo
): PageNumberLook | null {
  return (
    looks.findLast((rule) => rule.edge === edge && covers(rule.scope, page, info))?.look ?? null
  )
}

/** The label of every page of the document. */
export function labelPages(numbers: PageNumbers, pages: PageInfo[]): PageLabel[] {
  const starts = new Map<number, number>()
  for (const { scope, value } of numbers.starts) starts.set(firstPageOf(scope, pages), value)

  let value = 0
  return pages.map((info, index) => {
    const page = index + 1
    value = starts.get(page) ?? value + 1
    const label = (edge: PageEdge): PageLabel['header'] => {
      const look = lookAt(numbers, edge, page, info)
      if (!look) return null
      const chapter = look.chapter && info.chapters?.[look.chapter.level]
      return { look, text: pageNumberText(look, value, pages.length, chapter) }
    }
    return { value, header: label('header'), footer: label('footer') }
  })
}

/** Where a number is drawn on a page: a binding side is turned into left or right. */
export function sideOf(align: PageNumberAlign, page: number): 'left' | 'center' | 'right' {
  if (align !== 'inside' && align !== 'outside') return align
  return (align === 'inside') === (page % 2 === 1) ? 'left' : 'right'
}

// ── Changes ──────────────────────────────────────────────────────────────────

/** The pages of `inner` all are in `outer`, whatever the layout. */
function isWithin(inner: PageScope, outer: PageScope): boolean {
  if ('section' in outer) return 'section' in inner && inner.section === outer.section
  if (outer.page === 1 && outer.to === undefined) return true
  if ('section' in inner) return false
  return inner.page >= outer.page && (inner.to ?? Infinity) <= (outer.to ?? Infinity)
}

/** Sets, or removes with null, the number at the top or the bottom of some pages. */
export function withLook(
  numbers: PageNumbers,
  scope: PageScope,
  edge: PageEdge,
  look: PageNumberLook | null
): PageNumbers {
  const looks = numbers.looks.filter((rule) => rule.edge !== edge || !isWithin(rule.scope, scope))
  const isNeeded = look !== null || looks.some((rule) => rule.edge === edge && rule.look)
  if (isNeeded) looks.push({ scope, edge, look })
  return { ...numbers, looks: looks.some((rule) => rule.look) ? looks : [] }
}

export function withoutNumbers(numbers: PageNumbers, scope: PageScope): PageNumbers {
  return withLook(withLook(numbers, scope, 'header', null), scope, 'footer', null)
}

/** Starts the count again with `value` at the first page of the scope; null: goes on. */
export function withStart(
  numbers: PageNumbers,
  scope: PageScope,
  value: number | null,
  pages: PageInfo[]
): PageNumbers {
  const first = firstPageOf(scope, pages)
  const isWhole = 'page' in scope && scope.page === 1
  const starts = numbers.starts.filter(
    (rule) => !isWhole && firstPageOf(rule.scope, pages) !== first
  )
  if (value !== null) starts.push({ scope: 'page' in scope ? { page: first } : scope, value })
  return { ...numbers, starts }
}

/** The number a page starts the count with, if it does. */
export const startAt = (
  { starts }: PageNumbers,
  page: number,
  pages: PageInfo[]
): number | undefined => starts.findLast(({ scope }) => firstPageOf(scope, pages) === page)?.value

// ── Reading what a file holds ────────────────────────────────────────────────

const ALIGNS: PageNumberAlign[] = ['left', 'center', 'right', 'inside', 'outside']
const whole = (value: unknown, min: number, max: number): number | undefined =>
  Number.isInteger(value) && (value as number) >= min && (value as number) <= max
    ? (value as number)
    : undefined
const text = (value: unknown, max: number): string | undefined =>
  typeof value === 'string' && value ? value.slice(0, max) : undefined
/** A name or a colour, which goes in a style: no way out of the property. */
const styleText = (value: unknown): string | undefined =>
  typeof value === 'string' && /^[^;{}<>\\]{1,120}$/.test(value) ? value : undefined
const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' ? (value as Record<string, unknown>) : {}

function readScope(value: unknown): PageScope | null {
  const { page, to, section } = record(value)
  const name = text(section, 64)
  if (name) return { section: name }
  const from = whole(page, 1, MAX_START)
  if (!from) return null
  const last = whole(to, from, MAX_START)
  return last ? { page: from, to: last } : { page: from }
}

function readLook(value: unknown): PageNumberLook | null {
  const data = record(value)
  const { level, separator } = record(data.chapter)
  const look: PageNumberLook = {
    align: ALIGNS.find((align) => align === data.align) ?? 'center',
    format: formatOf(String(data.format)).id,
    text: text(data.text, 80),
    font: styleText(data.font),
    size:
      typeof data.size === 'number' && data.size >= 4 && data.size <= 96 ? data.size : undefined,
    color: styleText(data.color),
    bold: data.bold === true || undefined,
    italic: data.italic === true || undefined,
    chapter: whole(level, 1, 6)
      ? { level: level as number, separator: text(separator, 2) ?? '-' }
      : undefined
  }
  return JSON.parse(JSON.stringify(look))
}

/** `value` as page numbers, with what is not understood left out. */
export function readPageNumbers(value: unknown): PageNumbers {
  const { looks, starts } = record(value)
  return {
    looks: (Array.isArray(looks) ? looks : []).slice(0, 500).flatMap((entry) => {
      const { scope, edge, look } = record(entry)
      const read = readScope(scope)
      if (!read || (edge !== 'header' && edge !== 'footer')) return []
      return [{ scope: read, edge, look: look ? readLook(look) : null } as LookRule]
    }),
    starts: (Array.isArray(starts) ? starts : []).slice(0, 500).flatMap((entry) => {
      const { scope, value: start } = record(entry)
      const read = readScope(scope)
      const number = whole(start, 0, MAX_START)
      return read && number !== undefined ? [{ scope: read, value: number }] : []
    })
  }
}

type SideTexts = Partial<
  Record<'headerLeft' | 'headerRight' | 'footerLeft' | 'footerRight', string>
>

/**
 * The page settings of a document, with its page numbers.
 *
 * Every older document has "{page}" at the top right, which nobody asked for:
 * it goes. "Page {page}" came from the menu, and becomes a page number.
 */
export function upgradePageSettings<T extends SideTexts & { pageNumbers?: unknown }>(
  settings: T
): T & { pageNumbers: PageNumbers } {
  if (settings.pageNumbers) {
    return { ...settings, pageNumbers: readPageNumbers(settings.pageNumbers) }
  }
  const next = { ...settings, pageNumbers: NO_PAGE_NUMBERS }
  for (const [side, edge, align] of [
    ['headerLeft', 'header', 'left'],
    ['headerRight', 'header', 'right'],
    ['footerLeft', 'footer', 'left'],
    ['footerRight', 'footer', 'right']
  ] as const) {
    const old = String(settings[side] ?? '').trim()
    if (old === '{page}' || old === 'Page {page}') next[side] = '' as T[typeof side]
    if (old === 'Page {page}') {
      next.pageNumbers = withLook(next.pageNumbers, WHOLE_DOCUMENT, edge, { align, format: 'page' })
    }
  }
  return next
}
