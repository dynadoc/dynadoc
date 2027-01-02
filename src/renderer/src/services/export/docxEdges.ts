/**
 * A header or a footer as Word writes it: its text, the line beside it, and its
 * shapes, text boxes and pictures at their place on the page.
 */
import type { JSONContent } from '@tiptap/core'
import { shapeOf } from '../../extensions/tiptap/CustomPaginationExtension/edgeShapes'
import { shapeLookXml } from '../../extensions/tiptap/CustomShapeExtension/shapeXml'
import type {
  EdgeLine,
  EdgeObject,
  EdgePart
} from '../../extensions/tiptap/CustomPaginationExtension/headersFooters'
import type { PageEdge } from '../../extensions/tiptap/CustomPaginationExtension/pageNumbers'

/** The parts of Word's files that a header names. */
export const EDGE_NAMESPACES = [
  'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"',
  'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"',
  'xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"',
  'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"',
  'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"',
  'xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"',
  'xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"'
].join(' ')

/** Keeps a picture in the file. Gives the name of its relationship. */
export type AddPicture = (bytes: Uint8Array, extension: 'png' | 'jpeg' | 'gif') => string

const EMU_PER_PIXEL = 9525
export const emu = (pixels: number): number => Math.round(pixels * EMU_PER_PIXEL)

