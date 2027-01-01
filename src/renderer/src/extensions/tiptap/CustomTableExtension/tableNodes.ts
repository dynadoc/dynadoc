/** Tables: what they hold, how they are saved, and how they are kept in order. */
import { mergeAttributes, Node, type Attribute, type Extensions } from '@tiptap/core'
import { Table } from '@tiptap/extension-table'
import { TableCell } from '@tiptap/extension-table-cell'
import { TableHeader } from '@tiptap/extension-table-header'
import { TableRow } from '@tiptap/extension-table-row'
import { Fragment, type Node as DocNode } from '@tiptap/pm/model'
import { Plugin, PluginKey, type Command, type Transaction } from '@tiptap/pm/state'
import { goToNextCell, TableMap } from '@tiptap/pm/tables'
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view'
import {
  clearCells,
  deleteColumns,
  deleteRows,
  deleteSelectedCells,
  deleteWholeTable,
  insertColumns,
  insertRows,
  insertTable,
  mergeSelected,
  tablePlace,
  unmerge
} from './tableCommands'
import { columnWidths } from './tableGrid'
import {
  asText,
  cellStyle,
  readBorders,
  readDirection,
  SAVED_AS,
  savedStyle,
  tablePlaceStyle,
  type StyleName
} from './tableStyle'
import { cellView, REPEAT_CLASS, rowView, SPAN_CLASS, TableView } from './tableView'

const PX_PER_INCH = 96
const UNITS: Record<string, number> = {
  px: 1,
  pt: 4 / 3,
  in: PX_PER_INCH,
  cm: PX_PER_INCH / 2.54,
  mm: PX_PER_INCH / 25.4
}

/** A length of another program, in pixels. */
function pixels(value: string | null | undefined): number | null {
  const [, number, unit] = value?.trim().match(/^([\d.]+)\s*([a-z]*)$/i) ?? []
  const size = Number(number) * (UNITS[(unit || 'px').toLowerCase()] ?? NaN)
  return size > 0 ? size : null
}

/** Calls back for what is in one document and not in the other. What is the same is skipped. */
export function eachChanged(
  before: DocNode | null,
  after: DocNode,
  visit: (node: DocNode, pos: number) => boolean,
  start = 0
): void {
  if (before === after) return
  const known = new Set(before?.content.content)
  after.forEach((child, offset) => {
    if (known.has(child) || child.isTextblock || child.isLeaf) return
    const pos = start + offset
    if (!visit(child, pos)) return
    const old = before?.content.content.find((other) => other.type === child.type) ?? null
    eachChanged(old, child, visit, pos + 1)
  })
}

const isTable = (node: DocNode): boolean => node.type.name === 'table'

/* ---- Cells ---- */

const hidden = (attribute: Attribute): Attribute => ({ ...attribute, rendered: false })

const cellAttributes = {
  borders: hidden({ default: null, parseHTML: readBorders }),
  backgroundColor: hidden({
    default: null,
    parseHTML: (element: HTMLElement) =>
      element.style.backgroundColor || element.getAttribute('bgcolor') || null
  }),
  verticalAlign: hidden({
    default: null,
    parseHTML: (element: HTMLElement) => {
      const value = element.style.verticalAlign || element.getAttribute('valign')
      return value === 'middle' || value === 'bottom' ? value : null
    }
  }),
  textDirection: hidden({ default: null, parseHTML: readDirection }),
  padding: hidden({
    default: null,
    parseHTML: (element: HTMLElement) =>
      (element.hasAttribute('data-padding') && element.style.padding) || null
  }),
  noWrap: hidden({
    default: null,
    parseHTML: (element: HTMLElement) => element.style.whiteSpace === 'nowrap' || null
  }),
  diagonal: {
    default: null,
    parseHTML: (element: HTMLElement) => element.getAttribute('data-diagonal'),
    renderHTML: ({ diagonal }: Record<string, unknown>) =>
      diagonal ? { 'data-diagonal': diagonal } : {}
  },
  diagonalColor: {
    default: null,
    parseHTML: (element: HTMLElement) => element.getAttribute('data-diagonal-color'),
    renderHTML: ({ diagonalColor }: Record<string, unknown>) =>
      diagonalColor ? { 'data-diagonal-color': diagonalColor } : {}
  },
  colwidth: {
    default: null,
    parseHTML: (element: HTMLElement) => {
      const own = element.getAttribute('colwidth')?.split(',').map(Number)
      if (own?.every((width) => width > 0)) return own
      const width = pixels(element.style.width || element.getAttribute('width'))
      const span = Number(element.getAttribute('colspan')) || 1
      return width ? Array<number>(span).fill(width / span) : null
    }
  }
}

