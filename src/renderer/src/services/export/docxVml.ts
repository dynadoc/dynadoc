/** A shape as the Word of before 2010 draws it (VML), for the programs that do not know the other form. */
import { geometryOf } from '../../extensions/tiptap/CustomShapeExtension/geometry/presetGeometry'
import type { LineEnd } from '../../extensions/tiptap/CustomShapeExtension/geometry/catalogue'
import { isOpenShape, textBoxOf } from '../../extensions/tiptap/CustomShapeExtension/paintShape'
import type { DocShape, ShapeDash } from '../../extensions/tiptap/CustomShapeExtension/shape.types'
import { officeColor } from '../../extensions/tiptap/CustomShapeExtension/shapeXml'

export const VML_NAMESPACES = [
  'xmlns:v="urn:schemas-microsoft-com:vml"',
  'xmlns:w10="urn:schemas-microsoft-com:office:word"'
]

const points = (pixels: number): string => `${Math.round(pixels * 75) / 100}pt`
/** The paths of VML have whole numbers only. */
const SCALE = 100
const whole = (value: number): number => Math.round(value * SCALE)

const DASHES: Record<ShapeDash, string | null> = {
  solid: null,
  dash: 'dash',
  dot: '1 1',
  dashDot: 'dashDot',
  longDash: 'longDash'
}
const ENDS: Record<LineEnd, string | null> = {
  none: null,
  arrow: 'open',
  triangle: 'block',
  stealth: 'classic',
  diamond: 'diamond',
  oval: 'oval'
}

/** The box of the whole ellipse of an arc, which is what VML asks for. */
function arc(x: number, y: number, [rx, ry, , isLarge, sweep, toX, toY]: number[]): string {
  const [halfX, halfY] = [(x - toX) / 2 / (rx || 1), (y - toY) / 2 / (ry || 1)]
  const length = halfX ** 2 + halfY ** 2
  const off = length ? Math.sqrt(Math.max(0, 1 / length - 1)) * (isLarge === sweep ? -1 : 1) : 0
  const centerX = (x + toX) / 2 + off * halfY * rx
  const centerY = (y + toY) / 2 - off * halfX * ry
  const box = [centerX - rx, centerY - ry, centerX + rx, centerY + ry, x, y, toX, toY]
  return `${sweep ? 'wa' : 'at'}${box.map(whole).join(',')}`
}

/** A path of SVG as VML writes it. */
export function vmlPath(d: string): string {
  let [x, y] = [0, 0]
  const steps = [...d.matchAll(/([MLQCAZ])([^MLQCAZ]*)/gi)].flatMap(([, sign, text]) => {
    const command = sign.toUpperCase()
    if (command === 'Z') return ['x']
    const values = (text.match(/-?[\d.]+(?:e[-+]?\d+)?/gi) ?? []).map(Number)
    const size = { M: 2, L: 2, Q: 4, C: 6, A: 7 }[command]!
    const parts: string[] = []
    for (let i = 0; i + size <= values.length; i += size) {
      const given = values.slice(i, i + size)
      const [toX, toY] = given.slice(-2)
      if (command === 'A') parts.push(arc(x, y, given))
      else if (command === 'Q') {
        const [midX, midY] = given
        const toward = (from: number, middle: number): number => from + ((middle - from) * 2) / 3
        const curve = [toward(x, midX), toward(y, midY), toward(toX, midX), toward(toY, midY)]
        parts.push(`c${[...curve, toX, toY].map(whole).join(',')}`)
      } else parts.push(`${command.toLowerCase()}${given.map(whole).join(',')}`)
      ;[x, y] = [toX, toY]
    }
    return parts
  })
  return `${steps.join('')}e`
}

