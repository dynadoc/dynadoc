/** The text boxes and the shapes of older Word files, which draw them in VML. */
import type { LineEnd } from '../../extensions/tiptap/CustomShapeExtension/geometry/catalogue'
import type {
  DocShape,
  ShapeDash,
  ShapeWrap
} from '../../extensions/tiptap/CustomShapeExtension/shape.types'
import type { WordPlace } from './docxShapesImport'
import { child, inside, isElement, valueOf } from './wordXml'

type VmlShape = Omit<DocShape, 'id' | 'x' | 'y' | 'text'> & {
  /** None for a shape in the line. */
  place: WordPlace | null
  text: Element | undefined
}

const SHAPES: Record<string, string | undefined> = {
  rect: 'rect',
  roundrect: 'roundRect',
  oval: 'ellipse',
  line: 'line'
}
const DRAWN = new Set([
  ...Object.keys(SHAPES),
  'shape',
  'group',
  'polyline',
  'curve',
  'arc',
  'image'
])

/** The numbers that Word gives to its shapes. */
const TEXT_BOX = '202'
const NUMBERS: Record<string, string | undefined> = {
  1: 'rect',
  2: 'roundRect',
  3: 'ellipse',
  4: 'diamond',
  5: 'triangle',
  6: 'rtTriangle',
  7: 'parallelogram',
  9: 'hexagon',
  10: 'octagon',
  12: 'star5',
  13: 'rightArrow',
  15: 'homePlate',
  16: 'cube',
  20: 'line',
  32: 'line',
  55: 'chevron',
  61: 'wedgeRectCallout',
  62: 'wedgeRoundRectCallout',
  63: 'wedgeEllipseCallout',
  66: 'leftArrow',
  67: 'downArrow',
  68: 'upArrow',
  69: 'leftRightArrow',
  70: 'upDownArrow',
  109: 'flowChartProcess',
  110: 'flowChartDecision',
  [TEXT_BOX]: 'rect'
}

const PIXELS: Record<string, number> = {
  px: 1,
  pt: 96 / 72,
  pc: 16,
  in: 96,
  cm: 96 / 2.54,
  mm: 96 / 25.4
}

function pixels(length: string | null | undefined): number {
  const [, value, unit] = /^(-?[\d.]+)\s*([a-z]*)$/i.exec(length?.trim() ?? '') ?? []
  return Number(value ?? 0) * (PIXELS[unit?.toLowerCase()] ?? 1) || 0
}

/** A point of a line: `36pt,9pt`. */
const pointOf = (text: string | null): number[] => {
  const [x, y] = (text ?? '').split(',')
  return [pixels(x), pixels(y)]
}

/** A part of one: `.5`, `50%` or `32768f`. */
function part(text: string | null): number | null {
  const [, value, unit] = /^(-?[\d.]+)(f|%)?$/.exec(text?.trim() ?? '') ?? []
  if (!value) return null
  return Number(value) / (unit === 'f' ? 65536 : unit === '%' ? 100 : 1)
}

const isOff = (value: string | null): boolean => /^(f|false|0)$/i.test(value ?? '')

const NAMES: Record<string, string> = {
  black: '#000000',
  silver: '#c0c0c0',
  gray: '#808080',
  white: '#ffffff',
  maroon: '#800000',
  red: '#ff0000',
  purple: '#800080',
  fuchsia: '#ff00ff',
  green: '#008000',
  lime: '#00ff00',
  olive: '#808000',
  yellow: '#ffff00',
  navy: '#000080',
  blue: '#0000ff',
  teal: '#008080',
  aqua: '#00ffff',
  window: '#ffffff',
  windowtext: '#000000'
}

/** Word writes the number of a theme after the color: `#4472c4 [3204]`. */
function colorOf(text: string | null, usual: string): string {
  const name = text?.trim().split(/\s/)[0].toLowerCase() ?? ''
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(name)
  if (short)
    return `#${short
      .slice(1)
      .map((digit) => digit + digit)
      .join('')}`
  return /^#[0-9a-f]{6}$/.test(name) ? name : (NAMES[name] ?? usual)
}

const DASHES: Record<string, ShapeDash | undefined> = {
  '1 1': 'dot',
  dot: 'dot',
  shortdot: 'dot',
  dash: 'dash',
  shortdash: 'dash',
  dashdot: 'dashDot',
  shortdashdot: 'dashDot',
  longdash: 'longDash',
  longdashdot: 'dashDot',
  longdashdotdot: 'dashDot'
}
const ENDS: Record<string, LineEnd | undefined> = {
  block: 'triangle',
  classic: 'stealth',
  open: 'arrow',
  diamond: 'diamond',
  oval: 'oval'
}

