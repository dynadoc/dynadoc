/**
 * What the mouse can do with a table: its lines are dragged, and the table that is
 * pointed at, or that has the cursor, shows its handles. There is one set of handles for
 * the whole document. It goes from table to table, so more tables cost nothing.
 */
import { Extension } from '@tiptap/core'
import type { Node as DocNode } from '@tiptap/pm/model'
import { NodeSelection, Plugin, PluginKey, TextSelection, type Command } from '@tiptap/pm/state'
import { CellSelection, TableMap } from '@tiptap/pm/tables'
import type { EditorView } from '@tiptap/pm/view'
import {
  drawLine,
  eraseSide,
  insertColumns,
  insertRows,
  setRowHeights,
  sizeColumns,
  tablePlace
} from './tableCommands'
import { columnWidths } from './tableGrid'
import { TABLE_CLASS, tableViewOf, type TableView } from './tableView'

/** How near a line has to be, and how far the handles are from the table. */
const NEAR = 4
const AROUND = 40
const LEAST_WIDTH = 16
const LEAST_HEIGHT = 12

export type TableMode = 'draw' | 'erase' | null
interface ControlState {
  mode: TableMode
  hasGridlines: boolean
}
const controlsKey = new PluginKey<ControlState>('tableControls')

export const tableMode = (view: EditorView): TableMode =>
  controlsKey.getState(view.state)?.mode ?? null
export const hasGridlines = (view: EditorView): boolean =>
  controlsKey.getState(view.state)?.hasGridlines ?? false
export const setControls = (view: EditorView, change: Partial<ControlState>): void =>
  view.dispatch(view.state.tr.setMeta(controlsKey, change).setMeta('addToHistory', false))

interface Shown {
  view: TableView
  table: DocNode
  pos: number
}
type Side = 'left' | 'right' | 'top' | 'bottom'
/** A line that can be dragged: the one after a column or row. Before the first one it is -1. */
interface Edge {
  axis: 'x' | 'y'
  index: number
  side: Side
  cellPos: number
  cell: HTMLElement
}
type Pointing =
  | { kind: 'edge'; edge: Edge }
  | { kind: 'column' | 'row' | 'cell'; index: number; cellPos: number }
  | null

const sumOf = (values: number[]): number => values.reduce((all, value) => all + value, 0)

/** How wide what is in each column is, on one line. */
export function naturalWidths(shown: TableView): number[] {
  const map = TableMap.get(shown.node)
  const widths = Array<number>(map.width).fill(LEAST_WIDTH)
  shown.dom.classList.add('is-measured')
  shown.rows.forEach((row, y) => {
    let x = 0
    for (const cell of row.querySelectorAll<HTMLTableCellElement>(':scope > :is(td, th)')) {
      while (
        y > 0 &&
        x < map.width &&
        map.map[y * map.width + x] === map.map[(y - 1) * map.width + x]
      )
        x++
      if (cell.colSpan === 1) widths[x] = Math.max(widths[x], Math.ceil(cell.offsetWidth) + 1)
      x += cell.colSpan
    }
  })
  shown.dom.classList.remove('is-measured')
  return widths
}

/** The room a table can take: the page, or the cell it is in. */
export function roomOf({ dom }: TableView): number {
  const style = getComputedStyle(dom.parentElement!)
  return (
    dom.parentElement!.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
  )
}

export function shownTable(view: EditorView, pos: number): Shown | null {
  const table = view.state.doc.nodeAt(pos)
  const shown = tableViewOf(view.nodeDOM(pos))
  return table && shown ? { view: shown, table, pos } : null
}

export const rowHeights = (shown: TableView): number[] => {
  const { zoom } = shown
  return shown.rows.map((row) => row.getBoundingClientRect().height / zoom)
}

class Controls {
  private dom = document.createElement('div')
  private line = document.createElement('div')
  private shown: Shown | null = null
  private hovered: TableView | null = null
  private pointing: Pointing = null
  private stopDrag: (() => void) | null = null
  private events = new AbortController()