/** What goes in `w:pict`. The text is the one of the other form, so both say the same thing. */
export function vmlShape(shape: DocShape, id: number, text: string): string {
  const { preset, path, width, height, angle, wrap, order = 0, isTextBox, opacity = 1 } = shape
  const { strokeWidth = 1, dash = 'solid', start = 'none', end = 'none' } = shape
  const fill = isOpenShape(shape) ? null : officeColor(shape.fill)
  const stroke = strokeWidth > 0 ? officeColor(shape.stroke) : null
  const flip = `${shape.flipH ? 'x' : ''}${shape.flipV ? 'y' : ''}`
  const depth = 251658240 + Math.max(0, Math.round(order)) * 1024
  const isInline = wrap === 'inline'
  const style = [
    !isInline && `position:absolute;margin-left:${points(shape.x)};margin-top:${points(shape.y)}`,
    `width:${points(width)};height:${points(height)}`,
    angle && `rotation:${Math.round(angle)}`,
    flip && `flip:${flip}`,
    // Under the text below zero, and still in order.
    !isInline && `z-index:${wrap === 'behind' ? depth - 2 * 251658240 : depth}`,
    `mso-position-horizontal-relative:${isInline ? 'char' : 'text'}`,
    `mso-position-vertical-relative:${isInline ? 'line' : 'text'}`,
    `v-text-anchor:${isTextBox ? 'top' : 'middle'}`
  ]
    .filter(Boolean)
    .join(';')
  const seen = (color: { alpha: number } | null): string => {
    const part = Math.round((color?.alpha ?? 1) * opacity * 100) / 100
    return part < 1 ? ` opacity="${part}"` : ''
  }
  const looks = [
    fill ? `fillcolor="#${fill.hex}"` : 'filled="f"',
    stroke ? `strokecolor="#${stroke.hex}" strokeweight="${points(strokeWidth)}"` : 'stroked="f"'
  ].join(' ')
  const line = [
    DASHES[dash] && ` dashstyle="${DASHES[dash]}"`,
    ENDS[start] && ` startarrow="${ENDS[start]}"`,
    ENDS[end] && ` endarrow="${ENDS[end]}"`,
    seen(stroke)
  ]
    .filter(Boolean)
    .join('')

  const isBox = preset === 'rect' && !path
  let drawn = ''
  let room = ''
  if (!isBox) {
    const size = (side: number): number => Math.max(1, whole(side))
    // A line drawn by hand is in a box of its own size.
    const [w, h] = path ? [path.width || 1, path.height || 1] : [width, height]
    const lines = path
      ? vmlPath(path.d)
      : geometryOf(preset, width, height, shape.adjust)
          .paths.map(({ d, fill: veil, hasStroke }) =>
            // Said at the start of each part.
            vmlPath(d).replace(
              /^(m[^a-z]*)/,
              `$1${veil === 'none' ? 'nf' : ''}${hasStroke ? '' : 'ns'}`
            )
          )
          .join('')
    drawn = ` coordsize="${size(w)},${size(h)}" path="${lines}"`
    if (text) {
      const box = textBoxOf({ ...shape, flipH: false, flipV: false }, width, height)
      const sides = path
        ? [0, 0, w, h]
        : [box.left, box.top, box.left + box.width, box.top + box.height]
      room = `<v:path textboxrect="${sides.map(whole).join(',')}"/>`
    }
  }
  const tag = isBox ? 'v:rect' : 'v:shape'
  const around = { square: 'square', topBottom: 'topAndBottom' }[wrap as string]
  return [
    `<${tag} id="_x0000_s${id}"${drawn} style="${style}" ${looks}>`,
    fill && seen(fill) && `<v:fill${seen(fill)}/>`,
    stroke && line && `<v:stroke${line}/>`,
    room,
    text && `<v:textbox inset="6pt,3pt,6pt,3pt">${text}</v:textbox>`,
    around && `<w10:wrap type="${around}"/>`,
    isInline && '<w10:anchorlock/>',
    `</${tag}>`
  ]
    .filter(Boolean)
    .join('')
}
