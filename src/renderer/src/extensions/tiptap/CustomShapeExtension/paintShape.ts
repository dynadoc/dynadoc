/** What to paint for a shape: the same list for the text, the slides, the designs and the files. */
import { isOpenPreset, type LineEnd } from './geometry/catalogue'
import { geometryOf, outlineOf } from './geometry/presetGeometry'
import type { ShapeDash, ShapeLook } from './shape.types'

export interface Painted {
  d: string
  fill?: string
  stroke?: string
  strokeWidth?: number
  /** The lengths of the lines and of the gaps. */
  dash?: number[]
}

/** In parts of the width of the line. */
const DASHES: Record<ShapeDash, number[]> = {
  solid: [],
  dash: [4, 3],
  dot: [1, 2],
  dashDot: [4, 3, 1, 3],
  longDash: [8, 3]
}

/** The parts of a shape that are lighter or darker, as a veil over its color. */
const VEILS: Record<string, string> = {
  lighten: 'rgba(255,255,255,0.4)',
  lightenLess: 'rgba(255,255,255,0.2)',
  darken: 'rgba(0,0,0,0.4)',
  darkenLess: 'rgba(0,0,0,0.2)'
}

const round = (value: number): number => Math.round(value * 100) / 100 || 0

/** The path in another box. It has only points: no arc, no short form. */
export function scalePath(d: string, sx: number, sy: number): string {
  let isX = false
  return d
    .replace(/[A-Za-z]|-?[\d.]+(?:e[-+]?\d+)?/g, (part) => {
      if (/^[A-Za-z]/.test(part)) {
        isX = true
        return part
      }
      const value = round(Number(part) * (isX ? sx : sy))
      const next = isX ? `${value} ` : `${value}`
      isX = !isX
      return next
    })
    .replace(/\s+/g, ' ')
}

interface End {
  x: number
  y: number
  /** Where the line comes from. */
  angle: number
}

/** Both ends of a line, with their direction. */
function endsOf(d: string): [End, End] | null {
  const points: [number, number][] = []
  for (const [, command, text] of d.matchAll(/([MLQC])([^MLQCAZ]*)/g)) {
    const values = (text.match(/-?[\d.]+/g) ?? []).map(Number)
    for (let i = 0; i + 1 < values.length; i += 2) points.push([values[i], values[i + 1]])
    if (command === 'M' && points.length > 1) break
  }
  if (points.length < 2) return null
  const end = (at: number, step: number): End => {
    const [x, y] = points[at]
    // A point may be there twice.
    let from = at + step
    while (points[from + step] && Math.hypot(points[from][0] - x, points[from][1] - y) < 0.5) {
      from += step
    }
    return { x, y, angle: Math.atan2(y - points[from][1], x - points[from][0]) }
  }
  return [end(0, 1), end(points.length - 1, -1)]
}

function headOf(
  kind: LineEnd,
  { x, y, angle }: End,
  width: number
): Omit<Painted, 'strokeWidth'> & { isFilled: boolean } {
  const size = Math.max(7, width * 4)
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)]
  const at = (back: number, side: number): string =>
    `${round(x - back * size * cos - side * size * sin)} ${round(y - back * size * sin + side * size * cos)}`
  switch (kind) {
    case 'arrow':
      return { d: `M${at(0.9, 0.45)}L${at(0, 0)}L${at(0.9, -0.45)}`, isFilled: false }
    case 'stealth':
      return { d: `M${at(1, 0.45)}L${at(0, 0)}L${at(1, -0.45)}L${at(0.65, 0)}Z`, isFilled: true }
    case 'diamond':
      return { d: `M${at(0.5, 0)}L${at(0, 0.45)}L${at(-0.5, 0)}L${at(0, -0.45)}Z`, isFilled: true }
    case 'oval': {
      const r = round(size * 0.4)
      return {
        d: `M${at(0.4, 0)}A${r} ${r} 0 1 1 ${at(-0.4, 0)}A${r} ${r} 0 1 1 ${at(0.4, 0)}Z`,
        isFilled: true
      }
    }
    default:
      return { d: `M${at(1, 0.45)}L${at(0, 0)}L${at(1, -0.45)}Z`, isFilled: true }
  }
}

export const isOpenShape = ({ preset, path }: ShapeLook): boolean =>
  path ? !/z\s*$/i.test(path.d) : isOpenPreset(preset)

