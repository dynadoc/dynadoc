/**
 * A shape in the page: selected, moved, resized, turned, adjusted and written in with the
 * pointer. What is dragged is drawn as a draft, and changes the document once, at the end.
 */
import type { Editor } from '@tiptap/core'
import type { Node as PMNode } from '@tiptap/pm/model'
import type { EditorView, NodeView } from '@tiptap/pm/view'
import { get } from 'svelte/store'
import {
  createTextEditor,
  startWriting,
  syncText
} from '../../../components/common/actions/formatting/headerFooter/edgeTextEditor'
import { _$_edgeTextEditor } from '../../../stores/headersFooters.store'
import { _$_shapeSelection, _$_shapeWriting } from '../../../stores/shape.store'
import { isLinePreset } from './geometry/catalogue'
import { geometryOf } from './geometry/presetGeometry'
import { isOpenShape, textBoxOf } from './paintShape'
import {
  changeShape,
  moveShapes,
  placesOf,
  scaleOf,
  selectedShapes,
  selectShapes
} from './shapeActions'
import { fillShape, layerOf } from './shapeMarkup'
import type { DocShape } from './shape.types'

/** Where a handle pulls: to the left (-1) or right (1), up (-1) or down (1). */
const HANDLES: [number, number, string][] = [
  [-1, -1, 'nwse'],
  [0, -1, 'ns'],
  [1, -1, 'nesw'],
  [1, 0, 'ew'],
  [1, 1, 'nwse'],
  [0, 1, 'ns'],
  [-1, 1, 'nesw'],
  [-1, 0, 'ew']
]
const LEAST = 8
const SNAP = 5
/** A line is thin: this much around it can be pressed. */
const GRIP = 6

const views = new WeakMap<EditorView, Map<string, ShapeView>>()
export const shapeViewOf = (view: EditorView, id: string): ShapeView | undefined =>
  views.get(view)?.get(id)

const element = (name: string, className: string): HTMLElement => {
  const made = document.createElement(name)
  made.className = className
  return made
}

const isStraight = (shape: DocShape): boolean => !shape.path && isLinePreset(shape.preset)

/** Lines that show what a moved shape is aligned with. */
function showGuides(view: EditorView, { x, y }: { x?: number; y?: number }): void {
  hideGuides()
  const page = view.dom.getBoundingClientRect()
  const scale = scaleOf(view)
  for (const [at, axis] of [
    [x, 'x'],
    [y, 'y']
  ] as const) {
    if (at === undefined) continue
    const guide = element('div', `shape-guide is-${axis}`)
    if (axis === 'x') {
      guide.style.cssText = `left:${page.left + at * scale}px;top:${Math.max(0, page.top)}px;height:${Math.min(innerHeight, page.bottom) - Math.max(0, page.top)}px`
    } else {
      guide.style.cssText = `top:${page.top + at * scale}px;left:${page.left}px;width:${page.width}px`
    }
    document.body.append(guide)
  }
}
const hideGuides = (): void =>
  document.querySelectorAll('.shape-guide').forEach((guide) => guide.remove())

/** The nearest place where a side or the middle of a shape meets a line. */
function stick(start: number, size: number, lines: number[]): [number, number | undefined] {
  let best: [number, number | undefined] = [start, undefined]
  let least = SNAP
  for (const line of lines) {
    for (const part of [0, size / 2, size]) {
      const far = Math.abs(start + part - line)
      if (far >= least) continue
      least = far
      best = [line - part, line]
    }
  }
  return best
}

export class ShapeView implements NodeView {
  dom = element('span', 'doc-shape')
  private box = element('span', 'doc-shape-box')
  private inside = element('span', 'doc-shape-inside')
  private controls: HTMLElement | null = null
  private text: Editor | null = null
  private shape: DocShape
  private drawn = ''
  private stops: (() => void)[] = []

  constructor(
    private editor: Editor,
    node: PMNode,
    private getPos: () => number | undefined
  ) {
    this.shape = node.attrs.shape
    this.dom.contentEditable = 'false'
    this.dom.append(this.box)
    this.box.append(this.inside)
    this.register(this.shape.id)
    this.draw(this.shape)
    this.box.addEventListener('pointerdown', this.onPointerdown)
    this.box.addEventListener('dblclick', this.onDoubleClick)
    this.stops.push(
      _$_shapeSelection.subscribe(() => this.showControls()),
      _$_shapeWriting.subscribe((id) => {
        if (id === this.shape.id) this.startText()
        else this.stopText()
      })
    )
  }