/** Null for what is not one shape: a picture, a group, a watermark, a horizontal line… */
export function readVmlShape(pict: Element): VmlShape | null {
  const parts = [...pict.childNodes].filter(isElement)
  const [drawn, ...others] = parts.filter(({ localName }) => DRAWN.has(localName))
  if (!drawn || others.length || child(pict, 'control')) return null
  if (['imagedata', 'textpath'].some((name) => child(drawn, name))) return null
  if (valueOf(drawn, 'hr')) return null

  const number =
    valueOf(drawn, 'spt') ?? /_t(\d+)$/.exec(valueOf(drawn, 'type') ?? '')?.[1] ?? undefined
  const text = inside(child(drawn, 'textbox'), 'txbxContent')[0]
  const known = drawn.localName === 'shape' ? NUMBERS[number ?? ''] : SHAPES[drawn.localName]
  // What is written is kept, even in a shape that has no name here.
  const preset = known ?? (text ? 'rect' : undefined)
  if (!preset) return null

  const style = Object.fromEntries(
    (valueOf(drawn, 'style') ?? '').split(';').map((rule) => {
      const [name, ...value] = rule.split(':')
      return [name.trim().toLowerCase(), value.join(':').trim()]
    })
  ) as Record<string, string | undefined>
  // A line has its two ends instead of a size.
  const isEnds = drawn.localName === 'line'
  const [fromX, fromY] = pointOf(isEnds ? valueOf(drawn, 'from') : null)
  const [toX, toY] = pointOf(isEnds ? valueOf(drawn, 'to') : null)
  const [width, height] = (
    isEnds
      ? [Math.abs(toX - fromX), Math.abs(toY - fromY)]
      : [pixels(style.width), pixels(style.height)]
  ).map(Math.round)
  const isLine = preset === 'line'
  if (isLine ? !width && !height : !width || !height) return null

  const fill = child(drawn, 'fill')
  const stroke = child(drawn, 'stroke')
  const opacity = part(valueOf(fill, 'opacity')) ?? 1
  const isFilled =
    !isLine && !isOff(valueOf(drawn, 'filled')) && !isOff(valueOf(fill, 'on')) && opacity > 0
  const isStroked = !isOff(valueOf(drawn, 'stroked')) && !isOff(valueOf(stroke, 'on'))
  const weight = valueOf(drawn, 'strokeweight') ?? valueOf(stroke, 'weight') ?? '.75pt'
  const corner = preset === 'roundRect' ? part(valueOf(drawn, 'arcsize')) : null
  const turn = Number.parseFloat(style.rotation ?? '') || 0
  const angle = Math.round(/fd$/.test(style.rotation ?? '') ? turn / 65536 : turn)

  const isFloating = style.position === 'absolute'
  const order = Number.parseInt(style['z-index'] ?? '', 10) || 0
  const wrapType = valueOf(child(drawn, 'wrap') ?? child(pict, 'wrap'), 'type') ?? ''
  const wrap: ShapeWrap = !isFloating
    ? 'inline'
    : wrapType === 'topAndBottom'
      ? 'topBottom'
      : /^(square|tight|through)$/.test(wrapType)
        ? 'square'
        : order < 0
          ? 'behind'
          : 'front'
  const side = style['mso-position-horizontal']
  const down = style['mso-position-vertical-relative'] ?? 'text'
  const isAligned = (at: string | undefined): boolean => !!at && at !== 'absolute'
  const place: WordPlace = {
    across: style['mso-position-horizontal-relative'],
    down: down === 'text' ? 'paragraph' : down,
    side,
    // The side says it, when there is one.
    left: isAligned(side)
      ? 0
      : pixels(style['margin-left']) + pixels(style.left) + Math.min(fromX, toX),
    top: isAligned(style['mso-position-vertical'])
      ? 0
      : pixels(style['margin-top']) + pixels(style.top) + Math.min(fromY, toY)
  }

  return {
    preset,
    adjust: corner === null ? undefined : { adj: Math.round(corner * 100000) },
    width,
    height,
    angle: angle || undefined,
    flipH: /x/.test(style.flip ?? '') !== toX < fromX || undefined,
    flipV: /y/.test(style.flip ?? '') !== toY < fromY || undefined,
    wrap,
    order,
    fill: isFilled ? colorOf(valueOf(drawn, 'fillcolor'), '#ffffff') : undefined,
    stroke: isStroked ? colorOf(valueOf(drawn, 'strokecolor'), '#000000') : undefined,
    strokeWidth: isStroked ? Math.round(pixels(weight) * 100) / 100 || 1 : undefined,
    dash: DASHES[valueOf(stroke, 'dashstyle')?.toLowerCase() ?? ''],
    start: ENDS[valueOf(stroke, 'startarrow') ?? ''],
    end: ENDS[valueOf(stroke, 'endarrow') ?? ''],
    opacity: isFilled && opacity < 1 ? opacity : undefined,
    effect:
      child(drawn, 'shadow') && !isOff(valueOf(child(drawn, 'shadow'), 'on'))
        ? 'shadow'
        : undefined,
    isTextBox:
      number === TEXT_BOX ||
      (!!text && preset === 'rect' && !/middle/.test(style['v-text-anchor'] ?? '')) ||
      undefined,
    place: isFloating ? place : null,
    text
  }
}
