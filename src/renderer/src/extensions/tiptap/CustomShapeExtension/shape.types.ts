import type { JSONContent } from '@tiptap/core'
import type { LineEnd } from './geometry/catalogue'
import type { Adjustments } from './geometry/presetGeometry'

export type ShapeDash = 'solid' | 'dash' | 'dot' | 'dashDot' | 'longDash'
/** How the text goes around a shape. */
export type ShapeWrap = 'inline' | 'square' | 'topBottom' | 'behind' | 'front'

/** What a shape looks like, wherever it is: in a text, a header, a slide or a design. */
export interface ShapeLook {
  /** A preset of Office files, by its name. */
  preset: string
  adjust?: Adjustments
  /** A line drawn by hand, in a box of this size. It replaces the preset. */
  path?: { d: string; width: number; height: number }
  fill?: string
  stroke?: string
  strokeWidth?: number
  dash?: ShapeDash
  start?: LineEnd
  end?: LineEnd
  flipH?: boolean
  flipV?: boolean
  opacity?: number
  effect?: 'shadow' | 'glow'
}

/** A shape of the text. Its place is counted from its paragraph. */
export interface DocShape extends ShapeLook {
  id: string
  x: number
  y: number
  width: number
  height: number
  /** In degrees. */
  angle?: number
  wrap: ShapeWrap
  /** The higher ones are over the others. */
  order?: number
  /** Shapes of a group are selected and moved together. */
  group?: string
  text?: JSONContent
  isTextBox?: boolean
}

export const SHAPE_NODE = 'docShape'