function savedCell(
  tag: string,
  attrs: Record<string, unknown>,
  html: Record<string, unknown>
): readonly [string, Record<string, unknown>, 0] {
  const style = asText(cellStyle(attrs))
  const more = { ...(style ? { style } : {}), ...(attrs.padding ? { 'data-padding': '' } : {}) }
  return [tag, mergeAttributes(html, more), 0] as const
}

const DocCell = TableCell.extend({
  addAttributes() {
    return { ...this.parent?.(), ...cellAttributes }
  },
  renderHTML({ node, HTMLAttributes }) {
    return savedCell('td', node.attrs, HTMLAttributes)
  },
  addNodeView:
    () =>
    ({ node }) =>
      cellView(node)
})

const DocHeader = TableHeader.extend({
  addAttributes() {
    return { ...this.parent?.(), ...cellAttributes }
  },
  renderHTML({ node, HTMLAttributes }) {
    return savedCell('th', node.attrs, HTMLAttributes)
  },
  addNodeView:
    () =>
    ({ node }) =>
      cellView(node)
})

const DocRow = TableRow.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      height: {
        default: null,
        parseHTML: (element: HTMLElement) => {
          const height = pixels(element.style.height || element.getAttribute('height'))
          return height && Math.round(height)
        },
        renderHTML: ({ height }) => (height ? { style: `height: ${height}px` } : {})
      },
      heightRule: {
        default: null,
        parseHTML: (element: HTMLElement) => element.getAttribute('data-height-rule'),
        renderHTML: ({ heightRule }) => (heightRule ? { 'data-height-rule': heightRule } : {})
      },
      repeatHeader: {
        default: false,
        parseHTML: (element: HTMLElement) =>
          element.hasAttribute('data-repeat-header') || element.parentElement?.tagName === 'THEAD',
        renderHTML: ({ repeatHeader }) => (repeatHeader ? { 'data-repeat-header': 'true' } : {})
      }
    }
  },
  addNodeView:
    () =>
    ({ node }) =>
      rowView(node)
})

/** How rows of a high cell were kept together. Only read: `flatten` takes the rows out. */
const OldRowGroup = Node.create({
  name: 'tableRowGroup',
  group: 'tableRowGroup',
  content: 'tableRow+',
  tableRole: 'table',
  renderHTML: () => ['tbody', 0]
})

function flatten(table: DocNode): DocNode | null {
  if (!table.content.content.some((child) => child.type.name === 'tableRowGroup')) return null
  const rows = table.content.content.flatMap((child) =>
    child.type.name === 'tableRowGroup' ? child.content.content : [child]
  )
  return table.type.create(table.attrs, Fragment.from(rows), table.marks)
}

/* ---- Tables ---- */

/** Places the cells of a table where some go over more than one row. */
function placeCells(table: DocNode, pos: number): Decoration[] {
  const map = TableMap.get(table)
  const placed: Decoration[] = []
  const anchors = new Set<number>()
  const ends = new Map<number, true>()
  const cells = [...new Set(map.map)].filter((offset) => offset > 0)
  const isHigh = cells.some((offset) => table.nodeAt(offset)!.attrs.rowspan > 1)
  if (!isHigh) return []
  for (const offset of cells) {
    const { left, right, top, bottom } = map.findCell(offset)
    const from = pos + 1 + offset
    const attrs: Record<string, string> = { style: `grid-column: ${left + 1} / ${right + 1}` }
    if (bottom - top > 1) {
      attrs.class = SPAN_CLASS
      attrs.style = `--from: var(--x${left}); --to: var(--x${right}); top: anchor(--row-${top} top); bottom: calc(anchor(--row-${bottom - 1} bottom) - var(--over, var(--line-bottom, var(--line))))`
      anchors.add(top).add(bottom - 1)
      ends.set(bottom - 1, true)
    }
    placed.push(Decoration.node(from, from + table.nodeAt(offset)!.nodeSize, attrs))
  }
  table.forEach((row, offset, index) => {
    if (!anchors.has(index)) return
    const need = ends.has(index) ? `; --need: var(--need-${index})` : ''
    const from = pos + 1 + offset
    placed.push(
      Decoration.node(from, from + row.nodeSize, { style: `anchor-name: --row-${index}${need}` })
    )
  })
  return placed
}

