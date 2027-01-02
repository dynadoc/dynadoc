/** What can be done with the shapes of a text, from the ribbon, the menus and the keys. */
import type { Editor } from '@tiptap/core'
import type { Node as PMNode } from '@tiptap/pm/model'
import { NodeSelection, TextSelection, type Transaction } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import { get } from 'svelte/store'
import { _$_shapeSelection, _$_shapeWriting } from '../../../stores/shape.store'
import { isLinePreset } from './geometry/catalogue'
import { SHAPE_NODE, type DocShape } from './shape.types'

export interface FoundShape {
  pos: number
  shape: DocShape
}

export function shapesIn(doc: PMNode): FoundShape[] {
  const found: FoundShape[] = []
  doc.descendants((node, pos) => {
    if (node.type.name === SHAPE_NODE && node.attrs.shape) {
      found.push({ pos, shape: node.attrs.shape })
    }
  })
  return found
}

export function selectedShapes(editor?: Editor | null): FoundShape[] {
  const selection = get(_$_shapeSelection)
  if (!selection || selection.editor.isDestroyed || (editor && selection.editor !== editor))
    return []
  return shapesIn(selection.editor.state.doc).filter(({ shape }) =>
    selection.ids.includes(shape.id)
  )
}

const edited = (): Editor | null => {
  const editor = get(_$_shapeSelection)?.editor
  return editor && !editor.isDestroyed && editor.isEditable ? editor : null
}

/** A whole group is selected with one of its shapes. */
export function withGroups(doc: PMNode, ids: string[]): string[] {
  const shapes = shapesIn(doc).map(({ shape }) => shape)
  const groups = new Set(shapes.filter(({ id }) => ids.includes(id)).map(({ group }) => group))
  const all = shapes.filter(({ id, group }) => group && groups.has(group) && !ids.includes(id))
  return [...all.map(({ id }) => id), ...ids]
}

export function selectShapes(editor: Editor, ids: string[], shouldFocus = true): void {
  const { state, view } = editor
  const all = withGroups(state.doc, ids)
  const last = shapesIn(state.doc).find(({ shape }) => shape.id === all[all.length - 1])
  if (!last) return _$_shapeSelection.set(null)
  // First the list: the selection of the editor keeps it when the shape is in it.
  _$_shapeSelection.set({ editor, ids: all })
  if (!(state.selection instanceof NodeSelection) || state.selection.from !== last.pos) {
    view.dispatch(state.tr.setSelection(NodeSelection.create(state.doc, last.pos)))
  }
  if (shouldFocus) view.focus()
}

type Patch = Partial<DocShape> | ((shape: DocShape) => Partial<DocShape>)

const merged = (shape: DocShape, patch: Patch): DocShape => {
  const next = { ...shape, ...(typeof patch === 'function' ? patch(shape) : patch) }
  for (const key of Object.keys(next) as (keyof DocShape)[]) {
    if (next[key] === undefined) delete next[key]
  }
  return next
}

export function patchShapes(tr: Transaction, ids: string[], patch: Patch): Transaction {
  for (const { pos, shape } of shapesIn(tr.doc)) {
    if (ids.includes(shape.id)) tr.setNodeAttribute(pos, 'shape', merged(shape, patch))
  }
  return tr
}

export function changeShape(editor: Editor, id: string, patch: Patch): void {
  editor.view.dispatch(patchShapes(editor.state.tr, [id], patch))
}

/** Changes the selected shapes. False when there is none. */
export function changeSelected(patch: Patch): boolean {
  const editor = edited()
  const ids = get(_$_shapeSelection)?.ids
  if (!editor || !ids?.length) return false
  editor.view.dispatch(patchShapes(editor.state.tr, ids, patch))
  return true
}

export function removeSelected(): boolean {
  const editor = edited()
  const found = selectedShapes()
  if (!editor || !found.length) return false
  const { tr } = editor.state
  for (const { pos } of found.reverse()) tr.delete(pos, pos + 1)
  const at = tr.doc.resolve(Math.min(found[found.length - 1].pos, tr.doc.content.size))
  _$_shapeWriting.set(null)
  _$_shapeSelection.set(null)
  editor.view.dispatch(tr.setSelection(TextSelection.near(at)))
  editor.view.focus()
  return true
}