  private register(id: string): void {
    const map = views.get(this.editor.view) ?? new Map<string, ShapeView>()
    map.set(id, this)
    views.set(this.editor.view, map)
  }

  update(node: PMNode): boolean {
    if (node.type.name !== 'docShape' || !node.attrs.shape) return false
    const isSame = node.attrs.shape === this.shape
    if (node.attrs.shape.id !== this.shape.id) {
      if (this.text) return false
      views.get(this.editor.view)?.delete(this.shape.id)
      this.register(node.attrs.shape.id)
    }
    this.shape = node.attrs.shape
    if (isSame) return true
    this.draw(this.shape)
    this.showControls()
    if (this.text) {
      this.placeText(this.shape)
      syncText(this.text, this.shape.text)
    }
    return true
  }

  selectNode(): void {
    // The list of the selected shapes shows it, for one and for several.
  }
  deselectNode(): void {
    // Same as above.
  }
  ignoreMutation(): boolean {
    return true
  }
  stopEvent(event: Event): boolean {
    // The menu of the page opens on a shape too.
    return event.type !== 'contextmenu'
  }

  destroy(): void {
    this.stops.forEach((stop) => stop())
    this.stopText()
    const map = views.get(this.editor.view)
    if (map?.get(this.shape.id) === this) map.delete(this.shape.id)
  }

  // ── Drawing ──

  draw(shape: DocShape): void {
    const { x, y, width, height, angle, wrap } = shape
    const isInline = wrap === 'inline'
    this.dom.dataset.shape = shape.id
    this.dom.classList.toggle('is-inline', isInline)
    this.dom.classList.toggle('is-behind', wrap === 'behind')
    this.dom.classList.toggle('is-line', isOpenShape(shape))
    this.dom.setAttribute('role', 'img')
    this.dom.style.cssText = isInline
      ? `width:${width}px;height:${height}px`
      : `left:${x}px;top:${y}px;width:${width}px;height:${height}px;z-index:${layerOf(shape)}`
    this.box.style.transform = angle ? `rotate(${angle}deg)` : ''
    const look = JSON.stringify({ ...shape, x: 0, y: 0, angle: 0, order: 0, wrap: '', group: '' })
    if (look === this.drawn) return
    this.drawn = look
    fillShape(this.inside, shape, this.editor.schema)
    if (isOpenShape(shape)) {
      // A wide line that is not seen: a thin one is hard to press.
      for (const path of this.inside.querySelectorAll('path')) {
        const grip = path.cloneNode() as SVGPathElement
        grip.setAttribute('stroke', 'transparent')
        grip.setAttribute('stroke-width', String(GRIP * 2))
        grip.removeAttribute('stroke-dasharray')
        path.after(grip)
      }
    }
    this.inside
      .querySelector<HTMLElement>('.doc-shape-text')
      ?.classList.toggle('is-hidden', !!this.text)
  }

  private showControls(): void {
    const selection = get(_$_shapeSelection)
    const isSelected = selection?.editor === this.editor && selection.ids.includes(this.shape.id)
    this.controls?.remove()
    this.controls = null
    this.dom.classList.toggle('is-selected', isSelected)
    if (!isSelected) return
    const isAlone = selection.ids.length === 1 && this.editor.isEditable
    this.controls = element('span', 'doc-shape-controls')
    const shape = this.shape
    if (!isStraight(shape)) this.controls.append(element('span', 'shape-frame'))
    if (isAlone) this.addHandles(this.controls, shape)
    this.box.append(this.controls)
  }

