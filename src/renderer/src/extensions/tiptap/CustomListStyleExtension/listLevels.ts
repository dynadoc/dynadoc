/**
 * What the levels of a list look like: the number or the bullet, and its place.
 *
 * A list has up to nine levels, as in Word and WPS. The outermost list keeps a
 * definition per level in its `levels` attribute, so every sub-list of the same
 * level looks alike. A level without a definition uses the default ones below.
 */
import type { Node as PMNode } from '@tiptap/pm/model'

/** The attributes of a node, which ProseMirror does not type either. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type NodeAttrs = Record<string, any>

export const MAX_LEVELS = 9

/** The default step between two levels, in points: 0.74 cm. */
export const LEVEL_STEP = 21

export type ListKind = 'orderedList' | 'bulletList' | 'taskList'

export type NumberFormat =
  | 'decimal'
  | 'decimal-leading-zero'
  | 'upper-alpha'
  | 'lower-alpha'
  | 'upper-roman'
  | 'lower-roman'
  | 'circled'
  | 'ideographic'
  | 'none'

export interface MarkerFont {
  family?: string
  size?: string
  color?: string
  bold?: boolean
  italic?: boolean
}

export interface LevelStyle {
  /** For numbers only. */
  format?: NumberFormat
  /** `%1.%2.` for a number, where `%2` is the number of level 2. The sign for a bullet. */
  text: string
  /** The first number of each list of this level. */
  start?: number
  align?: 'left' | 'center' | 'right'
  /** Where the number is and where the text is, in points from the margin. */
  at?: number
  indent?: number
  follow?: 'tab' | 'space' | 'nothing'
  /** False: goes on counting under the next item of the level above. */
  restart?: boolean
  /** The numbers of the levels above are written 1, 2, 3 whatever their format. */
  legal?: boolean
  font?: MarkerFont
}

/** A level can hold both, since one level can mix numbered and bulleted lists. */
export interface LevelDefinition {
  number?: LevelStyle
  bullet?: LevelStyle
}

export type ListLevels = (LevelDefinition | null)[]

export const isListName = (name: string): name is ListKind =>
  name === 'orderedList' || name === 'bulletList' || name === 'taskList'

export const isList = (node: PMNode): boolean => isListName(node.type.name)

// ── Numbers as text ──────────────────────────────────────────────────────────

const ROMAN: [number, string][] = [
  [1000, 'M'],
  [900, 'CM'],
  [500, 'D'],
  [400, 'CD'],
  [100, 'C'],
  [90, 'XC'],
  [50, 'L'],
  [40, 'XL'],
  [10, 'X'],
  [9, 'IX'],
  [5, 'V'],
  [4, 'IV'],
  [1, 'I']
]

function roman(value: number): string {
  let rest = value
  let text = ''
  for (const [amount, sign] of ROMAN) {
    while (rest >= amount) {
      text += sign
      rest -= amount
    }
  }
  return text
}

/** A to Z, then AA, BB… as Word and WPS count, not AA, AB… */
function alpha(value: number): string {
  const letter = String.fromCharCode(65 + ((value - 1) % 26))
  return letter.repeat(Math.min(10, Math.ceil(value / 26)))
}

function circled(value: number): string {
  if (value <= 20) return String.fromCharCode(0x2460 + value - 1)
  if (value <= 35) return String.fromCharCode(0x3251 + value - 21)
  return String.fromCharCode(0x32b1 + value - 36)
}

function ideographic(value: number): string {
  const digits = '〇一二三四五六七八九'
  const tens = Math.floor(value / 10)
  const ones = value % 10
  return `${tens > 1 ? digits[tens] : ''}${tens ? '十' : ''}${ones ? digits[ones] : ''}`
}

/** A number the format cannot write is written in digits. */
export function formatNumber(value: number, format: NumberFormat = 'decimal'): string {
  const isPlain = value < 1
  switch (format) {
    case 'none':
      return ''
    case 'decimal-leading-zero':
      return String(value).padStart(2, '0')
    case 'upper-alpha':
      return isPlain ? String(value) : alpha(value)
    case 'lower-alpha':
      return isPlain ? String(value) : alpha(value).toLowerCase()
    case 'upper-roman':
      return isPlain || value > 3999 ? String(value) : roman(value)
    case 'lower-roman':
      return isPlain || value > 3999 ? String(value) : roman(value).toLowerCase()
    case 'circled':
      return isPlain || value > 50 ? String(value) : circled(value)
    case 'ideographic':
      return isPlain || value > 99 ? String(value) : ideographic(value)
    default:
      return String(value)
  }
}

