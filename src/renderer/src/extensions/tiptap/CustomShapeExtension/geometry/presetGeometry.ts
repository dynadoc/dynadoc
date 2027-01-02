/**
 * Draws the preset shapes of Office files. A shape is a list of formulas on the size of its
 * box and on its adjustments: what its yellow handles change.
 */
import { PRESETS } from './presetDefinitions'

export type Adjustments = Record<string, number>

export interface OutlinePath {
  /** An SVG path, in pixels of the box. */
  d: string
  /** 'none', or how the color of the shape changes on this part. */
  fill: string
  hasStroke: boolean
}

export interface ShapeHandle {
  x: number
  y: number
  /** The adjustments that bring the handle to a place of the box. */
  moveTo: (x: number, y: number) => Adjustments
}

export interface Geometry {
  paths: OutlinePath[]
  handles: ShapeHandle[]
  /** Where the text of the shape goes. */
  textBox: { left: number; top: number; right: number; bottom: number }
}

interface Preset {
  adjustments: Adjustments
  guides: [name: string, formula: string[]][]
  handles: string[][]
  textBox: string[]
  paths: { width: number; height: number; fill: string; hasStroke: boolean; commands: string[] }[]
}

/** Angles are in 60000ths of a degree. */
const DEGREE = 60000
const TURN = 360 * DEGREE
const toRadians = (angle: number): number => (angle / DEGREE / 180) * Math.PI
const toAngle = (radians: number): number => ((radians * 180) / Math.PI) * DEGREE

const parsed = new Map<string, Preset>()
const parts = (text: string, sign: string): string[] => (text ? text.split(sign) : [])

function presetOf(name: string): Preset | null {
  const known = parsed.get(name)
  if (known) return known
  if (!Object.hasOwn(PRESETS, name)) return null
  const [adjustments, guides, handles, textBox, paths] = PRESETS[name].split('|')
  const preset: Preset = {
    adjustments: Object.fromEntries(
      parts(adjustments, ';').map((entry) => {
        const [id, value] = entry.split(' ')
        return [id, Number(value)]
      })
    ),
    guides: parts(guides, ';').map((entry) => {
      const [id, ...formula] = entry.split(' ')
      return [id, formula]
    }),
    handles: parts(handles, ';').map((handle) => handle.split(' ')),
    textBox: textBox.split(' '),
    paths: parts(paths, ';').map((path) => {
      const [look, commands] = path.split(':')
      const [width, height, fill, stroke] = look.split(',')
      return {
        width: Number(width),
        height: Number(height),
        fill,
        hasStroke: stroke !== '0',
        commands: commands.split(' ')
      }
    })
  }
  parsed.set(name, preset)
  return preset
}

export const hasPreset = (name: string): boolean => Object.hasOwn(PRESETS, name)
/** A preset by its name in any case: some files write it their own way. */
export const presetNamed = (name?: string | null): string | undefined =>
  name ? Object.keys(PRESETS).find((id) => id.toLowerCase() === name.toLowerCase()) : undefined
export const defaultAdjustments = (name: string): Adjustments => presetOf(name)?.adjustments ?? {}

type Values = Record<string, number>
const read = (values: Values, name: string): number =>
  values[name] ?? (Number.isFinite(Number(name)) ? Number(name) : 0)

function calculate([sign, ...names]: string[], values: Values): number {
  const [a = 0, b = 0, c = 0] = names.map((name) => read(values, name))
  switch (sign) {
    case '*/':
      return c ? (a * b) / c : 0
    case '+-':
      return a + b - c
    case '+/':
      return c ? (a + b) / c : 0
    case '?:':
      return a > 0 ? b : c
    case 'abs':
      return Math.abs(a)
    case 'at2':
      return toAngle(Math.atan2(b, a))
    case 'cat2':
      return a * Math.cos(Math.atan2(c, b))
    case 'sat2':
      return a * Math.sin(Math.atan2(c, b))
    case 'cos':
      return a * Math.cos(toRadians(b))
    case 'sin':
      return a * Math.sin(toRadians(b))
    case 'tan':
      return a * Math.tan(toRadians(b))
    case 'max':
      return Math.max(a, b)
    case 'min':
      return Math.min(a, b)
    case 'mod':
      return Math.hypot(a, b, c)
    case 'pin':
      return b < a ? a : b > c ? c : b
    case 'sqrt':
      return Math.sqrt(Math.max(0, a))
    default:
      return a
  }
}

