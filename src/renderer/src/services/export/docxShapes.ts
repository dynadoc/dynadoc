/**
 * The shapes of the text in an exported Word file. The converter knows text only,
 * so each shape leaves a mark in it, which becomes a shape of Word afterwards.
 */
import type { JSONContent } from '@tiptap/core'
import type { DocShape } from '../../extensions/tiptap/CustomShapeExtension/shape.types'
import { readShape } from '../../extensions/tiptap/CustomShapeExtension/shapeMarkup'
import { presetName } from '../../extensions/tiptap/CustomShapeExtension/geometry/catalogue'
import { shapeLookXml } from '../../extensions/tiptap/CustomShapeExtension/shapeXml'
import { EDGE_NAMESPACES, emu, escapeXml, paragraph } from './docxEdges'
import { VML_NAMESPACES, vmlShape } from './docxVml'

const markOf = (index: number): string => `DDOCSHAPE${index}X`

/** Takes the shapes out of the page, and leaves their marks. */
export function markShapes(page: Document): DocShape[] {
  const shapes: DocShape[] = []
  for (const element of page.querySelectorAll<HTMLElement>('[data-doc-shape]')) {
    const shape = readShape(element.dataset.docShape)
    if (!shape) {
      element.remove()
      continue
    }
    const mark = page.createElement('span')
    mark.textContent = markOf(shapes.length)
    shapes.push(shape)
    element.replaceWith(mark)
  }
  return shapes
}

/** A list in a shape keeps its lines. */
const linesOf = (blocks: JSONContent[] = []): JSONContent[] =>
  blocks.flatMap((block) =>
    block.type === 'paragraph' || block.type === 'heading' ? [block] : linesOf(block.content)
  )

const WRAPS: Record<DocShape['wrap'], string> = {
  inline: '',
  square: '<wp:wrapSquare wrapText="bothSides"/>',
  topBottom: '<wp:wrapTopAndBottom/>',
  behind: '<wp:wrapNone/>',
  front: '<wp:wrapNone/>'
}

export function shapeXml(shape: DocShape, id: number): string {
  const { x, y, width, height, angle = 0, flipH, flipV, wrap, order = 0, isTextBox } = shape
  const turn = angle ? ` rot="${(((Math.round(angle) % 360) + 360) % 360) * 60000}"` : ''
  const flip = `${flipH ? ' flipH="1"' : ''}${flipV ? ' flipV="1"' : ''}`
  const look = `<a:xfrm${turn}${flip}><a:off x="0" y="0"/><a:ext cx="${emu(width)}" cy="${emu(height)}"/></a:xfrm>${shapeLookXml(shape, width, height)}`
  const lines = linesOf(shape.text?.content)
  const text = lines.length
    ? `<w:txbxContent>${lines.map((line) => paragraph(line, '', '')).join('')}</w:txbxContent>`
    : ''
  const inside = `<a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:wsp><wps:cNvSpPr${isTextBox ? ' txBox="1"' : ''}/><wps:spPr>${look}</wps:spPr>${text && `<wps:txbx>${text}</wps:txbx>`}<wps:bodyPr lIns="${emu(8)}" tIns="${emu(4)}" rIns="${emu(8)}" bIns="${emu(4)}" anchor="${isTextBox ? 't' : 'ctr'}"/></wps:wsp></a:graphicData></a:graphic>`
  const name = escapeXml(`${isTextBox ? 'Text Box' : presetName(shape.preset)} ${id}`)
  const size = `<wp:extent cx="${emu(width)}" cy="${emu(height)}"/><wp:effectExtent l="0" t="0" r="0" b="0"/>`
  const label = `<wp:docPr id="${id}" name="${name}"/><wp:cNvGraphicFramePr/>`
  const place = (axis: 'H' | 'V', from: string, at: number): string =>
    `<wp:position${axis} relativeFrom="${from}"><wp:posOffset>${emu(at)}</wp:posOffset></wp:position${axis}>`
  const drawing =
    wrap === 'inline'
      ? `<wp:inline distT="0" distB="0" distL="0" distR="0">${size}${label}${inside}</wp:inline>`
      : `<wp:anchor distT="0" distB="0" distL="${emu(8)}" distR="${emu(8)}" simplePos="0" relativeHeight="${251658240 + Math.max(0, Math.round(order)) * 1024}" behindDoc="${wrap === 'behind' ? 1 : 0}" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/>${place('H', 'column', x)}${place('V', 'paragraph', y)}${size}${WRAPS[wrap]}${label}${inside}</wp:anchor>`
  return `<w:r><mc:AlternateContent><mc:Choice Requires="wps"><w:drawing>${drawing}</w:drawing></mc:Choice><mc:Fallback><w:pict>${vmlShape(shape, id, text)}</w:pict></mc:Fallback></mc:AlternateContent></w:r>`
}

const RUN = /<w:r(?:\s[^>]*)?>(?:(?!<\/w:r>)[\s\S])*?DDOCSHAPE\d+X(?:(?!<\/w:r>)[\s\S])*?<\/w:r>/g

/** Replaces the marks by the shapes, between the letters of their run. */
export function drawMarks(body: string, shapes: DocShape[]): string {
  // Higher than the numbers the converter gave.
  const first =
    1 +
    Math.max(1000, ...[...body.matchAll(/<wp:docPr id="(\d+)"/g)].map(([, id]) => Number(id) || 0))
  return body.replace(RUN, (run) => {
    const opening = run.slice(0, run.search(/<w:t[\s>]/))
    return run.replace(
      /DDOCSHAPE(\d+)X/g,
      (_mark, index) =>
        `</w:t></w:r>${shapes[index] ? shapeXml(shapes[index], first + Number(index)) : ''}${opening}<w:t xml:space="preserve">`
    )
  })
}

export async function addShapesToDocx(file: Uint8Array, shapes: DocShape[]): Promise<Uint8Array> {
  const { default: JSZip } = await import('jszip')
  const zip = await JSZip.loadAsync(file)
  const body = await zip.file('word/document.xml')?.async('string')
  if (!body) return file
  const named = drawMarks(body, shapes).replace(/<w:document\b[^>]*>/, (root) =>
    [...EDGE_NAMESPACES.split(' '), ...VML_NAMESPACES].reduce(
      (all, space) =>
        all.includes(`${space.split('=')[0]}=`) ? all : all.replace(/>$/, ` ${space}>`),
      root
    )
  )
  zip.file('word/document.xml', named)
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' })
}
