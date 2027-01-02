/**
 * Puts a new shape where the pointer draws it: in the text, on a slide, in a design or in a
 * header. A press without a drag gives the shape its usual size.
 */
import type { Editor } from '@tiptap/core'
import { get } from 'svelte/store'
import { _$_canvasCommands } from '../../../stores/canvas.store'
import { _$_wysiwygEditorsList } from '../../../stores/editor.store'
import { _$_edgeEdit } from '../../../stores/headersFooters.store'
import { _$_shapeTool, rememberShape } from '../../../stores/shape.store'
import { ShapeType, type Shape } from '../../../utils/canvas.types'
import { isLinePreset, kindOf, type ShapeKind } from './geometry/catalogue'
import { isOpenShape, shapeSvg } from './paintShape'
import { insertShape } from './shapeActions'
import type { DocShape, ShapeLook } from './shape.types'
import { shapeViewOf } from './ShapeView'

type Point = [number, number]
interface Drawn {
  look: ShapeLook
  x: number
  y: number
  width: number
  height: number
}

const SLIDE_WIDTH = 1280

export const lookOf = (kind: ShapeKind): ShapeLook => {
  const { preset, start, end, isTextBox } = kind
  if (isTextBox) return { preset, fill: '#ffffff', stroke: '#1f2937', strokeWidth: 1 }
  const look: ShapeLook = { preset, stroke: '#1f6f68', strokeWidth: 1.5, start, end }
  if (!isOpenShape(look)) look.fill = '#d5f2ee'
  return look
}

/** A line through the points, without those that say nothing. */
function handLine(points: Point[], kind: ShapeKind, isClosed: boolean): Drawn | null {
  const kept = points.filter(
    ([x, y], i) => !i || Math.hypot(x - points[i - 1][0], y - points[i - 1][1]) > 1.5
  )
  if (kept.length < 2) return null
  const xs = kept.map(([x]) => x)
  const ys = kept.map(([, y]) => y)
  const [left, top] = [Math.min(...xs), Math.min(...ys)]
  const [width, height] = [Math.max(1, Math.max(...xs) - left), Math.max(1, Math.max(...ys) - top)]
  const at = ([x, y]: Point): string =>
    `${Math.round((x - left) * 10) / 10} ${Math.round((y - top) * 10) / 10}`
  let d = `M${at(kept[0])}`
  if (kind.freehand === 'polygon')
    d += kept
      .slice(1)
      .map((point) => `L${at(point)}`)
      .join('')
  else {
    // Through every point, without a corner.
    const near = (i: number): Point => kept[Math.max(0, Math.min(kept.length - 1, i))]
    for (let i = 0; i < kept.length - 1; i++) {
      const [a, b, c, e] = [near(i - 1), near(i), near(i + 1), near(i + 2)]
      d += `C${at([b[0] + (c[0] - a[0]) / 6, b[1] + (c[1] - a[1]) / 6])} ${at([c[0] - (e[0] - b[0]) / 6, c[1] - (e[1] - b[1]) / 6])} ${at(c)}`
    }
  }
  if (isClosed) d += 'Z'
  const look = lookOf(kind)
  return {
    look: {
      ...look,
      path: { d, width, height },
      fill: isClosed ? '#d5f2ee' : undefined
    },
    x: left,
    y: top,
    width,
    height
  }
}

/** The shape between two points. */
function drag(kind: ShapeKind, [x0, y0]: Point, [x1, y1]: Point, isRegular: boolean): Drawn {
  let [dx, dy] = [x1 - x0, y1 - y0]
  if (isRegular && isLinePreset(kind.preset)) {
    const step = Math.PI / 12
    const length = Math.hypot(dx, dy)
    const angle = Math.round(Math.atan2(dy, dx) / step) * step
    ;[dx, dy] = [length * Math.cos(angle), length * Math.sin(angle)]
  } else if (isRegular) {
    const side = Math.max(Math.abs(dx), Math.abs(dy))
    ;[dx, dy] = [Math.sign(dx || 1) * side, Math.sign(dy || 1) * side]
  }
  const look = lookOf(kind)
  if (kind.isLine) {
    if (dx < 0) look.flipH = true
    if (dy < 0) look.flipV = true
  }
  return {
    look,
    x: Math.min(x0, x0 + dx),
    y: Math.min(y0, y0 + dy),
    width: Math.round(Math.abs(dx)),
    height: Math.round(Math.abs(dy))
  }
}

// ── Where the shape goes ─────────────────────────────────────────────────────

/** What is under the pointer, with its scale on the screen. */
interface Surface {
  scale: number
  insert: (drawn: Drawn, kind: ShapeKind) => void
}