/** Which rows start a page, for the tables that repeat their first ones. */
interface Repeats {
  pos: number
  rows: number[]
}
interface Drawn {
  cells: DecorationSet
  repeats: DecorationSet
}
const drawnKey = new PluginKey<Drawn>('tableCells')

export const headerRows = (table: DocNode): number => {
  let count = 0
  while (count < table.childCount && table.child(count).attrs.repeatHeader) count++
  return count === table.childCount ? 0 : count
}

function repeatHeader(view: EditorView, getPos: () => number | undefined): HTMLElement {
  const dom = document.createElement('div')
  dom.className = REPEAT_CLASS
  dom.contentEditable = 'false'
  dom.setAttribute('aria-hidden', 'true')
  // The rows are on the page by now, or a moment later.
  queueMicrotask(() => {
    const at = getPos()
    if (at === undefined || view.isDestroyed) return
    const $row = view.state.doc.resolve(at)
    const pos = $row.before($row.depth - 1)
    const table = view.nodeDOM(pos)?.firstChild
    const count = headerRows(view.state.doc.nodeAt(pos)!)
    for (const row of [...(table?.childNodes ?? [])].slice(0, count))
      dom.append(row.cloneNode(true))
  })
  return dom
}

const drawing = new Plugin<Drawn>({
  key: drawnKey,
  state: {
    init: (_config, { doc }) => {
      const found: Decoration[] = []
      eachChanged(null, doc, (node, pos) => {
        if (isTable(node)) found.push(...placeCells(node, pos))
        return true
      })
      return { cells: DecorationSet.create(doc, found), repeats: DecorationSet.empty }
    },
    apply: (tr, drawn, before) => {
      let { cells, repeats } = drawn
      if (tr.docChanged) {
        cells = cells.map(tr.mapping, tr.doc)
        repeats = repeats.map(tr.mapping, tr.doc)
        eachChanged(before.doc, tr.doc, (node, pos) => {
          if (!isTable(node)) return true
          const isIn = (from: number, to: number): boolean => from > pos && to < pos + node.nodeSize
          const old = cells.find(pos, pos + node.nodeSize).filter(({ from, to }) => isIn(from, to))
          const next = placeCells(node, pos)
          if (old.length || next.length) cells = cells.remove(old).add(tr.doc, next)
          return true
        })
      }
      const found = tr.getMeta(drawnKey) as Repeats | undefined
      if (found) {
        const { nodeSize } = tr.doc.nodeAt(found.pos)!
        repeats = repeats.remove(repeats.find(found.pos, found.pos + nodeSize)).add(
          tr.doc,
          found.rows.map((at) =>
            Decoration.widget(at, repeatHeader, {
              side: -1,
              ignoreSelection: true,
              key: `repeat-${at}`
            })
          )
        )
      }
      return cells === drawn.cells && repeats === drawn.repeats ? drawn : { cells, repeats }
    }
  },
  props: {
    decorations(state) {
      const { cells, repeats } = drawnKey.getState(state)!
      return repeats === DecorationSet.empty ? cells : cells.add(state.doc, repeats.find())
    }
  }
})