function evaluate(
  preset: Preset,
  width: number,
  height: number,
  adjustments: Adjustments = {}
): Values {
  const short = Math.min(width, height)
  const values: Values = {
    l: 0,
    t: 0,
    r: width,
    b: height,
    w: width,
    h: height,
    hc: width / 2,
    vc: height / 2,
    ss: short,
    ls: Math.max(width, height),
    cd2: TURN / 2,
    cd4: TURN / 4,
    cd8: TURN / 8,
    '3cd4': (TURN * 3) / 4,
    '3cd8': (TURN * 3) / 8,
    '5cd8': (TURN * 5) / 8,
    '7cd8': (TURN * 7) / 8
  }
  for (const part of [2, 3, 4, 5, 6, 8, 10, 12, 16, 32]) {
    values[`wd${part}`] = width / part
    values[`hd${part}`] = height / part
    values[`ssd${part}`] = short / part
  }
  for (const [name, value] of Object.entries(preset.adjustments)) {
    values[name] = adjustments[name] ?? value
  }
  for (const [name, formula] of preset.guides) values[name] = calculate(formula, values)
  return values
}

const round = (value: number): number => Math.round(value * 100) / 100 || 0

function draw(
  { commands, width, height }: Preset['paths'][number],
  values: Values,
  box: { width: number; height: number }
): string {
  // Some paths count in units of their own.
  const [sx, sy] = [width ? box.width / width : 1, height ? box.height / height : 1]
  const d: string[] = []
  let [x, y, startX, startY] = [0, 0, 0, 0]
  let i = 0
  const next = (): number => read(values, commands[i++])
  const point = (): [number, number] => {
    x = next() * sx
    y = next() * sy
    return [round(x), round(y)]
  }
  while (i < commands.length) {
    const command = commands[i++]
    if (command === 'Z') {
      d.push('Z')
      ;[x, y] = [startX, startY]
    } else if (command === 'A') {
      const [rx, ry, start, sweep] = [next() * sx, next() * sy, next(), next()]
      // The angles are those one sees in the box of the path, before it is stretched to the
      // shape: on an ellipse, they are not those of its equation.
      const at = (angle: number): [number, number] => {
        const turn = toRadians(angle)
        const real = Math.atan2(
          (rx / (sx || 1)) * Math.sin(turn),
          (ry / (sy || 1)) * Math.cos(turn)
        )
        return [rx * Math.cos(real), ry * Math.sin(real)]
      }
      const [fromX, fromY] = at(start)
      const [centerX, centerY] = [x - fromX, y - fromY]
      // An arc of SVG cannot be a whole turn.
      const steps = Math.abs(sweep) >= TURN - 1 ? 2 : 1
      const part = Math.max(-TURN, Math.min(TURN, sweep)) / steps
      for (let step = 1; step <= steps; step++) {
        const [dx, dy] = at(start + part * step)
        ;[x, y] = [centerX + dx, centerY + dy]
        const isLarge = Math.abs(part) > TURN / 2 ? 1 : 0
        d.push(
          `A${round(Math.abs(rx))} ${round(Math.abs(ry))} 0 ${isLarge} ${part > 0 ? 1 : 0} ${round(x)} ${round(y)}`
        )
      }
    } else {
      const count = command === 'Q' ? 2 : command === 'C' ? 3 : 1
      d.push(command + Array.from({ length: count }, () => point().join(' ')).join(' '))
      if (command === 'M') [startX, startY] = [x, y]
    }
  }
  return d.join('')
}

/** An adjustment without an end can go this far. */
const FAR = 100_000_000
const limit = (values: Values, name: string, fallback: number): number =>
  name === '-' ? fallback : Math.max(-FAR, Math.min(FAR, read(values, name)))