/** A copy keeps its groups, but they are others. */
export function withNewIds(shapes: DocShape[]): DocShape[] {
  const groups = new Map<string, string>()
  return shapes.map((shape) => {
    const next = { ...structuredClone(shape), id: crypto.randomUUID() }
    if (shape.group) {
      if (!groups.has(shape.group)) groups.set(shape.group, crypto.randomUUID())
      next.group = groups.get(shape.group)
    }
    return next
  })
}

export function duplicateSelected(): boolean {
  const editor = edited()
  const found = selectedShapes()
  if (!editor || !found.length) return false
  const copies = withNewIds(
    found.map(({ shape }) => ({ ...shape, x: shape.x + 16, y: shape.y + 16 }))
  )
  const { tr, schema } = editor.state
  for (const [i, { pos }] of [...found.entries()].reverse()) {
    tr.insert(pos + 1, schema.nodes[SHAPE_NODE].create({ shape: copies[i] }))
  }
  editor.view.dispatch(tr)
  selectShapes(
    editor,
    copies.map(({ id }) => id)
  )
  return true
}

/** After a button of the ribbon, the keys are for the shape again. */
function arranged(isDone: boolean): boolean {
  if (isDone) edited()?.view.focus()
  return isDone
}

// ── Order, groups, places ────────────────────────────────────────────────────

export function orderSelected(to: 'front' | 'back' | 'forward' | 'backward'): boolean {
  const editor = edited()
  const ids = get(_$_shapeSelection)?.ids ?? []
  if (!editor || !ids.length) return false
  // Every shape gets a number of its own: two that were never ordered have the same.
  const all = shapesIn(editor.state.doc).map(({ shape }) => shape)
  const list = [...all].sort((a, b) => (a.order ?? 0) - (b.order ?? 0)).map(({ id }) => id)
  const moved = list.filter((id) => ids.includes(id))
  const others = list.filter((id) => !ids.includes(id))
  const first = list.findIndex((id) => ids.includes(id))
  const at = {
    front: others.length,
    back: 0,
    forward: Math.min(others.length, first + 1),
    backward: Math.max(0, first - 1)
  }[to]
  others.splice(at, 0, ...moved)
  const { tr } = editor.state
  patchShapes(tr, others, ({ id }) => ({ order: others.indexOf(id) }))
  editor.view.dispatch(tr)
  return arranged(true)
}

export const canGroup = (): boolean => selectedShapes().length > 1

export function groupSelected(isGrouped = true): boolean {
  if (isGrouped && !canGroup()) return false
  const group = isGrouped ? crypto.randomUUID() : undefined
  return arranged(changeSelected({ group }))
}

export function rotateSelected(by: number): boolean {
  return arranged(
    changeSelected(({ angle = 0 }) => ({
      angle: (((angle + by) % 360) + 360) % 360 || undefined
    }))
  )
}

export const flipSelected = (side: 'flipH' | 'flipV'): boolean =>
  arranged(changeSelected((shape) => ({ [side]: shape[side] ? undefined : true })))

interface Place {
  id: string
  left: number
  top: number
  width: number
  height: number
}

/** The scale of the page on the screen. */
export const scaleOf = ({ dom }: EditorView): number =>
  dom.getBoundingClientRect().width / (dom as HTMLElement).offsetWidth || 1

/** The elements a shape can be anchored to: the paragraphs and the titles, but not those of a table. */
function anchors(view: EditorView): { pos: number; dom: HTMLElement }[] {
  const found: { pos: number; dom: HTMLElement }[] = []
  view.state.doc.descendants((node, pos) => {
    if (node.type.name === 'table') return false
    if (!node.isTextblock) return !node.isAtom
    const dom = view.nodeDOM(pos)
    if (
      dom instanceof HTMLElement &&
      node.type.contentMatch.matchType(view.state.schema.nodes[SHAPE_NODE])
    ) {
      found.push({ pos, dom })
    }
    return false
  })
  return found
}

