/**
 * The shapes of a Word file. The converter does not know them, so each one leaves a mark
 * in the text before it is converted, which becomes a shape of the document afterwards.
 */
import type { JSONContent } from '@tiptap/core'
import {
  isLinePreset,
  type LineEnd
} from '../../extensions/tiptap/CustomShapeExtension/geometry/catalogue'
import { presetNamed } from '../../extensions/tiptap/CustomShapeExtension/geometry/presetGeometry'
import type {
  DocShape,
  ShapeDash,
  ShapeWrap
} from '../../extensions/tiptap/CustomShapeExtension/shape.types'
import { readVmlShape } from './vmlShapes'
import { above, child, inside, isElement, valueOf } from './wordXml'

const EMU_PER_PIXEL = 9525
const TWIPS_PER_PIXEL = 15
const MARK = /DDOCSHAPE(\d+)X/g

const pixels = (emu: unknown): number => Math.round(Number(emu) / EMU_PER_PIXEL) || 0

// ── Colors ───────────────────────────────────────────────────────────────────

/** The names of a theme that a text uses for others. */
const ALIASES: Record<string, string> = { tx1: 'dk1', bg1: 'lt1', tx2: 'dk2', bg2: 'lt2' }
type Theme = Record<string, string>

function readTheme(xml: Document | null): Theme {
  const theme: Theme = {}
  for (const color of inside(xml, 'clrScheme')[0]?.childNodes ?? []) {
    if (!isElement(color)) continue
    const value = [...color.childNodes].find(isElement)
    theme[color.localName] = valueOf(value, 'lastClr') ?? valueOf(value, 'val') ?? '000000'
  }
  return theme
}

/** A color with its changes of light, as `#rrggbb`. */
function colorOf(holder: Element | null, theme: Theme): { color: string; alpha: number } | null {
  const given = holder && [...holder.childNodes].find(isElement)
  if (!given) return null
  const name = valueOf(given, 'val') ?? ''
  let hex =
    given.localName === 'srgbClr'
      ? name
      : given.localName === 'schemeClr'
        ? theme[ALIASES[name] ?? name]
        : given.localName === 'sysClr'
          ? valueOf(given, 'lastClr')
          : { black: '000000', white: 'FFFFFF' }[name]
  if (!hex || !/^[0-9a-f]{6}$/i.test(hex)) return null
  let alpha = 1
  for (const change of given.childNodes) {
    if (!isElement(change)) continue
    const part = Number(valueOf(change, 'val')) / 100000
    const each = (turn: (value: number) => number): void => {
      hex = [0, 2, 4]
        .map((at) =>
          Math.round(Math.min(255, Math.max(0, turn(parseInt(hex!.slice(at, at + 2), 16)))))
        )
        .map((value) => value.toString(16).padStart(2, '0'))
        .join('')
    }
    if (change.localName === 'alpha') alpha = part
    if (change.localName === 'lumMod' || change.localName === 'shade') each((value) => value * part)
    if (change.localName === 'lumOff') each((value) => value + 255 * part)
    if (change.localName === 'tint') each((value) => 255 - (255 - value) * part)
  }
  return { color: `#${hex.toLowerCase()}`, alpha }
}

// ── The look ─────────────────────────────────────────────────────────────────

const DASHES: Record<string, ShapeDash> = {
  dash: 'dash',
  sysDash: 'dash',
  dot: 'dot',
  sysDot: 'dot',
  dashDot: 'dashDot',
  sysDashDot: 'dashDot',
  lgDash: 'longDash',
  lgDashDot: 'dashDot',
  lgDashDotDot: 'dashDot',
  sysDashDotDot: 'dashDot'
}
const ENDS = new Set<string>(['arrow', 'triangle', 'stealth', 'diamond', 'oval'])

/** A line drawn by hand. One that needs a calculation is not read. */
function pathOf(geometry: Element, width: number, height: number): DocShape['path'] | null {
  const [path] = inside(geometry, 'path')
  if (!path) return null
  const [w, h] = ['w', 'h'].map((name) => Number(valueOf(path, name)))
  const signs: Record<string, string> = {
    moveTo: 'M',
    lnTo: 'L',
    quadBezTo: 'Q',
    cubicBezTo: 'C',
    close: 'Z'
  }
  // In pixels: the line of a shape is as wide as it says.
  const [sx, sy] = [w ? width / w : 1 / EMU_PER_PIXEL, h ? height / h : 1 / EMU_PER_PIXEL]
  let d = ''
  for (const step of path.childNodes) {
    if (!isElement(step)) continue
    const sign = signs[step.localName]
    const points = inside(step, 'pt').map((point) => [
      Number(valueOf(point, 'x')) * sx,
      Number(valueOf(point, 'y')) * sy
    ])
    if (!sign || points.flat().some((value) => !Number.isFinite(value))) return null
    d +=
      sign +
      points.map((point) => point.map((value) => Math.round(value * 100) / 100).join(' ')).join(' ')
  }
  return d ? { d, width: width || 1, height: height || 1 } : null
}