/** The adjustment that puts what `measure` gives at `target`: it grows or falls steadily. */
function solve(
  measure: (value: number) => number,
  target: number,
  now: number,
  least: number,
  most: number
): number {
  const clamp = (value: number): number => Math.max(least, Math.min(most, value))
  let [before, value] = [clamp(now), clamp(now + 1000)]
  if (before === value) value = clamp(now - 1000)
  let [missBefore, miss] = [measure(before) - target, measure(value) - target]
  for (let i = 0; i < 12 && Math.abs(miss) > 0.05; i++) {
    const slope = (miss - missBefore) / (value - before)
    if (!Number.isFinite(slope) || !slope) break
    ;[before, missBefore] = [value, miss]
    value = clamp(value - miss / slope)
    miss = measure(value) - target
    if (value === before) break
  }
  return Math.round(Math.abs(miss) <= Math.abs(missBefore) ? value : before)
}

function handlesOf(
  preset: Preset,
  values: Values,
  width: number,
  height: number,
  adjustments: Adjustments
): ShapeHandle[] {
  return preset.handles.map(([kind, ref1, min1, max1, ref2, min2, max2, px, py]) => {
    const at = (name: string, value: number): [number, number] => {
      const next = evaluate(preset, width, height, { ...adjustments, [name]: value })
      return [read(next, px), read(next, py)]
    }
    const now = (name: string): number => adjustments[name] ?? preset.adjustments[name] ?? 0
    const moveTo = (x: number, y: number): Adjustments => {
      const moved: Adjustments = { ...adjustments }
      const set = (
        name: string,
        min: string,
        max: string,
        target: number,
        measure: (place: [number, number]) => number
      ): void => {
        if (name === '-') return
        moved[name] = solve(
          (value) => measure(at(name, value)),
          target,
          now(name),
          limit(values, min, -FAR),
          limit(values, max, FAR)
        )
      }
      if (kind === 'xy') {
        set(ref1, min1, max1, x, (place) => place[0])
        set(ref2, min2, max2, y, (place) => place[1])
        return moved
      }
      const [cx, cy] = [width / 2, height / 2]
      const far = ([ax, ay]: [number, number]): number => Math.hypot(ax - cx, ay - cy)
      set(ref1, min1, max1, far([x, y]), far)
      if (ref2 !== '-') {
        const angle = (toAngle(Math.atan2(y - cy, x - cx)) + TURN) % TURN
        const [least, most] = [limit(values, min2, 0), limit(values, max2, TURN)]
        // A range may be around zero: -10 degrees is there, and 350 is not.
        const near = angle > most && angle - TURN >= least ? angle - TURN : angle
        moved[ref2] = Math.round(Math.max(least, Math.min(most, near)))
        // Most angles are those of the handle. Some are measured from another one.
        const off = (value: number): number => {
          const [ax, ay] = at(ref2, value)
          const gap = toAngle(Math.atan2(ay - cy, ax - cx)) - angle
          return ((((gap + TURN / 2) % TURN) + TURN) % TURN) - TURN / 2
        }
        if (Math.abs(off(moved[ref2])) > 2 * DEGREE) {
          moved[ref2] = solve(off, 0, now(ref2), least, most)
        }
      }
      return moved
    }
    return { x: read(values, px), y: read(values, py), moveTo }
  })
}

/** What a preset looks like in a box of this size. */
export function geometryOf(
  name: string,
  width: number,
  height: number,
  adjustments: Adjustments = {}
): Geometry {
  const preset = presetOf(name) ?? presetOf('rect')!
  const values = evaluate(preset, width, height, adjustments)
  const [left, top, right, bottom] = preset.textBox.map((side) => read(values, side))
  return {
    paths: preset.paths.map((path) => ({
      d: draw(path, values, { width, height }),
      fill: path.fill,
      hasStroke: path.hasStroke
    })),
    handles: handlesOf(preset, values, width, height, adjustments),
    textBox: { left, top, right, bottom }
  }
}

/** Every line of a shape as one path. */
export const outlineOf = (
  name: string,
  width: number,
  height: number,
  adjustments?: Adjustments
): string =>
  geometryOf(name, width, height, adjustments)
    .paths.map(({ d }) => d)
    .join('')