export interface LevelNumber {
  value: number
  format: NumberFormat
}

/** `%1.%2.` with the numbers of `path`; a level without one is left out with its sign. */
export function levelLabel(style: LevelStyle, path: (LevelNumber | null)[]): string {
  const own = path.length - 1
  return style.text.replace(/%([1-9])([^%\s]?)/g, (_match, digit: string, sign: string) => {
    const level = Number(digit) - 1
    const number = path[level]
    if (!number) return ''
    const format = style.legal && level < own ? 'decimal' : number.format
    return formatNumber(number.value, format) + sign
  })
}

// ── The libraries, with the formats and the places WPS uses ─────────────────

const NUMBER_CYCLE: [NumberFormat, string][] = [
  ['decimal', '.'],
  ['lower-alpha', ')'],
  ['lower-roman', '.']
]
const BULLET_CYCLE = ['●', '■', '◆']

export function defaultStyle(kind: ListKind, level: number): LevelStyle {
  const place = { at: level * LEVEL_STEP, indent: (level + 1) * LEVEL_STEP }
  if (kind !== 'orderedList') return { text: BULLET_CYCLE[level % 3], ...place }
  const [format, sign] = NUMBER_CYCLE[level % 3]
  return { format, text: `%${level + 1}${sign}`, ...place }
}

export const BULLETS = ['●', '■', '◆', '❖', '➢', '✓', '✧']

/** `text` has `%` for the number of the level itself. */
export const NUMBERS: { format: NumberFormat; text: string }[] = [
  { format: 'decimal', text: '%.' },
  { format: 'decimal', text: '%)' },
  { format: 'upper-roman', text: '%.' },
  { format: 'upper-alpha', text: '%.' },
  { format: 'lower-alpha', text: '%)' },
  { format: 'lower-alpha', text: '%.' },
  { format: 'lower-roman', text: '%.' }
]

export const ownNumber = (text: string, level: number): string => text.replaceAll('%', `%${level + 1}`)

const twips = (values: number[]): number[] => values.map((value) => value / 20)
const FLUSH = twips([425, 567, 709, 850, 991, 1134, 1275, 1418, 1558])
const STEPS = twips([425, 850, 1508, 2053, 2495, 3136, 3673, 4218, 4648])
const PLACES = twips([0, 397, 800, 1200, 1600, 2000, 2400, 2800, 3200])

const allLevels = (style: (level: number) => LevelDefinition): ListLevels =>
  Array.from({ length: MAX_LEVELS }, (_value, level) => style(level))

const pathText = (level: number, end = '.'): string =>
  Array.from({ length: level + 1 }, (_value, index) => `%${index + 1}`).join('.') + end

const pathNumbers = (format: NumberFormat, isStepped: boolean): ListLevels =>
  allLevels((level) => ({
    number: {
      format,
      text: pathText(level),
      at: isStepped ? PLACES[level] : 0,
      indent: isStepped ? STEPS[level] : FLUSH[level]
    }
  }))

const cycle = <T>(values: T[], level: number): T => values[level % values.length]

const ownNumbers = (styles: [NumberFormat, string][]): ListLevels =>
  allLevels((level) => {
    const [format, text] = cycle(styles, level)
    return {
      number: {
        ...defaultStyle('orderedList', level),
        format,
        text: ownNumber(text, level)
      }
    }
  })

const bullets = (signs: string[]): ListLevels =>
  allLevels((level) => ({
    bullet: { ...defaultStyle('bulletList', level), text: cycle(signs, level) }
  }))

export interface ListTemplate {
  id: string
  kind: 'orderedList' | 'bulletList'
  levels: ListLevels
}

export const TEMPLATES: ListTemplate[] = [
  {
    id: 'mixed',
    kind: 'orderedList',
    levels: ownNumbers([
      ['decimal', '%.'],
      ['lower-alpha', '%)'],
      ['lower-roman', '%.']
    ])
  },
  { id: 'path-steps', kind: 'orderedList', levels: pathNumbers('decimal', true) },
  { id: 'path', kind: 'orderedList', levels: pathNumbers('decimal', false) },
  {
    id: 'outline',
    kind: 'orderedList',
    levels: ownNumbers([
      ['upper-roman', '%.'],
      ['upper-alpha', '%.'],
      ['decimal', '%.'],
      ['lower-alpha', '%)']
    ])
  },
  { id: 'roman-path', kind: 'orderedList', levels: pathNumbers('upper-roman', true) },
  { id: 'alpha-path', kind: 'orderedList', levels: pathNumbers('upper-alpha', true) },
  { id: 'bullets', kind: 'bulletList', levels: bullets(['➢', '■', '●']) }
]

