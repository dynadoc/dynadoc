import type { LineEnd } from './geometry/catalogue'
import type { ShapeDash, ShapeWrap } from './shape.types'

export const WIDTHS = [0, 0.5, 1, 1.5, 2.25, 3, 4.5, 6]

export const WRAPS: { id: ShapeWrap; name: string }[] = [
  { id: 'inline', name: 'In line with text' },
  { id: 'square', name: 'Square' },
  { id: 'topBottom', name: 'Top and bottom' },
  { id: 'behind', name: 'Behind text' },
  { id: 'front', name: 'In front of text' }
]

export const DASHES: { id: ShapeDash; name: string }[] = [
  { id: 'solid', name: 'Solid' },
  { id: 'dash', name: 'Dashed' },
  { id: 'dot', name: 'Dotted' },
  { id: 'dashDot', name: 'Dash-dot' },
  { id: 'longDash', name: 'Long dashes' }
]

export const ENDS: { id: LineEnd; name: string }[] = [
  { id: 'none', name: 'None' },
  { id: 'arrow', name: 'Open arrow' },
  { id: 'triangle', name: 'Triangle' },
  { id: 'stealth', name: 'Stealth arrow' },
  { id: 'diamond', name: 'Diamond' },
  { id: 'oval', name: 'Oval' }
]
