/** A shape in the saved document, in what is copied and in the exports: it is complete without the editor. */
import { DOMSerializer, Node as PMNode, type Schema } from '@tiptap/pm/model'
import { kindOf } from './geometry/catalogue'
import { hasPreset } from './geometry/presetGeometry'
import { shapeSvg, textBoxOf } from './paintShape'
import type { DocShape } from './shape.types'

const WRAPS = new Set(['inline', 'square', 'topBottom', 'behind', 'front'])
const isNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value)

/** Only what a shape can have: a document may come from anywhere. */
export function readShape(value: unknown): DocShape | null {
  let given = value as Partial<DocShape> | null
  if (typeof value === 'string') {
    try {
      given = JSON.parse(value)
    } catch {
      return null
    }
  }
  if (!given || typeof given !== 'object') return null
  const preset = String(given.preset ?? 'rect')
  const size = (side: unknown): number => (isNumber(side) ? Math.min(20000, Math.max(0, side)) : 96)
  const color = (text: unknown): string | undefined =>
    typeof text === 'string' && /^[#\w\s(),.%-]{1,60}$/.test(text) ? text : undefined
  const path =
    given.path &&
    /^[MLQCZ\d\s.,e+-]+$/i.test(String(given.path.d)) &&
    given.path.width &&
    given.path.height
      ? {
          d: String(given.path.d),
          width: Number(given.path.width),
          height: Number(given.path.height)
        }
      : undefined
  const next: DocShape = {
    ...given,
    id: String(given.id || crypto.randomUUID()),
    preset: hasPreset(preset) ? preset : (kindOf(preset)?.preset ?? 'rect'),
    x: isNumber(given.x) ? given.x : 0,
    y: isNumber(given.y) ? given.y : 0,
    width: size(given.width),
    height: size(given.height),
    wrap: WRAPS.has(given.wrap as string) ? given.wrap! : 'front',
    fill: color(given.fill),
    stroke: color(given.stroke),
    path
  }
  for (const key of ['strokeWidth', 'opacity', 'angle', 'order'] as const) {
    if (!isNumber(next[key])) delete next[key]
  }
  next.adjust &&= Object.fromEntries(
    Object.entries(next.adjust).filter(([, part]) => isNumber(part))
  )
  for (const key of Object.keys(next) as (keyof DocShape)[]) {
    if (next[key] === undefined) delete next[key]
  }
  return next
}

/** The text of a shape. A paragraph cannot be inside another one in a file: its lines are spans. */
export function shapeText(schema: Schema, shape: DocShape): HTMLElement | null {
  if (!shape.text) return null
  const box = document.createElement('span')
  const { left, top, width, height } = textBoxOf(shape, shape.width, shape.height)
  box.className = 'doc-shape-text'
  box.style.cssText = `position:absolute;left:${left}px;top:${top}px;width:${width}px;height:${height}px;display:flex;flex-direction:column;justify-content:${shape.isTextBox ? 'flex-start' : 'center'};box-sizing:border-box;padding:4px 8px;overflow:hidden;text-align:${shape.isTextBox ? 'start' : 'center'};line-height:1.3`
  try {
    const text = DOMSerializer.fromSchema(schema).serializeFragment(
      PMNode.fromJSON(schema, shape.text).content
    )
    for (const block of [...text.childNodes]) {
      if (!(block instanceof HTMLElement)) continue
      const level = /^H([1-6])$/.exec(block.tagName)?.[1]
      const line = document.createElement('span')
      line.style.cssText = `display:block;${block.style.cssText}${level ? `;font-weight:bold;font-size:${[2, 1.5, 1.17, 1, 0.83, 0.67][Number(level) - 1]}em` : ''}`
      line.append(...block.childNodes)
      if (!line.childNodes.length) line.append(document.createElement('br'))
      box.append(line)
    }
  } catch (error) {
    console.warn('A shape has a text this version cannot read', error)
  }
  return box
}

/** Draws the shape and its text in a box of its size. */
export function fillShape(box: HTMLElement, shape: DocShape, schema: Schema): void {
  box.innerHTML = shapeSvg(shape, shape.width, shape.height)
  const text = shapeText(schema, shape)
  if (text) box.append(text)
}

/** The order of a shape among the others, and with the text. */
export const layerOf = ({ wrap, order = 0 }: DocShape): number =>
  wrap === 'behind' ? order - 1000 : order + 2

export function shapeElement(shape: DocShape, schema: Schema): HTMLElement {
  const { x, y, width, height, angle, wrap } = shape
  const root = document.createElement('span')
  root.dataset.docShape = JSON.stringify(shape)
  const box = document.createElement('span')
  const turn = angle ? `transform:rotate(${angle}deg);` : ''
  box.style.cssText = `position:absolute;left:${wrap === 'inline' ? 0 : x}px;top:${wrap === 'inline' ? 0 : y}px;width:${width}px;height:${height}px;${turn}z-index:${layerOf(shape)}`
  const holder = {
    inline: `display:inline-block;width:${width}px;height:${height}px;vertical-align:bottom`,
    topBottom: `display:block;height:${Math.max(0, y) + height}px`,
    square: `float:left;width:${Math.max(0, x) + width + 8}px;height:${Math.max(0, y) + height}px`,
    front: 'display:inline-block;width:0;height:0;vertical-align:top',
    behind: 'display:inline-block;width:0;height:0;vertical-align:top'
  }[wrap]
  root.style.cssText = `position:relative;${holder}`
  fillShape(box, shape, schema)
  root.append(box)
  return root
}
