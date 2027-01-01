/**
 * The styles of the Table Style tab are rules of this application. A file for another
 * one gets what they show, cell by cell, and its first rows where HTML has them.
 */
const SIDES = ['top', 'right', 'bottom', 'left'] as const
const CELLS = ':scope > tr > :is(td, th), :scope > :is(thead, tbody) > tr > :is(td, th)'
/** `rgba(0, 0, 0, 0)` or `color(srgb 0 0 0 / 0)`. */
const isClear = (color: string): boolean => /^rgba\(.*, 0\)$|\/ 0\)$/.test(color)
const HEADER_ROWS = ':scope > tbody > tr[data-repeat-header]'

/** The exported tables and those on the screen are the same ones, in the same order. */
export function writeTableLooks(exported: ParentNode, shown: ParentNode): void {
  const drawn = shown.querySelectorAll('.doc-table > table')
  exported.querySelectorAll('table').forEach((table, index) => {
    const source = drawn[index]
    const cells = table.querySelectorAll<HTMLElement>(CELLS)
    const looks = source?.querySelectorAll<HTMLElement>(CELLS)
    // Without a style of its own or a border, a table has the lines the page gives it.
    const isPlain = table.hasAttribute('border') && !table.hasAttribute('data-style-preset')
    if (!isPlain && looks?.length === cells.length) {
      cells.forEach((cell, i) => writeLook(cell, getComputedStyle(looks[i])))
      // Its lines would be drawn around the cells that have none.
      table.removeAttribute('border')
    }
    const headers = [...table.querySelectorAll(HEADER_ROWS)]
    if (!headers.length) return
    const head = table.ownerDocument.createElement('thead')
    table.querySelector(':scope > tbody')?.before(head)
    head.append(...headers)
  })
}

function writeLook({ style }: HTMLElement, look: CSSStyleDeclaration): void {
  if (!isClear(look.backgroundColor)) style.backgroundColor = look.backgroundColor
  if (Number(look.fontWeight) >= 600) style.fontWeight = 'bold'
  style.color = look.color
  for (const side of SIDES) {
    const line = (part: string): string => look.getPropertyValue(`border-${side}-${part}`)
    const isLine = parseFloat(line('width')) > 0 && !/^(none|hidden)$/.test(line('style'))
    const isSeen = isLine && !isClear(line('color'))
    style.setProperty(
      `border-${side}`,
      isSeen ? `${line('width')} ${line('style')} ${line('color')}` : 'none'
    )
  }
}