/** Finds the rows that start a page, and shows the first rows above them. */
function repeatHeaders(view: EditorView, table: TableView): void {
  // The rows of a paper touch each other: they start the pages that the screen has.
  if (document.documentElement.classList.contains('print-pages')) return
  const pos = view.posAtDOM(table.dom, 0) - 1
  const node = view.state.doc.nodeAt(pos)
  if (!node || !isTable(node)) return
  const count = headerRows(node)
  const rows = table.rows
  const zoom = table.zoom
  const starts: number[] = []
  if (count) {
    let offset = 0
    node.forEach((row, _offset, index) => {
      const at = pos + 1 + offset
      offset += row.nodeSize
      if (index <= count - 1 || !rows[index - 1] || !rows[index]) return
      const [above, own] = [rows[index - 1], rows[index]].map((dom) => dom.getBoundingClientRect())
      const gap = (own.top - above.bottom) / zoom
      if (gap < 4) return
      const repeated = rows[index].querySelector(`:scope > .${REPEAT_CLASS}`)
      const extra = repeated ? repeated.getBoundingClientRect().height / zoom : 0
      // Without the header it may go back to the page above.
      const page = view.dom.querySelector<HTMLElement>('.rm-page-footer')
      const room = page ? roomBelow(view, above.bottom) / zoom : 0
      if (extra && own.height / zoom - extra <= room) return
      starts.push(at + 1)
    })
  }
  const shown = drawnKey.getState(view.state)!.repeats.find(pos, pos + node.nodeSize)
  if (shown.map(({ from }) => from).join() === starts.join()) return
  view.dispatch(
    view.state.tr.setMeta(drawnKey, { pos, rows: starts }).setMeta('addToHistory', false)
  )
}

/** What is left of the page under a place. */
function roomBelow(view: EditorView, bottom: number): number {
  for (const footer of view.dom.querySelectorAll('.rm-page-footer')) {
    const { top } = footer.getBoundingClientRect()
    if (top >= bottom - 1) return top - bottom
  }
  return 0
}

/** Rows come out of their groups, and each column has a width. */
const order = new Plugin({
  key: new PluginKey('tableOrder'),
  appendTransaction(transactions, before, { doc, tr }) {
    if (!transactions.some((transaction) => transaction.docChanged)) return null
    eachChanged(before.doc, doc, (node, pos) => {
      if (!isTable(node)) return true
      const from = tr.mapping.map(pos)
      const flat = flatten(node)
      if (flat) tr.replaceWith(from, from + node.nodeSize, flat)
      const table = flat ?? node
      const saved = String(table.attrs.columnSize ?? '')
      if (saved && saved.split(',').length !== TableMap.get(table).width) {
        tr.setNodeAttribute(from, 'columnSize', columnWidths(table).join(','))
      }
      return !flat
    })
    // A line to go on writing after a table. Someone else's change is left as it came.
    const isOwn = !transactions.some((transaction) => transaction.getMeta('y-sync$'))
    if (isOwn && tr.doc.lastChild && isTable(tr.doc.lastChild)) {
      tr.insert(tr.doc.content.size, tr.doc.type.schema.nodes.paragraph.create())
    }
    return tr.docChanged ? tr : null
  }
})

const saved = (name: string, attribute: string, isNumber = false): Attribute => ({
  default: null,
  parseHTML: (element: HTMLElement) => {
    const value = element.getAttribute(attribute)
    return isNumber ? Number(value) || null : value
  },
  renderHTML: (attrs) => (attrs[name] ? { [attribute]: String(attrs[name]) } : {})
})

const styleAttribute = (name: StyleName): Attribute => ({
  default: null,
  parseHTML: (element: HTMLElement) => {
    const value = element.getAttribute(SAVED_AS[name])
    return value === 'true' ? true : value
  },
  renderHTML: (attrs) => savedStyle(name, attrs[name])
})

const isMac = typeof navigator !== 'undefined' && /mac/i.test(navigator.userAgent)