// ── The text ─────────────────────────────────────────────────────────────────

const SIDES: Record<string, string> = {
  center: 'center',
  right: 'right',
  end: 'right',
  both: 'justify'
}

function textOf(box: Element | undefined, usual: string | undefined): JSONContent | undefined {
  // Those of a table or of a field too. What a box in this one says is with the words around it.
  const paragraphs = inside(box, 'p').filter((paragraph) => above(paragraph, 'txbxContent') === box)
  // A shape has no tracked change: it gets the text with all of them accepted.
  let joined: JSONContent[] = []
  const content = paragraphs.flatMap((paragraph, i): JSONContent[] => {
    const align = SIDES[valueOf(child(child(paragraph, 'pPr'), 'jc'), 'val') ?? '']
    // Once: older programs have the same words in a second form.
    const runs = inside(paragraph, 'r').filter(
      (run) => !['Fallback', 'del', 'moveFrom'].some((name) => paragraph.contains(above(run, name)))
    )
    const own = runs.flatMap((run): JSONContent[] => {
      const look = child(run, 'rPr')
      const isOn = (name: string): boolean => {
        const mark = child(look, name)
        return !!mark && !/^(0|false|none)$/.test(valueOf(mark, 'val') ?? '')
      }
      const hex = valueOf(child(look, 'color'), 'val')
      const size = Number(valueOf(child(look, 'sz'), 'val')) / 2
      const style = {
        fontFamily: valueOf(child(look, 'rFonts'), 'ascii'),
        fontSize: size ? `${size}pt` : null,
        color: hex && /^[0-9a-f]{6}$/i.test(hex) ? `#${hex.toLowerCase()}` : usual,
        fontWeight: isOn('b') ? 'bold' : null,
        fontStyle: isOn('i') ? 'italic' : null
      }
      const attrs = Object.fromEntries(Object.entries(style).filter(([, value]) => value))
      const marks = [
        ...(Object.keys(attrs).length ? [{ type: 'textStyle', attrs }] : []),
        ...(isOn('u') ? [{ type: 'underline' }] : [])
      ]
      return [...run.childNodes].filter(isElement).flatMap(({ localName, textContent }) => {
        if (localName === 'br') return [{ type: 'hardBreak' }]
        const text = localName === 't' ? textContent : localName === 'tab' ? '\t' : ''
        return text ? [{ type: 'text', text, ...(marks.length && { marks }) }] : []
      })
    })
    const words = [...joined, ...own]
    joined = []
    // Its end is deleted: what is left of it goes with the next one.
    const end = child(child(paragraph, 'pPr'), 'rPr')
    const next = paragraphs[i + 1]
    if (
      (child(end, 'del') || child(end, 'moveFrom')) &&
      next?.parentElement === paragraph.parentElement
    ) {
      joined = words
      return []
    }
    return [
      {
        type: 'paragraph',
        ...(align && { attrs: { textAlign: align } }),
        ...(words.length && { content: words })
      }
    ]
  })
  return content.some((paragraph) => paragraph.content) ? { type: 'doc', content } : undefined
}

// ── The place ────────────────────────────────────────────────────────────────

interface PageBox {
  width: number
  left: number
  right: number
  top: number
}

/** What a file says of the place of a shape. */
export interface WordPlace {
  /** From what each place is counted: the page, the margin, the paragraph… */
  across?: string | null
  down?: string | null
  side?: string | null
  left: number
  top: number
}

const placeIn = (anchor: Element): WordPlace => {
  const across = child(anchor, 'positionH')
  const down = child(anchor, 'positionV')
  return {
    across: valueOf(across, 'relativeFrom'),
    down: valueOf(down, 'relativeFrom'),
    side: child(across, 'align')?.textContent,
    left: pixels(child(across, 'posOffset')?.textContent),
    top: pixels(child(down, 'posOffset')?.textContent)
  }
}

