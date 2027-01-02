/**
 * Draws a header or a footer: a light copy without an editor, one for each page.
 * Everything is placed from the edges of the page, so a shape can be anywhere on it.
 */
import type { JSONContent } from '@tiptap/core'
import { DOMSerializer, Node as PMNode, type Schema } from '@tiptap/pm/model'
import { shapeSvg } from '../CustomShapeExtension/paintShape'
import { shapeOf } from './edgeShapes'
import {
  DEFAULT_DISTANCE,
  isEmptyPart,
  type EdgeLine,
  type EdgeObject,
  type EdgePart,
  type HeadersFooters
} from './headersFooters'
import type { PageEdge } from './pageNumbers'

const SVG = 'http://www.w3.org/2000/svg'
const TEXT_LINE = 20

/** The distance of the text from the edge of the page. A small margin has it in its middle. */
export function edgeDistance(settings: HeadersFooters, edge: PageEdge, band: number): number {
  const set = edge === 'header' ? settings.headerTop : settings.footerBottom
  return set ?? Math.min(DEFAULT_DISTANCE, Math.max(4, Math.round((band - TEXT_LINE) / 2)))
}

/** The text as it is in the editor, without its tools. */
export function drawText(schema: Schema, content?: JSONContent): DocumentFragment | null {
  if (!content) return null
  try {
    const node = PMNode.fromJSON(schema, content)
    const text = DOMSerializer.fromSchema(schema).serializeFragment(node.content)
    // A line without words is as high as the others.
    for (const block of (text as DocumentFragment).querySelectorAll('p, h1, h2, h3, h4, h5, h6')) {
      if (!block.childNodes.length) block.append(document.createElement('br'))
    }
    return text as DocumentFragment
  } catch (error) {
    console.warn('A header or footer has a text this version cannot read', error)
    return null
  }
}

function drawOutline(object: EdgeObject): Element {
  const { width, height, fill, stroke, strokeWidth = 1 } = object
  const shape = shapeOf(object.shape)
  if (shape.isPreset) {
    const box = document.createElement('div')
    const { start, end } = object
    const look = { preset: shape.id, fill, stroke, strokeWidth, start, end }
    box.innerHTML = shapeSvg(look, width, height)
    return box.firstElementChild!
  }
  const svg = document.createElementNS(SVG, 'svg')
  svg.setAttribute('width', String(width))
  svg.setAttribute('height', String(height))
  const path = document.createElementNS(SVG, 'path')
  path.setAttribute('d', shape.path(width, height))
  path.setAttribute('fill', shape.isOpen || !fill ? 'none' : fill)
  path.setAttribute('stroke', stroke ?? 'none')
  path.setAttribute('stroke-width', String(strokeWidth))
  path.setAttribute('stroke-linejoin', 'round')
  svg.append(path)
  return svg
}

/** What is inside the box of an object. */
export function fillObject(box: HTMLElement, object: EdgeObject, schema: Schema): void {
  const inside: Node[] = []
  if (object.picture) {
    const picture = document.createElement('img')
    picture.src = object.picture
    picture.alt = ''
    picture.draggable = false
    if (object.shape !== 'rectangle') {
      picture.style.clipPath = `path('${shapeOf(object.shape).path(object.width, object.height)}')`
    }
    inside.push(picture)
  }
  if (object.stroke || object.fill || !object.picture) inside.push(drawOutline(object))
  const text = drawText(schema, object.text)
  if (text) {
    const words = document.createElement('div')
    words.className = 'edge-words'
    words.append(text)
    inside.push(words)
  }
  box.replaceChildren(...inside)
}

/** The box of an object, from the top left corner of the page. */
export function placeObject(box: HTMLElement, object: EdgeObject): void {
  const { x, y, width, height, angle, opacity } = object
  box.style.left = `${x}px`
  box.style.top = `${y}px`
  box.style.width = `${width}px`
  box.style.height = `${height}px`
  box.style.transform = angle ? `rotate(${angle}deg)` : ''
  box.style.opacity = opacity === undefined ? '' : String(opacity)
}

export function drawLine(line: EdgeLine): HTMLElement {
  const { style, width, color = 'currentColor' } = line
  const rule = document.createElement('div')
  rule.className = 'edge-line'
  if (style === 'thick-thin' || style === 'thin-thick') {
    const [top, bottom] = style === 'thick-thin' ? [width * 2, width] : [width, width * 2]
    rule.style.boxSizing = 'content-box'
    rule.style.height = `${Math.max(1, width)}px`
    rule.style.borderTop = `${top}px solid ${color}`
    rule.style.borderBottom = `${bottom}px solid ${color}`
  } else {
    // Under three pixels, a double line is one line.
    rule.style.borderTop = `${style === 'double' ? Math.max(3, width * 3) : width}px ${style} ${color}`
  }
  return rule
}

/**
 * The copy that goes in the pages. The text is a block at the side of the page
 * edge, and the objects are in a box of the size of the page.
 */
export function drawPart(part: EdgePart, edge: PageEdge, schema: Schema): HTMLElement {
  const root = document.createElement('div')
  root.className = `edge-part is-${edge}`
  const text = document.createElement('div')
  text.className = 'edge-text'
  const words = isEmptyPart({ content: part.content }) ? null : drawText(schema, part.content)
  if (part.line && edge === 'footer') text.append(drawLine(part.line))
  if (words) text.append(words)
  if (part.line && edge === 'header') text.append(drawLine(part.line))
  if (text.childNodes.length) root.append(text)

  for (const isInFront of [false, true]) {
    const objects = (part.objects ?? []).filter((object) => !!object.isInFront === isInFront)
    if (!objects.length) continue
    const layer = document.createElement('div')
    layer.className = `edge-objects ${isInFront ? 'is-front' : 'is-behind'}`
    for (const object of objects) {
      const box = document.createElement('div')
      box.className = 'edge-object'
      placeObject(box, object)
      fillObject(box, object, schema)
      layer.append(box)
    }
    root.append(layer)
  }
  return root
}