  private addHandles(root: HTMLElement, shape: DocShape): void {
    const add = (
      kind: string,
      left: number,
      top: number,
      cursor: string,
      start: (event: PointerEvent) => void
    ): void => {
      const handle = element('span', `shape-handle is-${kind}`)
      handle.style.cssText = `left:${left}px;top:${top}px;cursor:${cursor}`
      handle.addEventListener('pointerdown', start)
      root.append(handle)
    }
    const { width, height, flipH, flipV } = shape
    if (isStraight(shape)) {
      const ends = [
        { x: flipH ? width : 0, y: flipV ? height : 0 },
        { x: flipH ? 0 : width, y: flipV ? 0 : height }
      ]
      ends.forEach(({ x, y }, i) =>
        add('end', x, y, 'crosshair', (event) => this.pullEnd(event, ends[1 - i], ends[i], i === 0))
      )
    } else {
      for (const [h, v, cursor] of HANDLES) {
        add('size', ((h + 1) * width) / 2, ((v + 1) * height) / 2, `${cursor}-resize`, (event) =>
          this.resize(event, h, v)
        )
        ;(root.lastElementChild as HTMLElement).dataset.handle = `${h},${v}`
      }
      add('turn', width / 2, -26, 'grab', (event) => this.turn(event))
    }
    if (shape.path) return
    geometryOf(shape.preset, width, height, shape.adjust).handles.forEach(({ x, y }, i) => {
      add('adjust', flipH ? width - x : x, flipV ? height - y : y, 'pointer', (event) =>
        this.adjust(event, i)
      )
    })
  }

  // ── The pointer ──

