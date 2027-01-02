/** The look of a shape as Word and PowerPoint write it (DrawingML). */
import { isLinePreset, type LineEnd } from './geometry/catalogue'
import { defaultAdjustments } from './geometry/presetGeometry'
import { isOpenShape } from './paintShape'
import type { ShapeDash, ShapeLook } from './shape.types'

const EMU_PER_PIXEL = 9525
const emu = (pixels: number): number => Math.round(pixels * EMU_PER_PIXEL)

/** A color as Office has it: six hexadecimal digits, and how much it hides. */
export function officeColor(color: unknown): { hex: string; alpha: number } | null {
  if (typeof color !== 'string') return null
  const digits = /^#([0-9a-f]{3,8})$/i.exec(color)?.[1]
  if (digits) {
    const full = digits.length < 6 ? [...digits].map((digit) => digit + digit).join('') : digits
    const alpha = full.length > 7 ? parseInt(full.slice(6, 8), 16) / 255 : 1
    return { hex: full.slice(0, 6).toUpperCase(), alpha }
  }
  const parts = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+)(%)?)?/.exec(
    color
  )
  if (!parts) return null
  const hex = parts
    .slice(1, 4)
    .map((part) =>
      Math.min(255, Math.round(Number(part)))
        .toString(16)
        .padStart(2, '0')
    )
    .join('')
  return { hex: hex.toUpperCase(), alpha: Number(parts[4] ?? 1) / (parts[5] ? 100 : 1) }
}

const DASHES: Record<ShapeDash, string> = {
  solid: 'solid',
  dash: 'dash',
  dot: 'sysDot',
  dashDot: 'dashDot',
  longDash: 'lgDash'
}
const ENDS: Record<LineEnd, string> = {
  none: 'none',
  arrow: 'arrow',
  triangle: 'triangle',
  stealth: 'stealth',
  diamond: 'diamond',
  oval: 'oval'
}

/** A line drawn by hand, point by point. */
function customGeometry({ d, width, height }: NonNullable<ShapeLook['path']>): string {
  const names: Record<string, string> = { M: 'moveTo', L: 'lnTo', Q: 'quadBezTo', C: 'cubicBezTo' }
  const point = (x: number, y: number): string => `<a:pt x="${emu(x)}" y="${emu(y)}"/>`
  const steps = [...d.matchAll(/([MLQCZ])([^MLQCZ]*)/gi)].flatMap(([, sign, text]) => {
    const command = sign.toUpperCase()
    if (command === 'Z') return ['<a:close/>']
    const values = (text.match(/-?[\d.]+/g) ?? []).map(Number)
    const size = { M: 2, L: 2, Q: 4, C: 6 }[command]!
    const parts: string[] = []
    for (let i = 0; i + size <= values.length; i += size) {
      const points: string[] = []
      for (let j = i; j < i + size; j += 2) points.push(point(values[j], values[j + 1]))
      parts.push(`<a:${names[command]}>${points.join('')}</a:${names[command]}>`)
    }
    return parts
  })
  return `<a:custGeom><a:avLst/><a:gdLst/><a:ahLst/><a:cxnLst/><a:rect l="0" t="0" r="r" b="b"/><a:pathLst><a:path w="${emu(width)}" h="${emu(height)}">${steps.join('')}</a:path></a:pathLst></a:custGeom>`
}

function presetGeometry({ preset, adjust = {} }: ShapeLook): string {
  const known = defaultAdjustments(preset)
  const guides = Object.keys(known)
    .filter((name) => adjust[name] !== undefined && adjust[name] !== known[name])
    .map((name) => `<a:gd name="${name}" fmla="val ${Math.round(adjust[name])}"/>`)
  // All of them, or none: Word takes the others for zero.
  const all = guides.length
    ? Object.keys(known).map(
        (name) => `<a:gd name="${name}" fmla="val ${Math.round(adjust[name] ?? known[name])}"/>`
      )
    : []
  return `<a:prstGeom prst="${preset}"><a:avLst>${all.join('')}</a:avLst></a:prstGeom>`
}

/** What comes after the place and the size of the shape. */
export function shapeLookXml(look: ShapeLook, width = 0, height = 0): string {
  const { opacity = 1, strokeWidth = 1, dash = 'solid', start, end, effect } = look
  const paint = (color: unknown): string | null => {
    const found = officeColor(color)
    if (!found) return null
    const alpha = Math.round(found.alpha * opacity * 100000)
    return `<a:solidFill><a:srgbClr val="${found.hex}">${alpha < 100000 ? `<a:alpha val="${alpha}"/>` : ''}</a:srgbClr></a:solidFill>`
  }
  const fill = isOpenShape(look) ? null : paint(look.fill)
  const line = strokeWidth > 0 ? paint(look.stroke) : null
  const endXml = (tag: string, kind?: LineEnd): string =>
    kind && kind !== 'none' ? `<a:${tag} type="${ENDS[kind]}"/>` : ''
  const path = look.path && {
    ...look.path,
    width: look.path.width || width || 1,
    height: look.path.height || height || 1
  }
  const glow = officeColor(look.stroke)?.hex ?? '3B82F6'
  return [
    path ? customGeometry(path) : presetGeometry(look),
    fill ?? '<a:noFill/>',
    line
      ? `<a:ln w="${emu(strokeWidth)}">${line}${dash === 'solid' ? '' : `<a:prstDash val="${DASHES[dash]}"/>`}<a:round/>${endXml('headEnd', start)}${endXml('tailEnd', end)}</a:ln>`
      : '<a:ln><a:noFill/></a:ln>',
    effect === 'shadow'
      ? '<a:effectLst><a:outerShdw blurRad="50800" dist="38100" dir="2700000" algn="tl" rotWithShape="0"><a:prstClr val="black"><a:alpha val="40000"/></a:prstClr></a:outerShdw></a:effectLst>'
      : effect === 'glow'
        ? `<a:effectLst><a:glow rad="76200"><a:srgbClr val="${glow}"><a:alpha val="60000"/></a:srgbClr></a:glow></a:effectLst>`
        : ''
  ].join('')
}

export const isConnector = ({ preset, path }: ShapeLook): boolean => !path && isLinePreset(preset)