function insertInText(editor: Editor, drawn: Drawn | null, kind: ShapeKind): void {
  const [width, height] = drawn ? [drawn.width, drawn.height] : (kind.size ?? [96, 96])
  const shape: Omit<DocShape, 'id' | 'x' | 'y'> = {
    ...(drawn?.look ?? lookOf(kind)),
    width,
    height,
    wrap: 'front',
    ...(kind.isTextBox && { isTextBox: true })
  }
  const id = insertShape(editor, shape, drawn ? { x: drawn.x, y: drawn.y } : undefined)
  // One draws a text box to write in it.
  if (id && kind.isTextBox) requestAnimationFrame(() => shapeViewOf(editor.view, id)?.write())
}

function insertOnCanvas(id: string, drawn: Drawn, kind: ShapeKind): void {
  const commands = _$_canvasCommands.get(id)
  if (!commands) return
  const { look, x, y, width, height } = drawn
  if (kind.isTextBox) {
    commands.addText({
      x,
      y,
      w: Math.max(40, width),
      h: Math.max(30, height),
      content: { value: '', placeholder: 'Type text' }
    } as unknown as Shape)
    return
  }
  commands.addShape(ShapeType.Preset, {
    ...look,
    name: kind.name,
    x,
    y,
    w: width,
    h: height
  } as Partial<Shape>)
}

/** The slide or the design that is in front, with the element it is drawn on. */
function canvasUnder(x: number, y: number): (Surface & { left: number; top: number }) | null {
  for (const element of document.elementsFromPoint(x, y)) {
    const slide = element.closest<HTMLElement>('.konvajs-content')
    const design = element.closest<HTMLElement>('[data-design-canvas]')
    const host = slide ?? design
    if (!host) continue
    const id = host.closest<HTMLElement>('[data-canvas-id]')?.dataset.canvasId
    if (!id || !_$_canvasCommands.get(id)) continue
    const box = host.getBoundingClientRect()
    const scale = slide ? box.width / SLIDE_WIDTH : box.width / (host.offsetWidth || box.width)
    return {
      scale,
      left: box.left,
      top: box.top,
      insert: (drawn, kind) =>
        insertOnCanvas(
          id,
          { ...drawn, x: (drawn.x - box.left) / scale, y: (drawn.y - box.top) / scale },
          kind
        )
    }
  }
  return null
}

function surfaceAt(x: number, y: number): Surface | null {
  const canvas = canvasUnder(x, y)
  if (canvas) return canvas
  const shell = document
    .elementsFromPoint(x, y)
    .map((element) => element.closest('.editor-shell'))
    .find(Boolean)
  const entry = _$_wysiwygEditorsList.getDisplayedEntry()
  const editor = entry?.editor as Editor | undefined
  if (!shell?.contains(editor?.view.dom ?? null) || !editor?.isEditable) return null
  const { dom } = editor.view
  const scale = dom.getBoundingClientRect().width / (dom as HTMLElement).offsetWidth || 1
  return { scale, insert: (drawn, kind) => insertInText(editor, drawn, kind) }
}

// ── Drawing ──────────────────────────────────────────────────────────────────

let stopDrawing: (() => void) | null = null