function placeOf(
  { across, down, side, left, top }: WordPlace,
  page: PageBox,
  width: number,
  isFirst: boolean
): [number, number] {
  const [start, end] =
    across === 'page'
      ? [-page.left, page.width - page.left]
      : [0, page.width - page.left - page.right]
  const x =
    side === 'center'
      ? (start + end - width) / 2
      : side === 'right' || side === 'outside'
        ? end - width
        : start + left
  // Where a paragraph is on its page is not in the file, but for the first one.
  const y =
    down === 'paragraph' || down === 'line'
      ? top
      : isFirst
        ? top - (down === 'page' ? page.top : 0)
        : 0
  return [Math.round(x), Math.round(y)]
}

function wrapOf(anchor: Element): ShapeWrap {
  if (anchor.localName === 'inline') return 'inline'
  if (child(anchor, 'wrapTopAndBottom')) return 'topBottom'
  if (['wrapSquare', 'wrapTight', 'wrapThrough'].some((name) => child(anchor, name)))
    return 'square'
  return /^(1|true)$/.test(valueOf(anchor, 'behindDoc') ?? '') ? 'behind' : 'front'
}

// ── All of them ──────────────────────────────────────────────────────────────

function readWordShape(
  wsp: Element,
  anchor: Element,
  theme: Theme,
  page: PageBox,
  isFirst: boolean
): DocShape | null {
  const look = child(wsp, 'spPr')
  const frame = child(look, 'xfrm')
  const extent = child(frame, 'ext') ?? child(anchor, 'extent')
  const [width, height] = [pixels(valueOf(extent, 'cx')), pixels(valueOf(extent, 'cy'))]
  const geometry = child(look, 'prstGeom')
  const name = valueOf(geometry, 'prst')
  const preset = name === 'straightConnector1' ? 'line' : presetNamed(name)
  const custom = child(look, 'custGeom')
  const path = custom && pathOf(custom, width, height)
  if (!preset && !path) return null

  const style = child(wsp, 'style')
  const line = child(look, 'ln')
  const isNone = (holder: Element | null): boolean => !!child(holder, 'noFill')
  const fromStyle = (ref: string): ReturnType<typeof colorOf> => {
    const given = child(style, ref)
    return Number(valueOf(given, 'idx')) ? colorOf(given, theme) : null
  }
  const gradient = inside(child(look, 'gradFill'), 'gs')[0] ?? null
  const fill = isNone(look)
    ? null
    : (colorOf(child(look, 'solidFill'), theme) ?? colorOf(gradient, theme) ?? fromStyle('fillRef'))
  const stroke = isNone(line)
    ? null
    : (colorOf(child(line, 'solidFill'), theme) ?? fromStyle('lnRef'))
  const adjust = Object.fromEntries(
    inside(geometry, 'gd').flatMap((guide) => {
      const value = Number(/^val (-?\d+)$/.exec(valueOf(guide, 'fmla') ?? '')?.[1] ?? NaN)
      return Number.isFinite(value) ? [[valueOf(guide, 'name') ?? '', value]] : []
    })
  )
  const end = (tag: string): LineEnd | undefined => {
    const type = valueOf(child(line, tag), 'type') ?? ''
    return ENDS.has(type) ? (type as LineEnd) : undefined
  }
  const effects = child(look, 'effectLst')
  const isOn = (flag: string): true | undefined =>
    /^(1|true)$/.test(valueOf(frame, flag) ?? '') ? true : undefined
  const usual = colorOf(child(style, 'fontRef'), theme)?.color
  const wrap = wrapOf(anchor)
  const [x, y] = wrap === 'inline' ? [0, 0] : placeOf(placeIn(anchor), page, width, isFirst)
  const isLine = !!preset && isLinePreset(preset)
  const shape: DocShape = {
    id: crypto.randomUUID(),
    preset: preset ?? 'rect',
    path: path ?? undefined,
    adjust: Object.keys(adjust).length ? adjust : undefined,
    x,
    y,
    width,
    height,
    angle: Math.round(Number(valueOf(frame, 'rot') ?? 0) / 60000) || undefined,
    flipH: isOn('flipH'),
    flipV: isOn('flipV'),
    wrap,
    order: Number(valueOf(anchor, 'relativeHeight')) || 0,
    fill: isLine ? undefined : fill?.color,
    stroke: stroke?.color,
    strokeWidth: stroke
      ? Math.round((Number(valueOf(line, 'w') ?? EMU_PER_PIXEL) / EMU_PER_PIXEL) * 100) / 100
      : undefined,
    dash: DASHES[valueOf(child(line, 'prstDash'), 'val') ?? ''],
    start: end('headEnd'),
    end: end('tailEnd'),
    opacity: fill && fill.alpha < 1 ? fill.alpha : undefined,
    effect: child(effects, 'outerShdw') ? 'shadow' : child(effects, 'glow') ? 'glow' : undefined,
    isTextBox: valueOf(child(wsp, 'cNvSpPr'), 'txBox') === '1' || undefined,
    text: textOf(inside(wsp, 'txbxContent')[0], usual)
  }
  return JSON.parse(JSON.stringify(shape))
}