  constructor(private view: EditorView) {
    this.dom.className = 'table-controls'
    this.dom.contentEditable = 'false'
    this.line.className = 'table-line'
    const add = (name: string, title: string): HTMLButtonElement => {
      const button = document.createElement('button')
      button.type = 'button'
      button.tabIndex = -1
      button.className = `table-${name}`
      button.title = title
      button.setAttribute('aria-label', title)
      this.dom.append(button)
      return button
    }
    const names = labelsOf()
    const move = add('move', names.move)
    move.draggable = true
    const column = add('add-column', names.column)
    const row = add('add-row', names.row)
    const size = add('size', names.size)
    this.dom.append(this.line)

    const { signal } = this.events
    move.addEventListener('mousedown', () => this.selectAll(), { signal })
    // The press gives the keys to the button. It cannot be stopped: that would stop a move.
    move.addEventListener('click', () => view.focus(), { signal })
    move.addEventListener('dragstart', (event) => this.startMove(event), { signal })
    column.addEventListener('click', () => this.addAtEnd('x'), { signal })
    row.addEventListener('click', () => this.addAtEnd('y'), { signal })
    size.addEventListener('mousedown', (event) => this.dragSize(event), { signal })
    for (const button of [column, row, size]) {
      button.addEventListener('mousedown', (event) => event.preventDefault(), { signal })
    }
    const page = view.dom
    page.addEventListener('mousemove', (event) => this.point(event), { signal, passive: true })
    page.addEventListener('mouseleave', () => this.leave(), { signal })
    // Before the editor puts the cursor there.
    page.addEventListener('mousedown', (event) => this.press(event), { signal, capture: true })
    page.addEventListener('dblclick', (event) => this.fitColumn(event), { signal, capture: true })
    document.addEventListener(
      'keydown',
      (event) => {
        if (event.key === 'Escape' && tableMode(view)) setControls(view, { mode: null })
      },
      { signal }
    )
  }

  update(): void {
    if (this.stopDrag) return
    this.show()
  }

  destroy(): void {
    this.stopDrag?.()
    this.events.abort()
    this.dom.remove()
  }

  /** The table of the mouse, else the one of the cursor. */
  private show(): void {
    const { view } = this
    const place = view.editable ? tablePlace(view.state) : null
    let next: Shown | null = null
    if (view.editable && this.hovered?.dom.isConnected) {
      const pos = view.posAtDOM(this.hovered.dom, 0) - 1
      next = shownTable(view, pos)
    }
    next ??= place && shownTable(view, place.pos)
    this.shown = next
    if (!next) this.dom.remove()
    else if (this.dom.parentElement !== next.view.dom) next.view.dom.append(this.dom)
  }

  private leave(): void {
    if (this.stopDrag) return
    this.hovered = null
    this.setPointing(null)
    this.show()
  }

  private setPointing(next: Pointing): void {
    this.pointing = next
    const cursor = !next
      ? ''
      : next.kind === 'edge'
        ? `size-${next.edge.axis}`
        : `pick-${next.kind}`
    if (this.view.dom.dataset.tableCursor !== cursor) {
      if (cursor) this.view.dom.dataset.tableCursor = cursor
      else delete this.view.dom.dataset.tableCursor
    }
    this.line.hidden = next?.kind !== 'edge'
    if (next?.kind === 'edge') this.placeLine(next.edge)
  }

  private placeLine({ cell, side, axis }: Edge, moved = 0): void {
    if (!this.shown) return
    const { dom, zoom } = this.shown.view
    const [table, box] = [dom.getBoundingClientRect(), cell.getBoundingClientRect()]
    const at = side === 'left' || side === 'right' ? box[side] - table.left : box[side] - table.top
    this.line.dataset.axis = axis
    this.line.style.setProperty('--at', `${at / zoom + moved}px`)
  }

  private point(event: MouseEvent, isPressed = false): void {
    if (this.stopDrag || (event.buttons && !isPressed) || !this.view.editable) return
    const target = event.target as Element
    if (target.closest('.table-controls')) return
    const cell = target.closest<HTMLElement>('td, th')
    const dom = cell?.closest(`.${TABLE_CLASS}`) ?? this.nearTable(event)
    const hovered = tableViewOf(dom) ?? null
    if (hovered !== this.hovered) {
      this.hovered = hovered
      this.show()
    }
    this.setPointing(hovered && this.shown ? this.find(event, cell) : null)
  }

