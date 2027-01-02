/**
 * The headers and footers of a document: which page has which one. Nothing here
 * touches the DOM or an editor, so a smoke test checks it without the app.
 *
 * A section has up to three of each: for its first page, for even pages, and for
 * the others. One it does not have is that of the section before ("Link to
 * Previous" in an office suite). They are kept in the settings of the document.
 */
import type { LineEnd } from '../CustomShapeExtension/geometry/catalogue'
import type { JSONContent } from '@tiptap/core'
import { FIRST_SECTION, type PageEdge, type PageInfo } from './pageNumbers'

export type EdgeKind = 'default' | 'first' | 'even'

/** A text box, a shape or a picture. In pixels, from the top left corner of the page. */
export interface EdgeObject {
  id: string
  x: number
  y: number
  width: number
  height: number
  /** In degrees. */
  angle?: number
  /** The outline of the object; a picture is cut by it. */
  shape: string
  /** The ends of a connector. */
  start?: LineEnd
  end?: LineEnd
  fill?: string
  stroke?: string
  strokeWidth?: number
  opacity?: number
  text?: JSONContent
  picture?: string
  /** Over the text of the page. Else the text is over it. */
  isInFront?: boolean
}

export interface EdgeLine {
  style: 'solid' | 'dashed' | 'dotted' | 'double' | 'thick-thin' | 'thin-thick'
  width: number
  color?: string
}

export interface EdgePart {
  content?: JSONContent
  objects?: EdgeObject[]
  /** Between the header or the footer and the text. */
  line?: EdgeLine
}

export interface HeadersFooters {
  isFirstDifferent?: boolean
  isEvenDifferent?: boolean
  /** From the top of the page to the header, and from the footer to the bottom, in pixels. */
  headerTop?: number
  footerBottom?: number
  parts: Record<string, EdgePart>
}

export const NO_HEADERS_FOOTERS: HeadersFooters = { parts: {} }

/** Half an inch, as in Word. */
export const DEFAULT_DISTANCE = 48

export const partKey = (section: string, edge: PageEdge, kind: EdgeKind): string =>
  `${section}/${edge}/${kind}`

/** The sections in the order of the pages. */
export const sectionsOf = (pages: PageInfo[]): string[] => [
  ...new Set(pages.length ? pages.map(({ section }) => section) : [FIRST_SECTION])
]

export function kindOf(settings: HeadersFooters, page: number, pages: PageInfo[]): EdgeKind {
  const isFirst = page === 1 || pages[page - 1]?.section !== pages[page - 2]?.section
  if (settings.isFirstDifferent && isFirst) return 'first'
  return settings.isEvenDifferent && page % 2 === 0 ? 'even' : 'default'
}

export interface FoundPart {
  /** Where a change of this page goes. */
  key: string
  kind: EdgeKind
  section: string
  part: EdgePart | null
  /** It is the one of a section before. */
  isLinked: boolean
}

/** The header or the footer of a page, its own or that of a section before. */
export function partOf(
  settings: HeadersFooters,
  edge: PageEdge,
  page: number,
  pages: PageInfo[]
): FoundPart {
  const kind = kindOf(settings, page, pages)
  const section = pages[page - 1]?.section ?? FIRST_SECTION
  const sections = sectionsOf(pages)
  const own = Math.max(0, sections.indexOf(section))
  for (let i = own; i >= 0; i--) {
    const key = partKey(sections[i], edge, kind)
    const part = settings.parts[key]
    // A change of a linked one changes the one it is linked to.
    if (part) return { key, kind, section, part, isLinked: i < own }
  }
  return { key: partKey(sections[0], edge, kind), kind, section, part: null, isLinked: own > 0 }
}

const isEmptyText = (content?: JSONContent): boolean =>
  !content?.content?.some(
    (block) => block.type !== 'paragraph' || block.content?.length || block.attrs?.textAlign
  )

export const isEmptyPart = (part?: EdgePart | null): boolean =>
  !part || (isEmptyText(part.content) && !part.objects?.length && !part.line)

export const hasHeadersFooters = ({ parts }: HeadersFooters): boolean =>
  Object.values(parts).some((part) => !isEmptyPart(part))

/** Changes one part. An empty one stays: the section has it, and it is not linked. */
export const withPart = (
  settings: HeadersFooters,
  key: string,
  patch: Partial<EdgePart>
): HeadersFooters => ({
  ...settings,
  parts: { ...settings.parts, [key]: { ...settings.parts[key], ...patch } }
})

/** Removes the headers or the footers, or both, of every page. */
export const withoutEdge = (settings: HeadersFooters, edge?: PageEdge): HeadersFooters => ({
  ...settings,
  parts: edge
    ? Object.fromEntries(
        Object.entries(settings.parts).filter(([key]) => key.split('/').at(-2) !== edge)
      )
    : {}
})

/**
 * Links the header or footer of a page to that of the section before, or gives
 * its section a copy of its own.
 */
export function withLink(
  settings: HeadersFooters,
  edge: PageEdge,
  page: number,
  pages: PageInfo[],
  isLinked: boolean
): HeadersFooters {
  const found = partOf(settings, edge, page, pages)
  const key = partKey(found.section, edge, found.kind)
  if (found.section === sectionsOf(pages)[0] || found.isLinked === isLinked) return settings
  const parts = { ...settings.parts }
  if (isLinked) delete parts[key]
  else parts[key] = structuredClone(found.part ?? {})
  return { ...settings, parts }
}

// ── Reading ──────────────────────────────────────────────────────────────────

