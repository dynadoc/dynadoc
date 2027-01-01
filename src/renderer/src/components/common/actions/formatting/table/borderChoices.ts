import type { BorderPlace } from '../../../../../extensions/tiptap/CustomTableExtension/tableCommands'

export const BORDER_STYLES = ['solid', 'dashed', 'dotted', 'double']
/** In points, as people know them, and in pixels. A double line needs three to be seen. */
export const BORDER_WIDTHS: [number, number][] = [
  [0.5, 1],
  [1, 1.5],
  [1.5, 2],
  [2.25, 3],
  [3, 4],
  [4.5, 6],
  [6, 8]
]

export const BORDER_LIST: [BorderPlace, string][] = [
  ['bottom', 'Bottom Border'],
  ['top', 'Top Border'],
  ['left', 'Left Border'],
  ['right', 'Right Border'],
  ['none', 'No Border'],
  ['all', 'All Borders'],
  ['outside', 'Outside Borders'],
  ['inside', 'Inside Borders'],
  ['insideHorizontal', 'Inside Horizontal Border'],
  ['insideVertical', 'Inside Vertical Border']
]

/** A square with a cross: the lines that are meant are dark. */
export function borderIcon(where: BorderPlace | 'down' | 'up'): string {
  const lines: [string, string[]][] = [
    ['M2 2h12', ['top', 'outside', 'all']],
    ['M14 2v12', ['right', 'outside', 'all']],
    ['M2 14h12', ['bottom', 'outside', 'all']],
    ['M2 2v12', ['left', 'outside', 'all']],
    ['M2 8h12', ['insideHorizontal', 'inside', 'all']],
    ['M8 2v12', ['insideVertical', 'inside', 'all']]
  ]
  const isDiagonal = where === 'down' || where === 'up'
  const paths = lines
    .filter(([, places]) => !isDiagonal || places.includes('outside'))
    .map(([path, places]) => {
      const isOn = isDiagonal || places.includes(where)
      return `<path d="${path}" ${isOn ? 'stroke-width="1.4"' : 'stroke-dasharray="1 1.4" opacity=".55"'}/>`
    })
  if (isDiagonal) paths.push(`<path d="${where === 'down' ? 'M2 2l12 12' : 'M2 14 14 2'}"/>`)
  return `<svg viewBox="0 0 16 16" style="width:16px!important;height:16px!important" fill="none" stroke="currentColor">${paths.join('')}</svg>`
}