  /** The handles are beside the table: on the way to them it is still the one. */
  private nearTable({ clientX: x, clientY: y }: MouseEvent): Element | null {
    const last = this.shown?.view.dom
    if (!last?.isConnected) return null
    const box = last.getBoundingClientRect()
    const isNear =
      x > box.left - AROUND &&
      x < box.right + AROUND &&
      y > box.top - AROUND &&
      y < box.bottom + AROUND
    return isNear ? last : null
  }

  private find({ clientX: x, clientY: y }: MouseEvent, inside: HTMLElement | null): Pointing {
    const { view, table, pos } = this.shown!
    const box = view.dom.getBoundingClientRect()
    let cell = inside
    if (
      !cell ||
      cell.closest(`.${TABLE_CLASS}`) !== view.dom ||
      cell.closest('.doc-table-repeat')
    ) {
      // Just outside of the table.
      const clamp = (value: number, from: number, to: number): number =>
        Math.min(Math.max(value, from), to)
      const [px, py] = [
        clamp(x, box.left + 2, box.right - 3),
        clamp(y, box.top + 2, box.bottom - 3)
      ]
      if (Math.hypot(x - px, y - py) > 12) return null
      const under = document.elementFromPoint(px, py)?.closest<HTMLElement>('td, th')
      cell = under?.closest(`.${TABLE_CLASS}`) === view.dom ? under : null
    }
    if (!cell) return null
    // The line under the table is a text to click in, and not a part of the table.
    if (y > box.bottom + NEAR || x > box.right + NEAR) return null
    const cellPos = this.view.posAtDOM(cell, 0) - 1
    const map = TableMap.get(table)
    const offset = cellPos - pos - 1
    if (!map.map.includes(offset)) return null
    const rect = map.findCell(offset)
    const own = cell.getBoundingClientRect()
    const edge = (axis: 'x' | 'y', side: Side, index: number): Pointing => ({
      kind: 'edge',
      edge: { axis, side, index, cellPos, cell: cell! }
    })
    if (Math.abs(x - own.right) <= NEAR) return edge('x', 'right', rect.right - 1)
    if (Math.abs(x - own.left) <= NEAR) return edge('x', 'left', rect.left - 1)
    if (Math.abs(y - own.bottom) <= NEAR) return edge('y', 'bottom', rect.bottom - 1)
    if (y < box.top) return { kind: 'column', index: rect.left, cellPos }
    if (x < box.left) return { kind: 'row', index: rect.top, cellPos }
    if (rect.top > 0 && Math.abs(y - own.top) <= NEAR - 1) return edge('y', 'top', rect.top - 1)
    if (x - own.left < 7) return { kind: 'cell', index: 0, cellPos }
    return null
  }

  private press(event: MouseEvent): void {
    if (event.button !== 0 || !this.view.editable) return
    if ((event.target as Element).closest('.table-controls')) return
    const mode = tableMode(this.view)
    if (mode) {
      if (mode === 'erase') this.erase(event)
      else this.draw(event)
      event.preventDefault()
      event.stopPropagation()
      return
    }
    this.point(event, true)
    const { pointing } = this
    if (!pointing || !this.shown) return
    // The second click of two is not a drag.
    if (pointing.kind === 'edge' && event.detail < 2) this.dragEdge(event, pointing.edge)
    else if (pointing.kind !== 'edge') this.pick(event, pointing)
    event.preventDefault()
    event.stopPropagation()
  }

  /** Selects a column, a row or a cell, and the next ones while the mouse goes on. */
  private pick(
    event: MouseEvent,
    { kind, cellPos }: Exclude<Pointing, null | { kind: 'edge' }>
  ): void {
    const { view } = this
    const select = (to: number): void => {
      const { doc, tr } = view.state
      const [from, head] = [doc.resolve(cellPos), doc.resolve(to)]
      const selection =
        kind === 'column'
          ? CellSelection.colSelection(from, head)
          : kind === 'row'
            ? CellSelection.rowSelection(from, head)
            : new CellSelection(from, head)
      if (!selection.eq(view.state.selection)) view.dispatch(tr.setSelection(selection))
    }
    select(cellPos)
    view.focus()
    const table = this.shown!.view
    this.drag(event, (move) => {
      const box = table.dom.getBoundingClientRect()
      const x = Math.min(Math.max(move.clientX, box.left + 2), box.right - 3)
      const y = Math.min(Math.max(move.clientY, box.top + 2), box.bottom - 3)
      const cell = document.elementFromPoint(x, y)?.closest('td, th')
      if (cell?.closest(`.${TABLE_CLASS}`) === table.dom && !cell.closest('.doc-table-repeat')) {
        select(view.posAtDOM(cell, 0) - 1)
      }
    })
  }

