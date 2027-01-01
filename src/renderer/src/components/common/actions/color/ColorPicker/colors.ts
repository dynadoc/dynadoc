/**
 * The colors of the picker: the default theme of WPS with its shades, and the
 * standard and highlight colors that WPS and Word share.
 */
export const THEME_BASE = [
  '#FFFFFF',
  '#000000',
  '#E7E6E6',
  '#44546A',
  '#4874CB',
  '#EE822F',
  '#F2BA02',
  '#75BD42',
  '#30C0B4',
  '#E54C5E'
]

export const STANDARD_COLORS = [
  '#C00000',
  '#FF0000',
  '#FFC000',
  '#FFFF00',
  '#92D050',
  '#00B050',
  '#00B0F0',
  '#0070C0',
  '#002060',
  '#7030A0'
]

export const HIGHLIGHT_COLORS = [
  '#FFFF00',
  '#00FF00',
  '#00FFFF',
  '#FF00FF',
  '#0000FF',
  '#FF0000',
  '#000080',
  '#008080',
  '#008000',
  '#800080',
  '#800000',
  '#808000',
  '#808080',
  '#C0C0C0',
  '#000000'
]

export type Hsv = { h: number; s: number; v: number }

const clamp = (n: number, max = 1): number => Math.min(max, Math.max(0, n))
const byte = (n: number): string =>
  Math.round(clamp(n) * 255)
    .toString(16)
    .padStart(2, '0')
    .toUpperCase()

export const isHex = (value: string): boolean => /^#?([\da-f]{3}|[\da-f]{6})$/i.test(value.trim())

/** `#RRGGBB` for `abc`, `#abc` or `#aabbccdd`. */
export function toHex(value: string): string {
  const digits = value.trim().replace('#', '')
  const full = digits.length === 3 ? [...digits].map((c) => c + c).join('') : digits.slice(0, 6)
  return `#${full.toUpperCase()}`
}

export function toRgb(hex: string): [number, number, number] {
  const n = parseInt(toHex(hex).slice(1), 16) || 0
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

export const fromRgb = (r: number, g: number, b: number): string =>
  `#${byte(r / 255)}${byte(g / 255)}${byte(b / 255)}`

export function toHsv(hex: string): Hsv {
  const [r, g, b] = toRgb(hex).map((n) => n / 255)
  const v = Math.max(r, g, b)
  const range = v - Math.min(r, g, b)
  let h = 0
  if (range) {
    if (v === r) h = ((g - b) / range) % 6
    else if (v === g) h = (b - r) / range + 2
    else h = (r - g) / range + 4
  }
  return { h: (h * 60 + 360) % 360, s: v ? range / v : 0, v }
}

export function fromHsv({ h, s, v }: Hsv): string {
  const part = (n: number): number => {
    const k = (n + h / 60) % 6
    return v - v * s * clamp(Math.min(k, 4 - k))
  }
  return `#${byte(part(5))}${byte(part(3))}${byte(part(1))}`
}

function fromHsl(h: number, s: number, l: number): string {
  const v = l + s * Math.min(l, 1 - l)
  return fromHsv({ h, s: v ? 2 * (1 - l / v) : 0, v })
}

/** The same color with its lightness changed as Office does for a theme. */
function shade(hex: string, times: number, plus = 0): string {
  const { h, s, v } = toHsv(hex)
  const l = v * (1 - s / 2)
  const saturation = l === 0 || l === 1 ? 0 : (v - l) / Math.min(l, 1 - l)
  return fromHsl(h, saturation, clamp(l * times + plus))
}

const lighter = (...parts: number[]): [number, number][] => parts.map((n) => [n, 1 - n])
const darker = (...parts: number[]): [number, number][] => parts.map((n) => [n, 0])
const ACCENT_SHADES = [...lighter(0.2, 0.4, 0.6), ...darker(0.75, 0.5)]
const SHADES = THEME_BASE.map((_, i) => {
  if (i === 0) return darker(0.95, 0.85, 0.75, 0.65, 0.5)
  if (i === 1) return lighter(0.5, 0.65, 0.75, 0.85, 0.95)
  if (i === 2) return darker(0.9, 0.75, 0.5, 0.25, 0.1)
  return ACCENT_SHADES
})

/** Five rows of ten: each theme color from its lightest to its darkest shade. */
export const THEME_SHADES = [0, 1, 2, 3, 4].map((row) =>
  THEME_BASE.map((color, i) => shade(color, ...SHADES[i][row]))
)

export type HexCell = { x: number; y: number; color: string }

/** The honeycomb of "More colors": white in the middle, hues around it. */
export function honeycomb(rings = 6): HexCell[] {
  const cells: HexCell[] = []
  for (let row = -rings; row <= rings; row++) {
    const count = rings * 2 + 1 - Math.abs(row)
    for (let i = 0; i < count; i++) {
      const x = i - (count - 1) / 2
      const y = row * 0.866
      const distance = Math.max(Math.abs(row), Math.abs(x) + Math.abs(row) / 2) / rings
      const hue = (Math.atan2(y, x) * 180) / Math.PI + 360
      cells.push({ x, y, color: fromHsl(hue % 360, distance ? 1 : 0, 1 - distance * 0.7) })
    }
  }
  return cells
}

export const GRAYS = Array.from({ length: 15 }, (_, i) => fromHsv({ h: 0, s: 0, v: 1 - i / 14 }))