/** Takes the shapes out of a Word file. Null when it has none that can be read. */
export async function takeWordShapes(
  file: Uint8Array
): Promise<{ file: Uint8Array; shapes: DocShape[] } | null> {
  const { default: JSZip } = await import('jszip')
  const zip = await JSZip.loadAsync(file)
  const source = await zip.file('word/document.xml')?.async('string')
  if (!source || !/wordprocessingShape|<w:pict[\s>]/.test(source)) return null
  const parse = (xml: string): Document => new DOMParser().parseFromString(xml, 'application/xml')
  const page = parse(source)
  if (page.getElementsByTagName('parsererror').length) return null
  const themeXml = await zip.file('word/theme/theme1.xml')?.async('string')
  const theme = readTheme(themeXml ? parse(themeXml) : null)
  const size = inside(page, 'pgSz')[0]
  const margins = inside(page, 'pgMar')[0]
  const twips = (element: Element | undefined, name: string, usual: number): number =>
    Number(valueOf(element, name) ?? usual) / TWIPS_PER_PIXEL
  const box: PageBox = {
    width: twips(size, 'w', 11906),
    left: twips(margins, 'left', 1440),
    right: twips(margins, 'right', 1440),
    top: twips(margins, 'top', 1440)
  }
  const [firstParagraph] = inside(page, 'p')

  const shapes: DocShape[] = []
  const take = (shape: DocShape, drawing: Element): void => {
    const mark = page.createElementNS(drawing.parentElement!.namespaceURI, 'w:t')
    mark.textContent = `DDOCSHAPE${shapes.length}X`
    drawing.replaceWith(mark)
    shapes.push(shape)
  }
  for (const wsp of inside(page, 'wsp')) {
    // One of a group, or in the text of another one.
    if (!page.contains(wsp) || above(wsp, 'wgp') || above(wsp, 'wpc') || above(wsp, 'txbxContent'))
      continue
    const anchor = above(wsp, 'anchor') ?? above(wsp, 'inline')
    const drawing = above(wsp, 'drawing')
    const run = drawing && above(drawing, 'r')
    if (!anchor || !drawing || !run) continue
    const shape = readWordShape(wsp, anchor, theme, box, above(run, 'p') === firstParagraph)
    if (!shape) continue
    // With what older programs show instead of it.
    const whole = above(drawing, 'AlternateContent')
    const isInRun = !!whole && run.contains(whole)
    take(shape, isInRun ? whole : drawing)
    const choice = isInRun ? null : child(whole, 'Choice')
    if (choice?.contains(run)) whole!.replaceWith(...choice.childNodes)
  }
  // Older files have only this form. In a fallback, it says again what the other one says.
  for (const pict of inside(page, 'pict')) {
    if (
      pict.parentElement?.localName !== 'r' ||
      above(pict, 'txbxContent') ||
      above(pict, 'Fallback')
    )
      continue
    const found = readVmlShape(pict)
    if (!found) continue
    const { place, text, ...look } = found
    const isFirst = above(pict, 'p') === firstParagraph
    const [x, y] = place ? placeOf(place, box, look.width, isFirst) : [0, 0]
    const shape = { ...look, id: crypto.randomUUID(), x, y, text: textOf(text, undefined) }
    take(JSON.parse(JSON.stringify(shape)), pict)
  }
  if (!shapes.length) return null
  // The orders of Word are large numbers. One in the line has none.
  const floating = shapes.filter(({ wrap }) => wrap !== 'inline')
  const orders = [...new Set(floating.map(({ order = 0 }) => order))].sort((a, b) => a - b)
  for (const shape of floating) shape.order = orders.indexOf(shape.order ?? 0)
  zip.file('word/document.xml', new XMLSerializer().serializeToString(page))
  return { file: await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' }), shapes }
}

/** Gives the converted text its shapes. */
export const putWordShapes = (html: string, shapes: DocShape[]): string =>
  html.replace(MARK, (_mark, index) => {
    const shape = shapes[Number(index)]
    if (!shape) return ''
    const value = JSON.stringify(shape).replace(/[&<>"]/g, (sign) => `&#${sign.charCodeAt(0)};`)
    return `<span data-doc-shape="${value}"></span>`
  })