  private drag(
    event: MouseEvent,
    move: (event: MouseEvent) => void,
    end?: (event: MouseEvent) => void
  ): void {
    event.preventDefault()
    const events = new AbortController()
    this.stopDrag = () => {
      events.abort()
      this.stopDrag = null
      this.view.dom.classList.remove('is-table-dragged')
    }
    this.view.dom.classList.add('is-table-dragged')
    const { signal } = events
    window.addEventListener('mousemove', move, { signal })
    window.addEventListener(
      'mouseup',
      (up) => {
        this.stopDrag?.()
        end?.(up)
        this.show()
      },
      { signal, capture: true }
    )
  }

  private run(command: Command): void {
    command(this.view.state, this.view.dispatch)
    this.view.focus()
  }

  private dragEdge(event: MouseEvent, edge: Edge): void {
    if (edge.axis === 'x') this.dragColumn(event, edge)
    else this.dragRow(event, edge)
  }

  /** The two columns beside the line change. With Shift, all that is after it moves. */
  private dragColumn(event: MouseEvent, edge: Edge): void {
    const { view: shown, pos, table } = this.shown!
    const { zoom } = shown
    const room = roomOf(shown)
    const whole = shown.dom.offsetWidth
    const before = columnWidths(table).map((share) => (share * whole) / 100)
    const indent = Number(table.attrs.tableIndent) || 0
    const isCentered = !!table.attrs.tableAlign && table.attrs.tableAlign !== 'left'
    const { index } = edge
    let next = before
    let left = indent
    this.placeLine(edge)
    this.drag(
      event,
      (move) => {
        let by = (move.clientX - event.clientX) / zoom
        next = [...before]
        if (index < 0) {
          by = Math.max(isCentered ? whole - room : -indent, Math.min(by, before[0] - LEAST_WIDTH))
          next[0] = before[0] - by
          left = isCentered ? indent : indent + by
        } else {
          const isLast = index === before.length - 1
          const isAlone = isLast || move.shiftKey
          const most = isAlone ? room - whole - left : before[index + 1] - LEAST_WIDTH
          by = Math.max(LEAST_WIDTH - before[index], Math.min(by, most))
          next[index] = before[index] + by
          if (!isAlone) next[index + 1] = before[index + 1] - by
        }
        shown.showWidths(next)
        const width = sumOf(next)
        if (Math.abs(width - whole) > 0.1) shown.dom.style.width = `${(width / room) * 100}%`
        if (left !== indent) shown.dom.style.marginLeft = `${left}px`
        this.placeLine(edge)
      },
      () => {
        this.setPointing(null)
        if (next === before) return
        const { tr } = this.view.state
        sizeColumns(tr, pos, next, room)
        if (left !== indent) tr.setNodeAttribute(pos, 'tableIndent', Math.round(left) || null)
        this.view.dispatch(tr)
      }
    )
  }

  private dragRow(event: MouseEvent, edge: Edge): void {
    const { view: shown, pos } = this.shown!
    const { zoom } = shown
    const row = shown.rows[edge.index]
    if (!row) return
    const before = row.getBoundingClientRect().height / zoom
    const saved = row.style.getPropertyValue('--row-height')
    let height = before
    this.placeLine(edge)
    this.drag(
      event,
      (move) => {
        height = Math.max(LEAST_HEIGHT, before + (move.clientY - event.clientY) / zoom)
        row.style.setProperty('--row-height', `${height}px`)
        this.placeLine(edge)
      },
      () => {
        this.setPointing(null)
        row.style.setProperty('--row-height', saved)
        if (Math.abs(height - before) < 1) return
        this.run(setRowHeights(pos, new Map([[edge.index, height]])))
      }
    )
  }