const templateLevels = (id: string): ListLevels =>
  TEMPLATES.find((template) => template.id === id)?.levels ?? []

// ── Lists of documents made before levels were kept ─────────────────────────

const OLD_BULLETS: Record<string, string> = { disc: '●', circle: '○', square: '■' }
const OLD_TREE = bullets(['●', '○', '■', '–'])
const OLD_LEGAL = allLevels((level) => ({
  number: {
    format: 'decimal',
    text: pathText(level, level ? '' : '.'),
    at: 0,
    indent: FLUSH[level]
  }
}))

const FORMATS: string[] = [
  'decimal',
  'decimal-leading-zero',
  'upper-alpha',
  'lower-alpha',
  'upper-roman',
  'lower-roman',
  'circled',
  'ideographic'
]

function oldStyle(list: PMNode, root: PMNode, level: number): LevelStyle | undefined {
  const isNumber = list.type.name === 'orderedList'
  const part = isNumber ? 'number' : 'bullet'
  const preset = root.attrs.preset as string | null
  if (isNumber && preset === 'legal') return OLD_LEGAL[level]?.[part]
  if (isNumber && preset === 'outline') return templateLevels('outline')[level]?.[part]
  if (!isNumber && preset === 'tree') return OLD_TREE[level]?.[part]

  const name = (list.attrs.styleType as string | null)?.trim()
  if (!name || name === 'none') return undefined
  if (isNumber) {
    if (!FORMATS.includes(name)) return undefined
    return { format: name as NumberFormat, text: `%${level + 1}.` }
  }
  const sign = OLD_BULLETS[name] ?? /^["'](.+)["']$/.exec(name)?.[1].trim()
  return sign ? { text: sign } : undefined
}

export type ResolvedStyle = LevelStyle & { at: number; indent: number }

/** How `list`, at `level` of `root`, shows its items. */
export function levelStyle(root: PMNode, list: PMNode, level: number): ResolvedStyle {
  const kind = list.type.name as ListKind
  const fallback = defaultStyle(kind, level)
  const levels = root.attrs.levels as ListLevels | null
  const chosen = levels?.[level]?.[kind === 'orderedList' ? 'number' : 'bullet']
  return { ...fallback, ...(chosen ?? oldStyle(list, root, level)) } as ResolvedStyle
}

// ── Reading the attribute of a file or of a paste ───────────────────────────

const text = (value: unknown, max: number): string | undefined =>
  typeof value === 'string' ? value.slice(0, max) : undefined
const amount = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) && Math.abs(value) < 5000 ? value : undefined
const oneOf = <T extends string>(value: unknown, values: readonly T[]): T | undefined =>
  values.includes(value as T) ? (value as T) : undefined
/** A value for one CSS property, which must not end it and start another. */
const css = (value: unknown): string | undefined =>
  typeof value === 'string' && /^[^;{}<>]{1,120}$/.test(value) && !/url\s*\(/i.test(value)
    ? value
    : undefined

function defined<T extends object>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined)) as T
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- each field is checked below
function readStyle(value: any): LevelStyle | undefined {
  if (!value || typeof value !== 'object' || typeof value.text !== 'string') return undefined
  const font = value.font && {
    family: css(value.font.family),
    size: css(value.font.size),
    color: css(value.font.color),
    bold: value.font.bold === true || undefined,
    italic: value.font.italic === true || undefined
  }
  return defined({
    format: oneOf(value.format, [...FORMATS, 'none'] as NumberFormat[]),
    text: text(value.text, 80) ?? '',
    start: amount(value.start),
    align: oneOf(value.align, ['left', 'center', 'right'] as const),
    at: amount(value.at),
    indent: amount(value.indent),
    follow: oneOf(value.follow, ['tab', 'space', 'nothing'] as const),
    restart: value.restart === false ? false : undefined,
    legal: value.legal === true || undefined,
    font: font ? defined(font) : undefined
  })
}

export function readLevels(json: string | null): ListLevels | null {
  if (!json) return null
  try {
    const value = JSON.parse(json)
    if (!Array.isArray(value)) return null
    return value
      .slice(0, MAX_LEVELS)
      .map((level) =>
        level && typeof level === 'object'
          ? defined({ number: readStyle(level.number), bullet: readStyle(level.bullet) })
          : null
      )
  } catch {
    return null
  }
}