export const escapeXml = (text: string): string =>
  text.replace(/[&<>"]/g, (sign) => `&#${sign.charCodeAt(0)};`)

/** A color as Word has it, six hexadecimal digits. */
export function wordColor(color: unknown): string | null {
  if (typeof color !== 'string') return null
  const hex = /^#([0-9a-f]{3,8})$/i.exec(color)?.[1]
  if (hex) {
    const full = hex.length < 6 ? [...hex.slice(0, 3)].map((digit) => digit + digit).join('') : hex
    return full.slice(0, 6).toUpperCase()
  }
  const parts = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/.exec(color)?.slice(1)
  return (
    parts
      ?.map((part) => Math.min(255, Number(part)).toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase() ?? null
  )
}

// ── Text ─────────────────────────────────────────────────────────────────────

const PIXELS_PER_POINT = 96 / 72
const TEXT_SIZE = 16
/** In parts of the size of the text, as browsers do. */
const HEADING_SIZES = [2, 1.5, 1.17, 1, 0.83, 0.67]

function pixels(size: unknown): number | null {
  const [, value, unit] = /^([\d.]+)(px|pt|em|rem)?$/.exec(String(size ?? '')) ?? []
  if (!value) return null
  const scale = unit === 'pt' ? PIXELS_PER_POINT : unit?.endsWith('em') ? TEXT_SIZE : 1
  return Number(value) * scale
}

/** What Word writes for these looks of a text. */
export function textStyle(marks: JSONContent['marks'], level?: number): string {
  const markOf = (name: string): Record<string, unknown> | undefined => {
    const mark = marks?.find(({ type }) => type === name)
    return mark && (mark.attrs ?? {})
  }
  const style = markOf('textStyle') ?? {}
  const font = String(style.fontFamily ?? '')
    .split(',')[0]
    .replace(/["']/g, '')
    .trim()
  const size = pixels(style.fontSize) ?? TEXT_SIZE * (level ? HEADING_SIZES[level - 1] : 1)
  const weight = String(style.fontWeight ?? (level ? 'bold' : ''))
  const decoration = String(style.textDecoration ?? '')
  const link = markOf('link')
  const color = wordColor(style.color) ?? (link ? '0563C1' : null)
  const paint = wordColor(markOf('highlight')?.color) ?? wordColor(style.backgroundColor)
  const isMarked = !!markOf('highlight') && !paint
  const isUnderlined = !!markOf('underline') || !!link || decoration.includes('underline')
  const lift = { super: 'superscript', sub: 'subscript' }[String(style.verticalAlign)]
  return [
    font && `<w:rFonts w:ascii="${escapeXml(font)}" w:hAnsi="${escapeXml(font)}"/>`,
    (/bold/.test(weight) || Number(weight) >= 600) && '<w:b/>',
    style.fontStyle === 'italic' && '<w:i/>',
    decoration.includes('line-through') && '<w:strike/>',
    color && `<w:color w:val="${color}"/>`,
    `<w:sz w:val="${Math.max(2, Math.round((size / PIXELS_PER_POINT) * 2))}"/>`,
    isUnderlined && '<w:u w:val="single"/>',
    (paint || isMarked) && `<w:shd w:val="clear" w:color="auto" w:fill="${paint ?? 'FFFF00'}"/>`,
    lift && `<w:vertAlign w:val="${lift}"/>`
  ]
    .filter(Boolean)
    .join('')
}

/** How a field asks for its numerals. */
const FIELD_FORMATS: Record<string, string> = {
  decimal: 'Arabic',
  'upper-roman': 'ROMAN',
  'lower-roman': 'roman',
  'upper-alpha': 'ALPHABETIC',
  'lower-alpha': 'alphabetic',
  ordinal: 'Ordinal',
  words: 'CardText',
  'ordinal-words': 'OrdText'
}

function run(node: JSONContent, level?: number): string {
  const style = `<w:rPr>${textStyle(node.marks, level)}</w:rPr>`
  if (node.type === 'hardBreak') return `<w:r>${style}<w:br/></w:r>`
  if (node.type === 'pageField') {
    const name = node.attrs?.field === 'pages' ? 'NUMPAGES' : 'PAGE'
    const format = FIELD_FORMATS[node.attrs?.format ?? 'decimal']
    const code = format ? `${name} \\* ${format}` : name
    return `<w:fldSimple w:instr=" ${code} "><w:r>${style}<w:t>1</w:t></w:r></w:fldSimple>`
  }
  if (!node.text) return ''
  return `<w:r>${style}<w:t xml:space="preserve">${escapeXml(node.text)}</w:t></w:r>`
}

const SIDES: Record<string, string> = {
  left: 'left',
  center: 'center',
  right: 'right',
  justify: 'both'
}

export function paragraph(block: JSONContent, border: string, before: string): string {
  const level = block.type === 'heading' ? Number(block.attrs?.level) || 1 : undefined
  const side = SIDES[block.attrs?.textAlign]
  const properties = [
    border,
    '<w:spacing w:before="0" w:after="0"/>',
    side && `<w:jc w:val="${side}"/>`
  ]
  const runs = (block.content ?? []).map((node) => run(node, level))
  return `<w:p><w:pPr>${properties.filter(Boolean).join('')}</w:pPr>${before}${runs.join('')}</w:p>`
}

const WORD_LINES: Record<EdgeLine['style'], string> = {
  solid: 'single',
  dashed: 'dashed',
  dotted: 'dotted',
  double: 'double',
  'thick-thin': 'thickThinSmallGap',
  'thin-thick': 'thinThickSmallGap'
}

function lineBorder({ style, width, color }: EdgeLine, edge: PageEdge): string {
  const side = edge === 'header' ? 'bottom' : 'top'
  // In eighths of a point; both lines of a double one count.
  const lines = style === 'thick-thin' || style === 'thin-thick' ? 3 : 1
  const size = Math.min(96, Math.max(2, Math.round((width * lines * 8) / PIXELS_PER_POINT)))
  const paint = wordColor(color) ?? 'auto'
  return `<w:pBdr><w:${side} w:val="${WORD_LINES[style]}" w:sz="${size}" w:space="1" w:color="${paint}"/></w:pBdr>`
}

// ── Shapes ───────────────────────────────────────────────────────────────────

/** Where the corners of a shape are, for those that Word measures by the shorter side. */
function adjustments({ shape, width, height }: EdgeObject): string {
  const part = (of: number): number =>
    Math.round((of * width * 100000) / Math.max(1, Math.min(width, height)))
  const values: Record<string, [string, number][]> = {
    parallelogram: [['adj', part(0.25)]],
    hexagon: [
      ['adj', part(0.25)],
      ['vf', 115470]
    ],
    chevron: [['adj', part(0.25)]],
    'block-arrow': [
      ['adj1', 50000],
      ['adj2', part(0.4)]
    ]
  }
  const guides = (values[shape] ?? [])
    .map(([name, value]) => `<a:gd name="${name}" fmla="val ${value}"/>`)
    .join('')
  return `<a:avLst>${guides}</a:avLst>`
}

function geometry(object: EdgeObject, isPicture: boolean): string {
  const { width, height, angle, stroke, strokeWidth = 1, opacity } = object
  const shape = shapeOf(object.shape)
  const alpha =
    opacity === undefined || opacity === 1 ? '' : `<a:alpha val="${Math.round(opacity * 100000)}"/>`
  const paint = (color: string): string =>
    `<a:solidFill><a:srgbClr val="${color}">${alpha}</a:srgbClr></a:solidFill>`
  const fill = shape.isOpen ? null : wordColor(object.fill)
  const line = strokeWidth ? wordColor(stroke) : null
  const turn = angle ? ` rot="${Math.round(((angle % 360) + 360) % 360) * 60000}"` : ''
  if (shape.isPreset && !isPicture) {
    const { fill: inside, start, end } = object
    const look = { preset: shape.id, fill: inside, stroke, strokeWidth, opacity, start, end }
    return `<a:xfrm${turn}><a:off x="0" y="0"/><a:ext cx="${emu(width)}" cy="${emu(height)}"/></a:xfrm>${shapeLookXml(look, width, height)}`
  }
  return [
    `<a:xfrm${turn}><a:off x="0" y="0"/><a:ext cx="${emu(width)}" cy="${shape.isOpen ? 0 : emu(height)}"/></a:xfrm>`,
    `<a:prstGeom prst="${shape.word}">${adjustments(object)}</a:prstGeom>`,
    isPicture ? '' : fill ? paint(fill) : '<a:noFill/>',
    line
      ? `<a:ln w="${emu(strokeWidth)}">${paint(line)}${object.shape === 'double-arrow' ? '<a:headEnd type="arrow"/>' : ''}${/arrow$/.test(object.shape) && shape.isOpen ? '<a:tailEnd type="arrow"/>' : ''}</a:ln>`
      : '<a:ln><a:noFill/></a:ln>'
  ].join('')
}

function pictureOf(data: string): { bytes: Uint8Array; extension: 'png' | 'jpeg' | 'gif' } | null {
  const [, type, code] = /^data:image\/(png|jpe?g|gif);base64,(.+)$/i.exec(data) ?? []
  if (!code) return null
  const bytes = Uint8Array.from(atob(code), (sign) => sign.charCodeAt(0))
  const extension = type.toLowerCase().replace('jpg', 'jpeg') as 'png' | 'jpeg' | 'gif'
  return { bytes, extension }
}

function drawing(object: EdgeObject, id: number, addPicture: AddPicture): string {
  const { width, height, isInFront } = object
  const { isOpen } = shapeOf(object.shape)
  const picture = object.picture ? pictureOf(object.picture) : null
  if (object.picture && !picture) return ''
  const kind = picture ? 'picture' : 'wordprocessingShape'
  const name = picture ? `Picture ${id}` : object.text ? `Text Box ${id}` : `Shape ${id}`
  const look = geometry(object, !!picture)
  let inside: string
  if (picture) {
    const relation = addPicture(picture.bytes, picture.extension)
    inside = `<pic:pic><pic:nvPicPr><pic:cNvPr id="${id}" name="${name}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${relation}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr>${look}</pic:spPr></pic:pic>`
  } else {
    const text = object.text?.content?.length
      ? `<wps:txbx><w:txbxContent>${object.text.content.map((block) => paragraph(block, '', '')).join('')}</w:txbxContent></wps:txbx>`
      : ''
    inside = `<wps:wsp><wps:cNvSpPr/><wps:spPr>${look}</wps:spPr>${text}<wps:bodyPr lIns="${emu(6)}" tIns="${emu(3)}" rIns="${emu(6)}" bIns="${emu(3)}" anchor="ctr"/></wps:wsp>`
  }
  const uri = picture
    ? 'http://schemas.openxmlformats.org/drawingml/2006/picture'
    : `http://schemas.microsoft.com/office/word/2010/${kind}`
  // A line is in the middle of its box here, and is its own box in Word.
  const [y, depth] = isOpen ? [object.y + height / 2, 0] : [object.y, height]
  const place = (axis: 'H' | 'V', at: number): string =>
    `<wp:position${axis} relativeFrom="page"><wp:posOffset>${emu(at)}</wp:posOffset></wp:position${axis}>`
  const anchor = `<w:drawing><wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="${id}" behindDoc="${isInFront ? 0 : 1}" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/>${place('H', object.x)}${place('V', y)}<wp:extent cx="${emu(width)}" cy="${emu(depth)}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapNone/><wp:docPr id="${id}" name="${name}"/><wp:cNvGraphicFramePr/><a:graphic><a:graphicData uri="${uri}">${inside}</a:graphicData></a:graphic></wp:anchor></w:drawing>`
  return picture
    ? `<w:r>${anchor}</w:r>`
    : `<w:r><mc:AlternateContent><mc:Choice Requires="wps">${anchor}</mc:Choice></mc:AlternateContent></w:r>`
}

/** The paragraphs of a header or a footer. `firstId` counts its objects in the file. */
export function edgeXml(
  part: EdgePart,
  edge: PageEdge,
  firstId: number,
  addPicture: AddPicture
): string {
  const objects = (part.objects ?? []).map((object, i) => drawing(object, firstId + i, addPicture))
  const blocks = part.content?.content ?? []
  if (!blocks.length && !part.line && !objects.length) return ''
  const shown = blocks.length ? blocks : [{ type: 'paragraph' }]
  const beside = edge === 'header' ? shown.length - 1 : 0
  return shown
    .map((block, i) =>
      paragraph(
        block,
        part.line && i === beside ? lineBorder(part.line, edge) : '',
        i ? '' : objects.join('')
      )
    )
    .join('')
}