  /** The corner: every column and every row gets its part. */
  private dragSize(event: MouseEvent): void {
    if (event.button !== 0 || !this.shown) return
    const { view: shown, pos, table } = this.shown
    const { zoom } = shown
    const room = roomOf(shown)
    const [width, height] = [shown.dom.offsetWidth, shown.dom.offsetHeight]
    const heights = rowHeights(shown)
    const total = sumOf(heights)
    const least = LEAST_WIDTH * columnWidths(table).length
    const left = Number(table.attrs.tableIndent) || 0
    let [wide, high] = [width, height]
    const saved = shown.dom.style.width
    this.drag(
      event,
      (move) => {
        wide = Math.min(room - left, Math.max(least, width + (move.clientX - event.clientX) / zoom))
        high = Math.max(
          LEAST_HEIGHT * heights.length,
          height + (move.clientY - event.clientY) / zoom
        )
        shown.dom.style.width = `${(wide / room) * 100}%`
        const by = (high - height) / total
        shown.rows.forEach((row, i) => {
          row.style.setProperty('--row-height', `${heights[i] * (1 + by)}px`)
        })
      },
      () => {
        shown.dom.style.width = saved
        if (wide === width && high === height) return
        const tableWidth = Math.min(100, Math.round((wide / room) * 1e5) / 1e3)
        const by = (high - height) / total
        const next = new Map(heights.map((value, i) => [i, Math.round(value * (1 + by))]))
        const { state, dispatch } = this.view
        setRowHeights(pos, Math.abs(by * total) < 2 ? new Map() : next)(state, (tr) =>
          dispatch.call(this.view, tr.setNodeAttribute(pos, 'tableWidth', tableWidth))
        )
      }
    )
  }

  /** Two clicks on a line make the column as wide as what is in it. */
  private fitColumn(event: MouseEvent): void {
    if (this.pointing?.kind !== 'edge' || this.pointing.edge.axis !== 'x' || !this.shown) return
    event.preventDefault()
    event.stopPropagation()
    const { view: shown, pos, table } = this.shown
    const index = Math.max(0, this.pointing.edge.index)
    const room = roomOf(shown)
    const widths = columnWidths(table).map((share) => (share * shown.dom.offsetWidth) / 100)
    const others = sumOf(widths) - widths[index]
    widths[index] = Math.min(naturalWidths(shown)[index], room - others)
    const { tr } = this.view.state
    sizeColumns(tr, pos, widths, room)
    this.view.dispatch(tr)
  }

  private selectAll(): void {
    if (!this.shown) return
    const { state } = this.view
    this.view.focus()
    this.view.dispatch(state.tr.setSelection(CellSelection.create(state.doc, ...this.ends())))
  }

  private ends(): [number, number] {
    const { table, pos } = this.shown!
    const { map } = TableMap.get(table)
    return [pos + 1 + map[0], pos + 1 + map[map.length - 1]]
  }

  private startMove(event: DragEvent): void {
    if (!this.shown || !event.dataTransfer) return
    const { state } = this.view
    const selection = NodeSelection.create(state.doc, this.shown.pos)
    this.view.dispatch(state.tr.setSelection(selection))
    const slice = selection.content()
    event.dataTransfer.effectAllowed = 'copyMove'
    event.dataTransfer.setData('text/html', this.view.serializeForClipboard(slice).dom.innerHTML)
    event.dataTransfer.setDragImage(this.shown.view.dom, 0, 0)
    this.view.dragging = { slice, move: !event.altKey }
  }

  private addAtEnd(axis: 'x' | 'y'): void {
    if (!this.shown) return
    const { state } = this.view
    const [, last] = this.ends()
    const selected = state.apply(state.tr.setSelection(CellSelection.create(state.doc, last)))
    const command = axis === 'x' ? insertColumns('after') : insertRows('after')
    command(selected, (tr) => {
      const next = this.view.state.tr
      tr.steps.forEach((step) => next.step(step))
      const { $head } = tr.selection
      this.view.dispatch(next.setSelection(TextSelection.near(next.doc.resolve($head.pos))))
    })
    this.view.focus()
  }

  /* ---- Draw and erase ---- */

  private erase(event: MouseEvent): void {
    this.point(event, true)
    if (this.pointing?.kind !== 'edge' || !this.shown) return
    const { cellPos, side } = this.pointing.edge
    this.run(eraseSide(this.shown.pos, cellPos, side))
    this.setPointing(null)
  }