/** The paragraph at a height of the window, and the place of the point from its corner. */
export function anchorAt(
  view: EditorView,
  clientX: number,
  clientY: number
): { pos: number; x: number; y: number } | null {
  const list = anchors(view)
  let best = list[0]
  if (!best) return null
  // They go down.
  let [low, high] = [0, list.length - 1]
  while (low <= high) {
    const middle = (low + high) >> 1
    if (list[middle].dom.getBoundingClientRect().top <= clientY + 1) {
      best = list[middle]
      low = middle + 1
    } else high = middle - 1
  }
  const box = best.dom.getBoundingClientRect()
  const scale = scaleOf(view)
  return {
    pos: best.pos,
    x: Math.round((clientX - box.left) / scale),
    y: Math.round((clientY - box.top) / scale)
  }
}

/** The element the place of a shape is counted from. */
export function anchorBox(view: EditorView, pos: number): DOMRect {
  const $pos = view.state.doc.resolve(pos)
  const dom = view.nodeDOM($pos.before())
  return (dom instanceof HTMLElement ? dom : (view.dom as HTMLElement)).getBoundingClientRect()
}

/** Where shapes are on the page, without their turn. */
export function placesOf(view: EditorView, found: FoundShape[]): Place[] {
  const page = view.dom.getBoundingClientRect()
  const scale = scaleOf(view)
  return found.map(({ pos, shape }) => {
    const box = anchorBox(view, pos)
    return {
      id: shape.id,
      left: (box.left - page.left) / scale + shape.x,
      top: (box.top - page.top) / scale + shape.y,
      width: shape.width,
      height: shape.height
    }
  })
}

/** Moves shapes to places of the page. Each one is anchored to the paragraph it is next to. */
export function moveShapes(view: EditorView, places: Pick<Place, 'id' | 'left' | 'top'>[]): void {
  const page = view.dom.getBoundingClientRect()
  const scale = scaleOf(view)
  const { tr } = view.state
  const type = view.state.schema.nodes[SHAPE_NODE]
  const primary =
    view.state.selection instanceof NodeSelection ? view.state.selection.node.attrs.shape?.id : null
  const targets = places.map(({ id, left, top }) => ({
    id,
    target: anchorAt(view, page.left + left * scale, page.top + top * scale)
  }))
  for (const { id, target } of targets) {
    const found = shapesIn(tr.doc).find(({ shape }) => shape.id === id)
    if (!found || !target) continue
    const next = { ...found.shape, x: target.x, y: target.y }
    const $from = tr.doc.resolve(found.pos)
    const to = tr.mapping.map(target.pos)
    // A shape of a table stays in its cell.
    const isInTable = Array.from({ length: $from.depth }, (_, i) => $from.node(i + 1)).some(
      ({ type: { name } }) => name === 'table'
    )
    if ($from.before() === to || isInTable) {
      if (isInTable) {
        const box = anchorBox(view, tr.mapping.invert().map(found.pos))
        const place = places.find((other) => other.id === id)!
        next.x = Math.round(place.left - (box.left - page.left) / scale)
        next.y = Math.round(place.top - (box.top - page.top) / scale)
      }
      tr.setNodeAttribute(found.pos, 'shape', next)
    } else {
      tr.delete(found.pos, found.pos + 1)
      tr.insert(tr.mapping.map(target.pos) + 1, type.create({ shape: next }))
    }
  }
  const kept = primary && shapesIn(tr.doc).find(({ shape }) => shape.id === primary)
  if (kept) tr.setSelection(NodeSelection.create(tr.doc, kept.pos))
  if (tr.docChanged) view.dispatch(tr)
}

export type Alignment =
  'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom' | 'horizontally' | 'vertically'

