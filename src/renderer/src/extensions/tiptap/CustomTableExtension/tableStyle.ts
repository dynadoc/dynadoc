/** How a table looks: what is saved with it, and what the page shows of it. */
import type { Attrs } from '@tiptap/pm/model'
import type { Borders, Side } from './tableCommands'

/** What the Table Style tab sets, and the attribute it is saved as. */
export const SAVED_AS = {
  stylePreset: 'data-style-preset',
  headerRow: 'data-header-row',
  totalRow: 'data-total-row',
  firstColumn: 'data-first-column',
  lastColumn: 'data-last-column',
  bandedRows: 'data-banded-rows',
  bandedColumns: 'data-banded-columns',
  borderColor: 'data-border-color',
  borderWidth: 'data-border-width',
  shadingColor: 'data-shading-color'
} as const
export type StyleName = keyof typeof SAVED_AS

export const NO_STYLE: Record<StyleName, null> = {
  stylePreset: null,
  headerRow: null,
  totalRow: null,
  firstColumn: null,
  lastColumn: null,
  bandedRows: null,
  bandedColumns: null,
  borderColor: null,
  borderWidth: null,
  shadingColor: null
}

export const SIDES: Side[] = ['top', 'right', 'bottom', 'left']

/** These come from a file too: only what a color or a width can hold is used. */
export const isSafe = (value: unknown): value is string =>
  typeof value === 'string' && value !== '' && !/[;{}<>]|url\(/i.test(value)

export const savedStyle = (name: StyleName, value: unknown): Record<string, string> =>
  value && value !== 'plain' ? { [SAVED_AS[name]]: String(value) } : {}

export function tableAttributes(attrs: Attrs): Record<string, string> {
  const names = Object.keys(SAVED_AS) as StyleName[]
  return Object.assign({}, ...names.map((name) => savedStyle(name, attrs[name])))
}

export type Style = Record<string, string>
export const asText = (style: Style): string =>
  Object.entries(style)
    .map(([name, value]) => `${name}: ${value}`)
    .join('; ')

const px = (value: unknown): number => {
  const number = parseFloat(String(value))
  return Number.isFinite(number) ? number : 0
}

/** Where the table is on the page, and how wide it is. */
export function tablePlaceStyle(attrs: Attrs): Style {
  const style: Style = {}
  const width = px(attrs.tableWidth) || 100
  if (width < 100) style.width = `${width}%`
  const indent = px(attrs.tableIndent)
  if (attrs.tableAlign === 'center')
    Object.assign(style, { 'margin-left': 'auto', 'margin-right': 'auto' })
  else if (attrs.tableAlign === 'right') style['margin-left'] = 'auto'
  else if (indent) style['margin-left'] = `${indent}px`
  return style
}

export const DIRECTIONS = ['vertical-rl', 'vertical-lr', 'rotate-90', 'rotate-270'] as const
export type TextDirection = (typeof DIRECTIONS)[number]
const WRITING: Record<TextDirection, Style> = {
  'vertical-rl': { 'writing-mode': 'vertical-rl' },
  'vertical-lr': { 'writing-mode': 'vertical-lr' },
  'rotate-90': { 'writing-mode': 'sideways-rl' },
  'rotate-270': { 'writing-mode': 'sideways-lr' }
}

/** What is saved of a cell, that any other program reads too. */
export function cellStyle(attrs: Attrs): Style {
  const style: Style = {}
  const borders = (attrs.borders ?? {}) as Borders
  for (const side of SIDES) if (isSafe(borders[side])) style[`border-${side}`] = borders[side]
  if (isSafe(attrs.backgroundColor)) style['background-color'] = attrs.backgroundColor
  if (attrs.verticalAlign) style['vertical-align'] = String(attrs.verticalAlign)
  if (attrs.padding && isSafe(attrs.padding)) style.padding = attrs.padding
  Object.assign(style, WRITING[attrs.textDirection as TextDirection])
  if (attrs.noWrap) style['white-space'] = 'nowrap'
  return style
}

export function readBorders(element: HTMLElement): Borders | null {
  const found: Borders = {}
  for (const side of SIDES) {
    const line = element.style.getPropertyValue(`border-${side}-style`)
    if (!line) continue
    const width = element.style.getPropertyValue(`border-${side}-width`)
    const color = element.style.getPropertyValue(`border-${side}-color`)
    found[side] = line === 'none' ? 'none' : `${width || '1px'} ${line} ${color || '#000000'}`
  }
  return Object.keys(found).length ? found : null
}

export function readDirection(element: HTMLElement): TextDirection | null {
  const writing = element.style.getPropertyValue('writing-mode')
  return DIRECTIONS.find((name) => writing && WRITING[name]['writing-mode'] === writing) ?? null
}

/** How thick a line is on the page, for the next cell goes over it. */
export const lineWidth = (line: string | undefined): number | null =>
  line === undefined ? null : line === 'none' ? 0 : px(line)
