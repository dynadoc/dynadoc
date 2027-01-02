/** The shapes of a header or footer: their outline, and what Word calls them. */
import { presetName } from '../CustomShapeExtension/geometry/catalogue'
import { hasPreset, outlineOf } from '../CustomShapeExtension/geometry/presetGeometry'

export interface EdgeShape {
  id: string
  name: string
  /** The preset geometry of Word. */
  word: string
  /** The outline in a box of this size, as an SVG path. */
  path: (width: number, height: number) => string
  /** A line has no inside. */
  isOpen?: boolean
  /** One of the gallery: it is painted and written as in the text. */
  isPreset?: boolean
}

/** Corners given in parts of the box. */
const corners =
  (...points: [number, number][]) =>
  (width: number, height: number): string =>
    `M${points.map(([x, y]) => `${round(x * width)} ${round(y * height)}`).join('L')}Z`

const round = (value: number): number => Math.round(value * 100) / 100

const star = (count: number, inner: number): [number, number][] =>
  Array.from({ length: count * 2 }, (_, i) => {
    const angle = (Math.PI * i) / count - Math.PI / 2
    const radius = i % 2 ? inner / 2 : 0.5
    return [0.5 + radius * Math.cos(angle), 0.5 + radius * Math.sin(angle)]
  })

const rounded = (width: number, height: number): string => {
  const r = Math.min(width, height) / 6
  return `M${r} 0H${width - r}A${r} ${r} 0 0 1 ${width} ${r}V${height - r}A${r} ${r} 0 0 1 ${width - r} ${height}H${r}A${r} ${r} 0 0 1 0 ${height - r}V${r}A${r} ${r} 0 0 1 ${r} 0Z`
}
const ellipse = (width: number, height: number): string => {
  const [a, b] = [width / 2, height / 2]
  return `M0 ${b}A${a} ${b} 0 1 1 ${width} ${b}A${a} ${b} 0 1 1 0 ${b}Z`
}
const doubleArrow = (width: number, height: number): string => {
  const [middle, head] = [height / 2, Math.min(12, width / 2)]
  return `${arrow(width, height)}M${head} ${middle - head / 2}L0 ${middle}L${head} ${middle + head / 2}`
}
const arrow = (width: number, height: number): string => {
  const [middle, head] = [height / 2, Math.min(12, width / 2)]
  return `M0 ${middle}H${width}M${width - head} ${middle - head / 2}L${width} ${middle}L${width - head} ${middle + head / 2}`
}

export const EDGE_SHAPES: EdgeShape[] = [
  {
    id: 'line',
    name: 'Line',
    word: 'line',
    path: (w, h) => `M0 ${h / 2}H${w}`,
    isOpen: true
  },
  { id: 'arrow', name: 'Arrow', word: 'straightConnector1', path: arrow, isOpen: true },
  {
    id: 'double-arrow',
    name: 'Double arrow',
    word: 'straightConnector1',
    path: doubleArrow,
    isOpen: true
  },
  { id: 'rectangle', name: 'Rectangle', word: 'rect', path: (w, h) => `M0 0H${w}V${h}H0Z` },
  { id: 'rounded', name: 'Rounded rectangle', word: 'roundRect', path: rounded },
  { id: 'ellipse', name: 'Ellipse', word: 'ellipse', path: ellipse },
  { id: 'triangle', name: 'Triangle', word: 'triangle', path: corners([0.5, 0], [1, 1], [0, 1]) },
  {
    id: 'diamond',
    name: 'Diamond',
    word: 'diamond',
    path: corners([0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5])
  },
  {
    id: 'parallelogram',
    name: 'Parallelogram',
    word: 'parallelogram',
    path: corners([0.25, 0], [1, 0], [0.75, 1], [0, 1])
  },
  {
    id: 'hexagon',
    name: 'Hexagon',
    word: 'hexagon',
    path: corners([0.25, 0], [0.75, 0], [1, 0.5], [0.75, 1], [0.25, 1], [0, 0.5])
  },
  {
    id: 'chevron',
    name: 'Chevron',
    word: 'chevron',
    path: corners([0, 0], [0.75, 0], [1, 0.5], [0.75, 1], [0, 1], [0.25, 0.5])
  },
  {
    id: 'block-arrow',
    name: 'Block arrow',
    word: 'rightArrow',
    path: corners([0, 0.25], [0.6, 0.25], [0.6, 0], [1, 0.5], [0.6, 1], [0.6, 0.75], [0, 0.75])
  },
  { id: 'star', name: 'Star', word: 'star5', path: corners(...star(5, 0.4)) }
]

export const shapeOf = (id: string): EdgeShape =>
  EDGE_SHAPES.find((shape) => shape.id === id) ??
  (hasPreset(id)
    ? {
        id,
        name: presetName(id),
        word: id,
        path: (width, height) => outlineOf(id, width, height),
        isPreset: true
      }
    : undefined) ??
  EDGE_SHAPES.find((shape) => shape.id === 'rectangle')!