/** Several shapes are aligned with each other, one with the text of its page. */
export function alignSelected(how: Alignment): boolean {
  const editor = edited()
  const found = selectedShapes().filter(({ shape }) => shape.wrap !== 'inline')
  if (!editor || !found.length) return false
  const { view } = editor
  const places = placesOf(view, found)
  const isAlone = places.length === 1
  const style = getComputedStyle(view.dom)
  const box = isAlone
    ? {
        left: parseFloat(style.paddingLeft),
        right: (view.dom as HTMLElement).clientWidth - parseFloat(style.paddingRight),
        top: 0,
        bottom: 0
      }
    : {
        left: Math.min(...places.map(({ left }) => left)),
        right: Math.max(...places.map(({ left, width }) => left + width)),
        top: Math.min(...places.map(({ top }) => top)),
        bottom: Math.max(...places.map(({ top, height }) => top + height))
      }
  if (isAlone && !['left', 'center', 'right'].includes(how)) {
    // With the page it is on.
    const page = pageBoxAt(view, places[0].top)
    ;[box.top, box.bottom] = [page.top, page.bottom]
  }
  if (how === 'horizontally' || how === 'vertically') {
    if (places.length < 3) return false
    const [side, size] =
      how === 'horizontally' ? (['left', 'width'] as const) : (['top', 'height'] as const)
    places.sort((a, b) => a[side] - b[side])
    const last = places[places.length - 1]
    const free =
      last[side] +
      last[size] -
      places[0][side] -
      places.reduce((sum, place) => sum + place[size], 0)
    let at = places[0][side]
    for (const place of places) {
      place[side] = at
      at += place[size] + free / (places.length - 1)
    }
  } else {
    for (const place of places) {
      if (how === 'left') place.left = box.left
      if (how === 'center') place.left = (box.left + box.right - place.width) / 2
      if (how === 'right') place.left = box.right - place.width
      if (how === 'top') place.top = box.top
      if (how === 'middle') place.top = (box.top + box.bottom - place.height) / 2
      if (how === 'bottom') place.top = box.bottom - place.height
    }
  }
  moveShapes(view, places)
  return arranged(true)
}

/** The text of the page a height is on. Without pages, the whole text. */
export function pageBoxAt(view: EditorView, top: number): { top: number; bottom: number } {
  const page = view.dom.getBoundingClientRect()
  const scale = scaleOf(view)
  const at = (element: Element, side: 'top' | 'bottom'): number =>
    (element.getBoundingClientRect()[side] - page.top) / scale
  const ends = [...view.dom.querySelectorAll('[data-rm-pagination] > .rm-page-break > .breaker')]
  const next = ends.findIndex((end) => at(end, 'top') > top)
  const last = next < 0 ? ends.length - 1 : next
  const header =
    last > 0
      ? ends[last - 1].querySelector('.rm-page-header')
      : view.dom.querySelector('.rm-first-page-header')
  return {
    top: header ? at(header, 'bottom') : 0,
    bottom: ends[last] ? at(ends[last], 'top') : (view.dom as HTMLElement).offsetHeight
  }
}

// ── A new shape ──────────────────────────────────────────────────────────────

export function insertShape(
  editor: Editor,
  shape: Omit<DocShape, 'id' | 'x' | 'y'>,
  /** Of the window. Without it, at the cursor. */
  place?: { x: number; y: number }
): string | null {
  const { view, state } = editor
  const type = state.schema.nodes[SHAPE_NODE]
  let target = place ? anchorAt(view, place.x, place.y) : null
  if (!place) {
    const { $from } = state.selection
    let depth = $from.depth
    while (depth && !$from.node(depth).isTextblock) depth--
    if (depth) {
      // One after another, they do not cover each other.
      const others = shapesIn($from.node(depth)).length % 6
      const middle = ((view.nodeDOM($from.before(depth)) as HTMLElement)?.offsetWidth ?? 600) / 2
      target = {
        pos: $from.before(depth),
        x: Math.round(middle - shape.width / 2) + others * 16,
        y: 8 + others * 16
      }
    } else {
      const { top, left } = view.coordsAtPos($from.pos)
      target = anchorAt(view, left, top)
    }
  }
  const id = crypto.randomUUID()
  const order = Math.max(-1, ...shapesIn(state.doc).map(({ shape: other }) => other.order ?? 0)) + 1
  const { tr } = state
  if (!target) {
    // Nothing but tables and the like: a paragraph comes at the end.
    const at = tr.doc.content.size
    tr.insert(at, state.schema.nodes.paragraph.create())
    target = { pos: at, x: 0, y: 0 }
  }
  tr.insert(
    target.pos + 1,
    type.create({ shape: { ...shape, id, x: target.x, y: target.y, order } })
  )
  view.dispatch(tr)
  selectShapes(editor, [id])
  return id
}

/** Another shape at the same place, with its text and its colors. */
export const changePreset = (preset: string): boolean =>
  changeSelected(({ preset: before }) =>
    isLinePreset(before) === isLinePreset(preset)
      ? { preset, adjust: undefined, path: undefined }
      : {}
  )
