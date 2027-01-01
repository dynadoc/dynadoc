/**
 * How a table is drawn on the page.
 *
 * The end of a page is a float in the text, and a box that lays out its own content, as a
 * real table does, cannot go around it. So each row is a grid of its own that can move to
 * the next page. A cell over more rows is placed on the first and the last of them.
 */
import type { Node as DocNode } from '@tiptap/pm/model'
import type { EditorView, NodeView, ViewMutationRecord } from '@tiptap/pm/view'
import { TableMap } from '@tiptap/pm/tables'
import { columnWidths, linesOf } from './tableGrid'
import type { Borders } from './tableCommands'
import {
  asText,
  cellStyle,
  isSafe,
  lineWidth,
  SAVED_AS,
  SIDES,
  tableAttributes,
  tablePlaceStyle
} from './tableStyle'

export const TABLE_CLASS = 'doc-table'
export const SPAN_CLASS = 'is-high'
/** The first rows, shown again. */
export const REPEAT_CLASS = 'doc-table-repeat'

const views = new WeakMap<Node, TableView>()
export const tableViewOf = (dom: Node | null): TableView | undefined =>
  dom ? views.get(dom) : undefined

export class TableView implements NodeView {
  dom = document.createElement('div')
  contentDOM = document.createElement('table')
  private drawn = ''
  private frame = 0
  private columns = 0

  constructor(
    public node: DocNode,
    private view: EditorView,
    /** Rows that start a page show the first ones above them. */
    private onLayout: (view: TableView) => void
  ) {
    this.contentDOM.className = 'table-plus'
    this.dom.className = TABLE_CLASS
    this.dom.append(this.contentDOM)
    views.set(this.dom, this)
    this.draw()
  }

  update(node: DocNode): boolean {
    if (node.type !== this.node.type) return false
    this.node = node
    this.draw()
    return true
  }

  private draw(): void {
    const { attrs } = this.node
    const looks = tableAttributes(attrs)
    const place = tablePlaceStyle(attrs)
    if (isSafe(attrs.borderColor)) place['--table-border-color'] = attrs.borderColor
    if (attrs.borderWidth) {
      place['--table-border-width'] = `${parseFloat(String(attrs.borderWidth)) || 1}px`
    }
    if (isSafe(attrs.shadingColor)) place['--table-shading-color'] = attrs.shadingColor
    if (isSafe(attrs.cellPadding)) place['--table-cell-padding'] = attrs.cellPadding
    const widths = columnWidths(this.node)
    const drawn = JSON.stringify([looks, place, widths])
    if (drawn !== this.drawn) {
      this.drawn = drawn
      for (const name of Object.values(SAVED_AS)) {
        if (looks[name]) this.dom.setAttribute(name, looks[name])
        else this.dom.removeAttribute(name)
      }
      const measured = Array.from(this.dom.style).filter((name) => name.startsWith('--need-'))
      const kept = Object.fromEntries(
        measured.map((name) => [name, this.dom.style.getPropertyValue(name)])
      )
      this.dom.style.cssText = asText({ ...place, ...kept })
      this.showWidths(widths)
    }
    this.scheduleLayout()
  }

  /** Shows widths before they are part of the document. */
  showWidths(widths: number[]): void {
    const total = widths.reduce((all, width) => all + width, 0)
    this.dom.style.setProperty(
      '--columns',
      widths.map((width) => `minmax(0, ${width}fr)`).join(' ')
    )
    const lines = linesOf(widths)
    lines.forEach((at, i) => this.dom.style.setProperty(`--x${i}`, `${(at / total) * 100}%`))
    for (let i = lines.length; i <= this.columns; i++) this.dom.style.removeProperty(`--x${i}`)
    this.columns = widths.length
  }

  get rows(): HTMLElement[] {
    return [...this.contentDOM.children].filter(
      (row): row is HTMLElement => row instanceof HTMLElement && row.tagName === 'TR'
    )
  }

  /** What is on the screen is larger or smaller than the page. */
  get zoom(): number {
    return this.dom.getBoundingClientRect().width / this.dom.offsetWidth || 1
  }

  private scheduleLayout(): void {
    const isHigh = TableMap.get(this.node).map.length !== countCells(this.node)
    if (!isHigh && !this.node.firstChild?.attrs.repeatHeader) return
    this.requestLayout()
  }

  requestLayout(): void {
    cancelAnimationFrame(this.frame)
    this.frame = requestAnimationFrame(() => {
      if (!this.dom.isConnected || this.view.isDestroyed) return
      this.fitHighCells()
      this.onLayout(this)
    })
  }