export function startDrawing(id: string): void {
  stopDrawing?.()
  const kind = kindOf(id)
  if (!kind) return
  _$_shapeTool.set(id)
  const root = document.documentElement
  root.classList.add('is-drawing-shape')
  const preview = document.createElement('div')
  preview.className = 'shape-preview'
  document.body.append(preview)

  let surface: Surface | null = null
  let start: Point | null = null
  let points: Point[] = []
  let isDown = false

  const show = (drawn: Drawn | null): void => {
    const scale = surface?.scale ?? 1
    preview.style.cssText = drawn
      ? `left:${drawn.x}px;top:${drawn.y}px;width:${Math.max(1, drawn.width)}px;height:${Math.max(1, drawn.height)}px`
      : 'display:none'
    if (!drawn) return
    const look = { ...drawn.look, strokeWidth: (drawn.look.strokeWidth ?? 1) * scale }
    preview.innerHTML = shapeSvg(look, drawn.width, drawn.height)
  }
  const isNearStart = (): boolean =>
    points.length > 2 &&
    Math.hypot(points[0][0] - points.at(-1)![0], points[0][1] - points.at(-1)![1]) < 10

  const stop = (): void => {
    stopDrawing = null
    _$_shapeTool.set(null)
    root.classList.remove('is-drawing-shape')
    preview.remove()
    window.removeEventListener('pointerdown', onDown, true)
    window.removeEventListener('pointermove', onMove, true)
    window.removeEventListener('pointerup', onUp, true)
    window.removeEventListener('keydown', onKey, true)
    for (const name of SWALLOWED) window.removeEventListener(name, swallow, true)
  }

  const finish = (drawn: Drawn | null): void => {
    const target = surface
    stop()
    if (!drawn || !target) return
    rememberShape(kind.id)
    const { scale } = target
    target.insert(
      {
        ...drawn,
        width: Math.round(drawn.width / scale),
        height: Math.round(drawn.height / scale)
      },
      kind
    )
    // The click that ends the drawing is not one on the page.
    const swallowOnce = (event: Event): void => {
      event.preventDefault()
      event.stopImmediatePropagation()
    }
    window.addEventListener('click', swallowOnce, { capture: true, once: true })
    setTimeout(() => window.removeEventListener('click', swallowOnce, true), 50)
  }

  const onDown = (event: PointerEvent): void => {
    if (event.button) return stop()
    const found = surface ?? surfaceAt(event.clientX, event.clientY)
    // A press on the ribbon, a menu or another pane is for them.
    if (!found) return stop()
    event.preventDefault()
    event.stopImmediatePropagation()
    surface = found
    isDown = true
    start ??= [event.clientX, event.clientY]
    if (kind.freehand) points.push([event.clientX, event.clientY])
  }

  const onMove = (event: PointerEvent): void => {
    if (!surface || !start) return
    event.stopImmediatePropagation()
    const here: Point = [event.clientX, event.clientY]
    if (!kind.freehand) show(drag(kind, start, here, event.shiftKey))
    else if (isDown && kind.freehand === 'scribble') {
      points.push(here)
      show(handLine(points, kind, false))
    } else if (kind.freehand !== 'scribble') show(handLine([...points, here], kind, false))
  }

  const onUp = (event: PointerEvent): void => {
    if (!surface || !start || !isDown) return
    event.preventDefault()
    event.stopImmediatePropagation()
    isDown = false
    const here: Point = [event.clientX, event.clientY]
    if (kind.freehand === 'scribble') return finish(handLine(points, kind, isNearStart()))
    if (kind.freehand) {
      // One point for each press. The second press of a double click ends the line.
      if (Math.hypot(here[0] - points.at(-1)![0], here[1] - points.at(-1)![1]) > 6)
        points.push(here)
      if (isNearStart()) return finish(handLine(points.slice(0, -1), kind, true))
      const [last, before] = [points.at(-1)!, points.at(-2)]
      if (before && Math.hypot(last[0] - before[0], last[1] - before[1]) < 4) {
        finish(handLine(points, kind, false))
      }
      return
    }
    const drawn = drag(kind, start, here, event.shiftKey)
    if (Math.max(drawn.width, drawn.height) >= 6) return finish(drawn)
    const [width, height] = kind.size ?? [96, 96]
    finish({
      look: lookOf(kind),
      x: start[0],
      y: start[1],
      width: width * surface.scale,
      height: height * surface.scale
    })
  }

  const onKey = (event: KeyboardEvent): void => {
    if (event.key === 'Enter' && kind.freehand && points.length > 1) {
      finish(handLine(points, kind, false))
    } else if (event.key === 'Escape') stop()
    else return
    event.preventDefault()
    event.stopImmediatePropagation()
  }
  const SWALLOWED = ['mousedown', 'mouseup', 'dblclick'] as const
  const swallow = (event: Event): void => {
    if (!surface) return
    event.preventDefault()
    event.stopImmediatePropagation()
  }

  window.addEventListener('pointerdown', onDown, true)
  window.addEventListener('pointermove', onMove, true)
  window.addEventListener('pointerup', onUp, true)
  window.addEventListener('keydown', onKey, true)
  for (const name of SWALLOWED) window.addEventListener(name, swallow, true)
  stopDrawing = stop
}

/** One after another, they do not cover each other. */
let countAtOnce = 0

/** Without a pointer: at the cursor, or in the middle of the slide. */
export function insertAtOnce(id: string): boolean {
  const kind = kindOf(id)
  if (!kind || kind.freehand) return false
  const entry = _$_wysiwygEditorsList.getDisplayedEntry()
  const editor = entry?.editor as Editor | undefined
  if (!entry || !editor?.isEditable) return false
  rememberShape(id)
  const nodeview = _$_wysiwygEditorsList.getActiveNodeview(String(entry.id))
  const canvas = nodeview && _$_canvasCommands.get(nodeview.id)
  if (canvas && nodeview) {
    const [width, height] = kind.size ?? [96, 96]
    const shift = (countAtOnce++ % 6) * 24
    insertOnCanvas(
      nodeview.id,
      { look: lookOf(kind), x: 540 + shift, y: 260 + shift, width: width * 2, height: height * 2 },
      kind
    )
  } else insertInText(editor, null, kind)
  return true
}

export const isInHeader = (): boolean => !!get(_$_edgeEdit)