  /** Follows the pointer until it is up. Escape gives back what was there. */
  private drag(
    event: PointerEvent,
    move: (dx: number, dy: number, event: PointerEvent) => void,
    end: (isKept: boolean, hasMoved: boolean) => void
  ): void {
    if (event.button) return
    event.preventDefault()
    event.stopPropagation()
    const scale = scaleOf(this.editor.view)
    const [x, y] = [event.clientX, event.clientY]
    let hasMoved = false
    const onMove = (next: PointerEvent): void => {
      const [dx, dy] = [(next.clientX - x) / scale, (next.clientY - y) / scale]
      if (!hasMoved && Math.hypot(dx, dy) < 3) return
      hasMoved = true
      move(dx, dy, next)
    }
    const stop = (isKept: boolean): void => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onCancel)
      window.removeEventListener('keydown', onKey, true)
      hideGuides()
      end(isKept, hasMoved)
    }
    const onUp = (): void => stop(true)
    const onCancel = (): void => stop(false)
    const onKey = (next: KeyboardEvent): void => {
      if (next.key !== 'Escape') return
      next.preventDefault()
      next.stopImmediatePropagation()
      stop(false)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onCancel)
    window.addEventListener('keydown', onKey, true)
  }

  /** Drags a draft of this shape. */
  private draft(
    event: PointerEvent,
    move: (dx: number, dy: number, event: PointerEvent) => Partial<DocShape>
  ): void {
    const before = this.shape
    let draft: DocShape | null = null
    this.dom.classList.add('is-dragged')
    this.drag(
      event,
      (...args) => {
        draft = { ...before, ...move(...args) }
        for (const key of Object.keys(draft) as (keyof DocShape)[]) {
          if (draft[key] === undefined) delete draft[key]
        }
        this.draw(draft)
        this.controls?.replaceChildren(
          ...(isStraight(draft) ? [] : [element('span', 'shape-frame')])
        )
      },
      (isKept) => {
        this.dom.classList.remove('is-dragged')
        if (isKept && draft) changeShape(this.editor, before.id, () => draft!)
        else this.draw(before)
        this.showControls()
      }
    )
  }

  private onPointerdown = (event: PointerEvent): void => {
    const { id } = this.shape
    if (this.text && (event.target as Element).closest('.is-live')) return
    const selection = get(_$_shapeSelection)
    const ids = selection?.editor === this.editor ? selection.ids : []
    const wasSelected = ids.includes(id)
    if (event.button) {
      // The menu is for what is under the pointer.
      if (!wasSelected) selectShapes(this.editor, [id])
      return
    }
    _$_shapeWriting.set(null)
    if (event.shiftKey || event.metaKey || event.ctrlKey) {
      const { group } = this.shape
      const others = wasSelected
        ? selectedShapes()
            .map(({ shape }) => shape)
            .filter((shape) => shape.id !== id && (!group || shape.group !== group))
            .map((shape) => shape.id)
        : [...ids, id]
      selectShapes(this.editor, others)
      event.preventDefault()
      event.stopPropagation()
      return
    }
    selectShapes(this.editor, wasSelected ? [...ids.filter((other) => other !== id), id] : [id])
    if (!this.editor.isEditable) return
    this.move(event, () => {
      // A press on a shape that has a text, without a move, goes in its text.
      if ((wasSelected && ids.length === 1) || this.shape.isTextBox) this.write()
      else if (wasSelected) selectShapes(this.editor, [id])
    })
  }

  private move(event: PointerEvent, onPress: () => void): void {
    const { view } = this.editor
    const found = selectedShapes().filter(({ shape }) => shape.wrap !== 'inline')
    const places = placesOf(view, found)
    const own = places.find(({ id }) => id === this.shape.id)
    const style = getComputedStyle(view.dom)
    const { offsetWidth } = view.dom as HTMLElement
    const [left, right] = [
      parseFloat(style.paddingLeft),
      offsetWidth - parseFloat(style.paddingRight)
    ]
    let moved: typeof places | null = null
    this.drag(
      event,
      (dx, dy, { altKey, shiftKey }) => {
        if (!own) return
        if (shiftKey) [dx, dy] = Math.abs(dx) > Math.abs(dy) ? [dx, 0] : [0, dy]
        if (!altKey) {
          const across = stick(own.left + dx, own.width, [
            0,
            left,
            offsetWidth / 2,
            right,
            offsetWidth
          ])
          dx = across[0] - own.left
          showGuides(view, { x: across[1] })
        } else hideGuides()
        moved = places.map((place) => ({ ...place, left: place.left + dx, top: place.top + dy }))
        for (const { shape } of found) {
          shapeViewOf(view, shape.id)?.draw({ ...shape, x: shape.x + dx, y: shape.y + dy })
        }
      },
      (isKept, hasMoved) => {
        if (!hasMoved) onPress()
        else if (isKept && moved) moveShapes(view, moved)
        else for (const { shape } of found) shapeViewOf(view, shape.id)?.draw(shape)
      }
    )
  }

  private resize(event: PointerEvent, h: number, v: number): void {
    const before = this.shape
    const radians = ((before.angle ?? 0) * Math.PI) / 180
    const [cos, sin] = [Math.cos(radians), Math.sin(radians)]
    this.draft(event, (dx, dy, { shiftKey }) => {
      // Along the sides of the shape, which may be turned.
      const [along, across] = [dx * cos + dy * sin, dy * cos - dx * sin]
      let width = Math.max(LEAST, before.width + h * along)
      let height = Math.max(LEAST, before.height + v * across)
      if (h && v && shiftKey) {
        const ratio = Math.max(width / before.width, height / before.height)
        ;[width, height] = [before.width * ratio, before.height * ratio]
      }
      if (before.wrap === 'inline') return { width: Math.round(width), height: Math.round(height) }
      // The side that is not pulled stays where it is.
      const [mx, my] = [(h * (width - before.width)) / 2, (v * (height - before.height)) / 2]
      return {
        x: Math.round(before.x + before.width / 2 + mx * cos - my * sin - width / 2),
        y: Math.round(before.y + before.height / 2 + mx * sin + my * cos - height / 2),
        width: Math.round(width),
        height: Math.round(height)
      }
    })
  }

  /** A line goes from one point to another: one of them is moved. */
  private pullEnd(
    event: PointerEvent,
    fixed: { x: number; y: number },
    pulled: { x: number; y: number },
    isStart: boolean
  ): void {
    const before = this.shape
    this.draft(event, (dx, dy, { shiftKey }) => {
      let [x, y] = [pulled.x + dx, pulled.y + dy]
      if (shiftKey) {
        // By steps of 15 degrees.
        const length = Math.hypot(x - fixed.x, y - fixed.y)
        const step = Math.PI / 12
        const angle = Math.round(Math.atan2(y - fixed.y, x - fixed.x) / step) * step
        ;[x, y] = [fixed.x + length * Math.cos(angle), fixed.y + length * Math.sin(angle)]
      }
      const [from, to] = isStart ? [{ x, y }, fixed] : [fixed, { x, y }]
      return {
        x: Math.round(before.x + Math.min(from.x, to.x)),
        y: Math.round(before.y + Math.min(from.y, to.y)),
        width: Math.round(Math.abs(to.x - from.x)),
        height: Math.round(Math.abs(to.y - from.y)),
        flipH: to.x < from.x || undefined,
        flipV: to.y < from.y || undefined
      }
    })
  }

  private turn(event: PointerEvent): void {
    const box = this.inside.getBoundingClientRect()
    const [cx, cy] = [box.left + box.width / 2, box.top + box.height / 2]
    this.draft(event, (_dx, _dy, { clientX, clientY, shiftKey }) => {
      let angle = (Math.atan2(clientY - cy, clientX - cx) * 180) / Math.PI + 90
      const step = shiftKey ? 15 : 90
      const near = Math.round(angle / step) * step
      if (shiftKey || Math.abs(angle - near) < 3) angle = near
      return { angle: Math.round((angle + 360) % 360) || undefined }
    })
  }

  private adjust(event: PointerEvent, index: number): void {
    const before = this.shape
    const { width, height, flipH, flipV, angle = 0 } = before
    const box = this.inside.getBoundingClientRect()
    const scale = scaleOf(this.editor.view)
    const [cx, cy] = [box.left + box.width / 2, box.top + box.height / 2]
    const radians = (-angle * Math.PI) / 180
    const handle = geometryOf(before.preset, width, height, before.adjust).handles[index]
    this.draft(event, (_dx, _dy, { clientX, clientY }) => {
      const [fromX, fromY] = [(clientX - cx) / scale, (clientY - cy) / scale]
      const x = fromX * Math.cos(radians) - fromY * Math.sin(radians) + width / 2
      const y = fromX * Math.sin(radians) + fromY * Math.cos(radians) + height / 2
      return { adjust: handle.moveTo(flipH ? width - x : x, flipV ? height - y : y) }
    })
  }

  // ── The text ──

  private onDoubleClick = (event: MouseEvent): void => {
    event.preventDefault()
    event.stopPropagation()
    if (!this.text) this.write()
  }

  write(): void {
    if (!this.editor.isEditable || isOpenShape(this.shape)) return
    _$_shapeWriting.set(this.shape.id)
  }

  private placeText(shape: DocShape): void {
    const live = this.box.querySelector<HTMLElement>(':scope > .is-live')
    if (!live) return
    const { left, top, width, height } = textBoxOf(shape, shape.width, shape.height)
    live.style.cssText = `left:${left}px;top:${top}px;width:${width}px;min-height:${height}px`
  }

  private startText(): void {
    if (this.text) return
    const { id, isTextBox } = this.shape
    const live = element('span', `doc-shape-text is-live${isTextBox ? ' is-box' : ''}`)
    live.dataset.role = 'header-footer-editor'
    this.box.append(live)
    this.inside.querySelector('.doc-shape-text')?.classList.add('is-hidden')
    this.dom.classList.add('is-writing')
    this.placeText(this.shape)
    const text = createTextEditor(
      this.editor,
      live,
      this.shape.text ?? {
        type: 'doc',
        content: [{ type: 'paragraph', ...(!isTextBox && { attrs: { textAlign: 'center' } }) }]
      },
      (content) => {
        // A text box is as high as its text.
        const box = textBoxOf(this.shape, this.shape.width, this.shape.height)
        const more = Math.ceil(live.scrollHeight - box.height)
        changeShape(this.editor, id, ({ height }) => ({
          text: content,
          ...(isTextBox && more > 1 && { height: height + more })
        }))
      }
    )
    this.text = text
    live.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      _$_shapeWriting.set(null)
      selectShapes(this.editor, [id])
    })
    _$_edgeTextEditor.set(text)
    startWriting(text)
  }

  /** The letter that started the text. */
  type(letter: string): void {
    this.write()
    this.text?.commands.insertContent({ type: 'text', text: letter })
  }

  private stopText(): void {
    if (!this.text) return
    const { text } = this
    this.text = null
    if (get(_$_edgeTextEditor) === text) _$_edgeTextEditor.set(null)
    text.destroy()
    this.box.querySelector(':scope > .is-live')?.remove()
    this.inside.querySelector('.doc-shape-text')?.classList.remove('is-hidden')
    this.dom.classList.remove('is-writing')
  }
}