  /** The last row of a high cell gets the room that its text needs. */
  private fitHighCells(): void {
    const rows = this.rows
    const zoom = this.zoom
    const need = new Map<number, number>()
    for (const cell of this.contentDOM.querySelectorAll<HTMLElement>(`.${SPAN_CLASS}`)) {
      if (cell.closest(`.${TABLE_CLASS}`) !== this.dom) continue
      const first = rows.indexOf(cell.parentElement!)
      const last = first + (cell as HTMLTableCellElement).rowSpan - 1
      const [start, end] = [cell.firstElementChild, cell.lastElementChild]
      if (first < 0 || !rows[last] || !start || !end) continue
      const style = getComputedStyle(cell)
      const around =
        parseFloat(style.paddingTop) +
        parseFloat(style.paddingBottom) +
        parseFloat(style.borderTopWidth) +
        parseFloat(style.borderBottomWidth)
      const text = (end.getBoundingClientRect().bottom - start.getBoundingClientRect().top) / zoom
      const above =
        (rows[last].getBoundingClientRect().top - rows[first].getBoundingClientRect().top) / zoom
      need.set(last, Math.max(need.get(last) ?? 0, Math.ceil(text + around - above)))
    }
    for (const name of Array.from(this.dom.style).filter((other) => other.startsWith('--need-'))) {
      if (!need.has(Number(name.slice(7)))) this.dom.style.removeProperty(name)
    }
    need.forEach((height, row) => {
      const value = `${Math.max(0, height)}px`
      const name = `--need-${row}`
      if (this.dom.style.getPropertyValue(name) !== value) this.dom.style.setProperty(name, value)
    })
  }

  ignoreMutation(mutation: ViewMutationRecord): boolean {
    if (mutation.type === 'selection') return false
    return mutation.type === 'attributes' || !this.contentDOM.contains(mutation.target)
  }

  /** The handles are for the mouse only. */
  stopEvent(event: Event): boolean {
    const target = event.target as Element | null
    return (
      !!target?.closest?.('.table-controls') &&
      !event.type.startsWith('drag') &&
      event.type !== 'drop'
    )
  }

  destroy(): void {
    cancelAnimationFrame(this.frame)
  }
}

function countCells(table: DocNode): number {
  let count = 0
  table.forEach((row) => row.forEach((cell) => (count += (cell.attrs.colspan as number) || 1)))
  return count
}

export function rowView(node: DocNode): NodeView {
  const dom = document.createElement('tr')
  const draw = ({ attrs, content }: DocNode): void => {
    // The thickest line under the row, for the paper.
    const lines = content.content.map((cell) => lineWidth(cell.attrs.borders?.bottom) ?? 0)
    const line = Math.max(0, ...lines)
    if (line > 1) dom.style.setProperty('--row-line', `${line}px`)
    else dom.style.removeProperty('--row-line')
    if (attrs.height) dom.style.setProperty('--row-height', `${attrs.height}px`)
    else dom.style.removeProperty('--row-height')
    dom.classList.toggle('is-exact', attrs.heightRule === 'exact')
  }
  draw(node)
  return {
    dom,
    contentDOM: dom,
    update(next) {
      if (next.type !== node.type) return false
      node = next
      draw(next)
      return true
    },
    // Its height is shown while it is dragged.
    ignoreMutation: (mutation) => mutation.type === 'attributes'
  }
}

const VERTICAL: Record<string, string> = { middle: 'center', bottom: 'end' }

export function cellView(node: DocNode): NodeView {
  const dom = document.createElement(node.type.name === 'tableHeader' ? 'th' : 'td')
  let own: string[] = []
  const draw = ({ attrs }: DocNode): void => {
    const style = cellStyle(attrs)
    delete style['vertical-align']
    const borders = (attrs.borders ?? {}) as Borders
    for (const side of SIDES) {
      const width = lineWidth(borders[side])
      if (width !== null) style[`--line-${side}`] = `${width}px`
    }
    const inside = VERTICAL[attrs.verticalAlign as string]
    if (inside) style['align-content'] = inside
    if (attrs.colspan > 1) style['--span'] = String(attrs.colspan)
    if (isSafe(attrs.diagonalColor)) style['--diagonal'] = attrs.diagonalColor
    // Only its own: the place of the cell is in the same style.
    for (const name of own) if (!(name in style)) dom.style.removeProperty(name)
    own = Object.keys(style)
    for (const name of own) dom.style.setProperty(name, style[name])
    dom.colSpan = attrs.colspan || 1
    dom.rowSpan = attrs.rowspan || 1
    if (attrs.diagonal) dom.dataset.diagonal = attrs.diagonal
    else delete dom.dataset.diagonal
    // The text is what the formula gives.
    dom.toggleAttribute('data-formula', !!attrs['data-excel-table-raw'])
  }
  draw(node)
  return {
    dom,
    contentDOM: dom,
    update(next) {
      if (next.type !== node.type) return false
      if (next.attrs !== node.attrs) draw(next)
      node = next
      return true
    }
  }
}