  private draw(event: MouseEvent): void {
    const cell = (event.target as Element).closest<HTMLElement>('td, th')
    const dom = cell?.closest(`.${TABLE_CLASS}`)
    const sketch = document.createElement('div')
    sketch.className = 'table-sketch'
    document.body.append(sketch)
    const { clientX: x, clientY: y } = event
    let axis: 'x' | 'y' | null = null
    const box = cell?.getBoundingClientRect()
    const place = (left: number, top: number, width: number, height: number): void => {
      Object.assign(sketch.style, {
        left: `${left}px`,
        top: `${top}px`,
        width: `${width}px`,
        height: `${height}px`
      })
    }
    this.drag(
      event,
      (move) => {
        const [dx, dy] = [move.clientX - x, move.clientY - y]
        if (!box) {
          place(Math.min(x, move.clientX), Math.min(y, move.clientY), Math.abs(dx), Math.abs(dy))
          return
        }
        if (Math.hypot(dx, dy) < 5) return
        axis = Math.abs(dx) > Math.abs(dy) ? 'y' : 'x'
        if (axis === 'x') place(x, box.top, 0, box.height)
        else place(box.left, y, box.width, 0)
      },
      (up) => {
        sketch.remove()
        if (cell && box && dom && axis) {
          const at = axis === 'x' ? (x - box.left) / box.width : (y - box.top) / box.height
          const pos = this.view.posAtDOM(dom, 0) - 1
          const cellPos = this.view.posAtDOM(cell, 0) - 1
          this.run(drawLine(pos, cellPos, axis, Math.min(0.95, Math.max(0.05, at))))
        } else if (!cell && Math.abs(up.clientX - x) > 20 && Math.abs(up.clientY - y) > 10) {
          this.drawTable(x, y, Math.abs(up.clientX - x), Math.abs(up.clientY - y))
        }
      }
    )
  }

  private drawTable(x: number, y: number, width: number, height: number): void {
    const { view } = this
    const at = view.posAtCoords({ left: x, top: y })
    if (!at) return
    const $at = view.state.doc.resolve(at.pos)
    const pos = $at.depth ? $at.before(1) : at.pos
    const zoom = view.dom.getBoundingClientRect().width / view.dom.offsetWidth || 1
    const { table, tableRow, tableCell } = view.state.schema.nodes
    const room = view.dom.clientWidth
    const row = tableRow.create({ height: Math.round(height / zoom) }, tableCell.createAndFill())
    const made = table.create(
      { tableWidth: Math.min(100, Math.max(5, (width / zoom / room) * 100)) },
      row
    )
    view.dispatch(view.state.tr.insert(pos, made))
  }
}

let labelsOf = (): { move: string; column: string; row: string; size: string } => ({
  move: 'Select or move the table',
  column: 'Add a column',
  row: 'Add a row',
  size: 'Resize the table'
})
/** The words of the handles, in the language of the reader. */
export const setControlLabels = (labels: typeof labelsOf): void => void (labelsOf = labels)

export const TableControls = Extension.create({
  name: 'tableControls',
  // Before the selection of cells, which also starts with a press of the mouse.
  priority: 1000,
  addProseMirrorPlugins() {
    return [
      new Plugin<ControlState>({
        key: controlsKey,
        state: {
          init: () => ({ mode: null, hasGridlines: true }),
          apply: (tr, state) => {
            const change = tr.getMeta(controlsKey) as Partial<ControlState> | undefined
            return change ? { ...state, ...change } : state
          }
        },
        props: {
          attributes: (state): Record<string, string> => {
            const { mode, hasGridlines: isOn } = controlsKey.getState(state)!
            const names = [isOn && 'table-gridlines', mode && `is-table-${mode}`].filter(Boolean)
            return { class: names.join(' ') }
          },
          handleDOMEvents: {
            // The menu of the right button is for all the cells that are selected.
            mousedown: (view, event) => {
              const isMenu = event.button === 2 || (event.button === 0 && event.ctrlKey)
              if (!isMenu || !(view.state.selection instanceof CellSelection)) return false
              if (!(event.target as Element).closest?.('.selectedCell')) return false
              event.preventDefault()
              return true
            }
          }
        },
        view: (view) => new Controls(view)
      })
    ]
  }
})