const DocTable = Table.extend({
  content: '(tableRowGroup | tableRow)+',

  addExtensions: () => [OldRowGroup],

  addOptions() {
    return {
      ...this.parent!(),
      resizable: false,
      allowTableNodeSelection: true,
      askWhatToDelete: null
    }
  },

  addAttributes() {
    return {
      ...this.parent?.(),
      columnSize: {
        default: '',
        parseHTML: (element: HTMLElement) => {
          const sizes = element.getAttribute('data-column-size') ?? ''
          return sizes.split(',').every((size) => Number(size) > 0) ? sizes : ''
        },
        renderHTML: ({ columnSize }) => (columnSize ? { 'data-column-size': columnSize } : {})
      },
      tableWidth: saved('tableWidth', 'data-table-width', true),
      tableAlign: saved('tableAlign', 'data-table-align'),
      tableIndent: saved('tableIndent', 'data-table-indent', true),
      cellPadding: saved('cellPadding', 'data-cell-padding'),
      altText: saved('altText', 'aria-label'),
      ...Object.fromEntries(
        (Object.keys(SAVED_AS) as StyleName[]).map((name) => [name, styleAttribute(name)])
      )
    }
  },

  renderHTML({ node, HTMLAttributes }) {
    const place = tablePlaceStyle(node.attrs)
    const style = asText({ 'border-collapse': 'collapse', width: '100%', ...place })
    const attrs = mergeAttributes(this.options.HTMLAttributes, HTMLAttributes, { border: 1, style })
    const columns = columnWidths(node).map((width) => [
      'col',
      { style: `width: ${Math.round(width * 100) / 100}%` }
    ])
    return ['table', attrs, ['colgroup', ...columns], ['tbody', 0]] as never
  },

  addNodeView() {
    return ({ node, view }) => new TableView(node, view, (table) => repeatHeaders(view, table))
  },

  addCommands() {
    const with_ =
      (command: Command) =>
      () =>
      ({ state, dispatch }: { state: Parameters<Command>[0]; dispatch?: unknown }) =>
        // `state.tr` is the transaction of the chain, which sends it.
        command(state, dispatch ? () => undefined : undefined)
    return {
      ...this.parent?.(),
      insertTable:
        ({ rows = 3, cols = 3, withHeaderRow = false } = {}) =>
        ({ tr, dispatch }: { tr: Transaction; dispatch?: unknown }) => {
          if (dispatch) insertTable(tr, rows, cols, withHeaderRow)
          return true
        },
      addRowBefore: with_(insertRows('before')),
      addRowAfter: with_(insertRows('after')),
      addColumnBefore: with_(insertColumns('before')),
      addColumnAfter: with_(insertColumns('after')),
      deleteRow: with_(deleteRows),
      deleteColumn: with_(deleteColumns),
      deleteTable: with_(deleteWholeTable),
      mergeCells: with_(mergeSelected),
      splitCell: with_(unmerge)
    } as never
  },

  addKeyboardShortcuts() {
    const { editor } = this
    const run = (command: Command): boolean => command(editor.state, editor.view.dispatch)
    /** Only for cells that are selected: in a text, the keys do what they always do. */
    const onCells = (command: Command): boolean => {
      const { selection } = editor.state
      const isCells =
        'isColSelection' in selection || ('node' in selection && !!tablePlace(editor.state))
      return isCells && run(command)
    }
    const erase = (): boolean =>
      onCells((state, dispatch) => {
        const place = tablePlace(state)
        if (!place) return false
        const { width, height } = TableMap.get(place.table)
        const { left, right, top, bottom } = place.rect
        const isPart = right - left < width && bottom - top < height
        // On a Mac this is the only key most people have: it empties the cells there.
        const ask = (this.options as unknown as { askWhatToDelete: (() => void) | null })
          .askWhatToDelete
        if (isPart && ask && !isMac) {
          ask()
          return true
        }
        return deleteSelectedCells(state, dispatch)
      })
    return {
      Tab: () => {
        if (!tablePlace(editor.state)) return false
        if (run(goToNextCell(1))) return true
        // After the last cell comes a new row.
        if (!run(insertRows('after'))) return false
        return run((state, dispatch) => {
          const { table, pos } = tablePlace(state)!
          const map = TableMap.get(table)
          editor.commands.setTextSelection(pos + 1 + map.map[(map.height - 1) * map.width] + 2)
          return !!dispatch
        })
      },
      'Shift-Tab': () => run(goToNextCell(-1)),
      Backspace: erase,
      'Mod-Backspace': erase,
      Delete: () => onCells(clearCells),
      'Mod-Delete': () => onCells(clearCells),
      Enter: () => {
        // The way to write above a table that is the first thing of the document.
        const { selection, tr, schema } = editor.state
        const place = tablePlace(editor.state)
        const isFirst = place?.pos === 0 && selection.empty && selection.from <= 4
        if (!isFirst) return false
        editor.view.dispatch(tr.insert(0, schema.nodes.paragraph.create()))
        return editor.commands.setTextSelection(1)
      }
    }
  },

  addProseMirrorPlugins() {
    return [...(this.parent?.() ?? []), order, drawing]
  }
})

/** `askWhatToDelete` opens the list of what the other cells do, where some are deleted. */
export const tableNodes = (askWhatToDelete: (() => void) | null = null): Extensions => [
  DocTable.configure({ askWhatToDelete } as object),
  DocRow,
  DocCell,
  DocHeader
]