/** The outline of a shape, to clip with or to merge. */
export const shapeOutline = (look: ShapeLook, width: number, height: number): string =>
  look.path
    ? scalePath(look.path.d, width / (look.path.width || 1), height / (look.path.height || 1))
    : outlineOf(look.preset, width, height, look.adjust)

/** What to paint, from the bottom to the top. A flip and a turn are for the one who paints. */
export function paintShape(look: ShapeLook, width: number, height: number): Painted[] {
  const { strokeWidth = 1, dash = 'solid' } = look
  const stroke = strokeWidth > 0 ? look.stroke : undefined
  const fill = isOpenShape(look) ? undefined : look.fill
  const paths = look.path
    ? [{ d: shapeOutline(look, width, height), fill: '', hasStroke: true }]
    : geometryOf(look.preset, width, height, look.adjust).paths
  const painted: Painted[] = []
  for (const path of paths) {
    if (fill && path.fill !== 'none') {
      painted.push({ d: path.d, fill })
      if (VEILS[path.fill]) painted.push({ d: path.d, fill: VEILS[path.fill] })
    }
    if (stroke && path.hasStroke) {
      painted.push({
        d: path.d,
        stroke,
        strokeWidth,
        ...(DASHES[dash]?.length && { dash: DASHES[dash].map((part) => part * strokeWidth) })
      })
    }
  }
  const ends = stroke && (look.start || look.end) ? endsOf(paths[0]?.d ?? '') : null
  if (ends && stroke) {
    for (const [kind, end] of [
      [look.start, ends[0]],
      [look.end, ends[1]]
    ] as const) {
      if (!kind || kind === 'none') continue
      const { d, isFilled } = headOf(kind, end, strokeWidth)
      painted.push(isFilled ? { d, fill: stroke } : { d, stroke, strokeWidth })
    }
  }
  return painted
}

const escape = (text: string): string =>
  text.replace(/[&<>"]/g, (sign) => `&#${sign.charCodeAt(0)};`)

/** The shape as a picture of its box. What is over the sides is shown too. */
export function shapeSvg(look: ShapeLook, width: number, height: number): string {
  const paths = paintShape(look, width, height).map(({ d, fill, stroke, strokeWidth, dash }) => {
    const line = stroke
      ? ` stroke="${escape(stroke)}" stroke-width="${strokeWidth}" stroke-linejoin="round"${dash ? ` stroke-dasharray="${dash.join(' ')}"` : ''}`
      : ''
    return `<path d="${d}" fill="${fill ? escape(fill) : 'none'}" fill-rule="evenodd"${line}/>`
  })
  const flip =
    look.flipH || look.flipV
      ? ` transform="translate(${look.flipH ? width : 0} ${look.flipV ? height : 0}) scale(${look.flipH ? -1 : 1} ${look.flipV ? -1 : 1})"`
      : ''
  const [w, h] = [Math.max(1, width), Math.max(1, height)]
  const color = /^(#[0-9a-f]{3,8}|rgba?\([\d\s.,%]+\))$/i.test(look.stroke ?? '')
    ? look.stroke
    : '#3b82f6'
  const effect =
    look.effect === 'shadow'
      ? 'filter:drop-shadow(3px 3px 4px rgba(0,0,0,0.4));'
      : look.effect === 'glow'
        ? `filter:drop-shadow(0 0 3px ${color}) drop-shadow(0 0 5px ${color});`
        : ''
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" style="display:block;width:${w}px;height:${h}px;max-width:none;overflow:visible;${effect}${look.opacity === undefined ? '' : `opacity:${look.opacity}`}"><g${flip}>${paths.join('')}</g></svg>`
}

/** Where the text of a shape goes, from the corner of its box. */
export function textBoxOf(
  look: ShapeLook,
  width: number,
  height: number
): { left: number; top: number; width: number; height: number } {
  const box = look.path
    ? { left: 0, top: 0, right: width, bottom: height }
    : geometryOf(look.preset, width, height, look.adjust).textBox
  let { left, right, top, bottom } = box
  if (look.flipH) [left, right] = [width - right, width - left]
  if (look.flipV) [top, bottom] = [height - bottom, height - top]
  return {
    left: round(left),
    top: round(top),
    width: round(Math.max(8, right - left)),
    height: round(Math.max(8, bottom - top))
  }
}