const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value)

const COLOR = /^(#[0-9a-f]{3,8}|rgba?\([\d\s.,%/]+\)|transparent)$/i
const PICTURE = /^(data:image\/(png|jpe?g|gif|webp|bmp|svg\+xml);|blob:|https?:|asset:|file:)/i
const LINES = ['solid', 'dashed', 'dotted', 'double', 'thick-thin', 'thin-thick']
const LIMIT = 20000

const numberOr = (value: unknown, other: number): number =>
  typeof value === 'number' && Number.isFinite(value)
    ? Math.min(LIMIT, Math.max(-LIMIT, value))
    : other
const colorOf = (value: unknown): string | undefined =>
  typeof value === 'string' && COLOR.test(value) ? value : undefined

function readObject(value: unknown): EdgeObject | null {
  if (!isRecord(value) || typeof value.id !== 'string') return null
  return {
    id: value.id,
    x: numberOr(value.x, 0),
    y: numberOr(value.y, 0),
    width: Math.max(1, numberOr(value.width, 100)),
    height: Math.max(1, numberOr(value.height, 50)),
    angle: numberOr(value.angle, 0) || undefined,
    shape: typeof value.shape === 'string' ? value.shape : 'rectangle',
    fill: colorOf(value.fill),
    stroke: colorOf(value.stroke),
    strokeWidth: Math.max(0, numberOr(value.strokeWidth, 1)),
    opacity:
      value.opacity === undefined
        ? undefined
        : Math.min(1, Math.max(0, numberOr(value.opacity, 1))),
    text: isRecord(value.text) ? (value.text as JSONContent) : undefined,
    picture:
      typeof value.picture === 'string' && PICTURE.test(value.picture) ? value.picture : undefined,
    isInFront: value.isInFront === true || undefined
  }
}

/** Reads what a document or another person's editor gives. Anything else is left out. */
export function readHeadersFooters(value: unknown): HeadersFooters {
  if (!isRecord(value) || !isRecord(value.parts)) return NO_HEADERS_FOOTERS
  const parts: Record<string, EdgePart> = {}
  for (const [key, part] of Object.entries(value.parts)) {
    if (!/\/(header|footer)\/(default|first|even)$/.test(key) || !isRecord(part)) continue
    const line = isRecord(part.line) && LINES.includes(String(part.line.style)) ? part.line : null
    parts[key] = {
      ...(isRecord(part.content) ? { content: part.content as JSONContent } : {}),
      ...(Array.isArray(part.objects)
        ? { objects: part.objects.map(readObject).filter((object) => object !== null) }
        : {}),
      ...(line
        ? {
            line: {
              style: line.style as EdgeLine['style'],
              width: Math.min(12, Math.max(0.5, numberOr(line.width, 1))),
              color: colorOf(line.color)
            }
          }
        : {})
    }
  }
  return {
    ...(value.isFirstDifferent === true ? { isFirstDifferent: true } : {}),
    ...(value.isEvenDifferent === true ? { isEvenDifferent: true } : {}),
    ...(typeof value.headerTop === 'number'
      ? { headerTop: Math.max(0, numberOr(value.headerTop, DEFAULT_DISTANCE)) }
      : {}),
    ...(typeof value.footerBottom === 'number'
      ? { footerBottom: Math.max(0, numberOr(value.footerBottom, DEFAULT_DISTANCE)) }
      : {}),
    parts
  }
}

// ── Older documents ──────────────────────────────────────────────────────────

interface SideTexts {
  headerLeft?: string
  headerRight?: string
  footerLeft?: string
  footerRight?: string
}

const ENTITIES: Record<string, string> = {
  '&nbsp;': ' ',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&amp;': '&'
}

/** What a tag or a text of a piece of HTML gives to its words. */
function wordsOf(piece: string): string {
  if (/^<[/a-z!]/i.test(piece)) {
    return /^<(?:br|\/p|\/div|\/h[1-6]|\/li)\b/i.test(piece) ? '\n' : ''
  }
  return piece.replace(/&(?:nbsp|lt|gt|quot|#39|amp);/g, (entity) => ENTITIES[entity])
}

/**
 * The words of a piece of HTML, one line for each block. Each piece is read
 * once, so what is left of a tag never becomes another one.
 */
const linesOf = (html: string): string[] =>
  (html.match(/<[/a-z!][^>]*>|[^<]+|</gi) ?? [])
    .map(wordsOf)
    .join('')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)

/**
 * Headers and footers were two texts, on the left and on the right. They become
 * lines of a header of today, aligned to the same side.
 */
export function upgradeSideTexts<T extends SideTexts & { headersFooters?: unknown }>(
  settings: T
): T {
  if (settings.headersFooters) return settings
  const parts: Record<string, EdgePart> = {}
  for (const edge of ['header', 'footer'] as const) {
    const paragraphs = (['Left', 'Right'] as const).flatMap((side) =>
      linesOf(settings[`${edge}${side}`] ?? '').map((text) => ({
        type: 'paragraph',
        ...(side === 'Right' ? { attrs: { textAlign: 'right' } } : {}),
        content: [{ type: 'text', text }]
      }))
    )
    if (!paragraphs.length) continue
    parts[partKey(FIRST_SECTION, edge, 'default')] = {
      content: { type: 'doc', content: paragraphs }
    }
  }
  if (!Object.keys(parts).length) return settings
  return {
    ...settings,
    headerLeft: '',
    headerRight: '',
    footerLeft: '',
    footerRight: '',
    headersFooters: { parts }
  }
}
