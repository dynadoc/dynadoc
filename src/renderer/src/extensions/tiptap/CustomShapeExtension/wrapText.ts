/**
 * The text goes around a shape.
 *
 * A float cannot do it: the pages are floats that come first, and no float may be above
 * an earlier one. So each paragraph beside a shape is a box of its own, with an empty
 * float at its start that leaves the place of the shape free.
 */
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view'
import { scaleOf } from './shapeActions'
import { SHAPE_NODE, type DocShape } from './shape.types'

interface Gap {
  pos: number
  side: 'left' | 'right' | 'whole'
  /** From the top of the paragraph. */
  top: number
  bottom: number
  width: number
}

const key = new PluginKey<DecorationSet>('docShapeWrap')
/** Between the text and a shape. */
const SPACE = 10
/** A box does not go over the end of a page: a long text stays as it is. */
const HIGHEST = 700
const TURNS = 6

const isAround = ({ wrap }: DocShape): boolean => wrap === 'square' || wrap === 'topBottom'
const idOf = ({ pos, side }: Pick<Gap, 'pos' | 'side'>): string => `${pos}:${side}`

function spacer(side: Gap['side']): HTMLElement {
  const element = document.createElement('span')
  element.className = 'shape-gap'
  element.dataset.gap = side
  element.contentEditable = 'false'
  element.style.float = side === 'right' ? 'right' : 'left'
  return element
}

/** The paragraphs beside the shapes, and the place each one leaves free. */
function gapsOf(view: EditorView): Gap[] {
  const shapes: { shape: DocShape; box: DOMRect }[] = []
  view.state.doc.descendants((node, pos) => {
    if (node.type.name !== SHAPE_NODE || !isAround(node.attrs.shape)) return
    const dom = view.nodeDOM(pos)
    if (dom instanceof HTMLElement)
      shapes.push({ shape: node.attrs.shape, box: dom.getBoundingClientRect() })
  })
  if (!shapes.length) return []
  const scale = scaleOf(view)
  const gaps = new Map<string, Gap>()
  view.state.doc.descendants((node, pos) => {
    if (node.type.name === 'table') return false
    if (!node.isTextblock) return !node.isAtom
    const dom = view.nodeDOM(pos)
    if (!(dom instanceof HTMLElement)) return false
    const block = dom.getBoundingClientRect()
    for (const { shape, box } of shapes) {
      const [top, bottom] = [box.top - SPACE * scale * 0.5, box.bottom + SPACE * scale * 0.5]
      if (block.bottom <= top || block.top >= bottom || block.height / scale > HIGHEST) continue
      if (box.right <= block.left || box.left >= block.right) continue
      const [before, after] = [box.left - block.left, block.right - box.right]
      // The text takes the wider side. Where there is no room for words, it goes under.
      const room = Math.max(before, after) / scale
      const side =
        shape.wrap === 'topBottom' || room < 60 ? 'whole' : before > after ? 'right' : 'left'
      const width =
        side === 'whole'
          ? block.width / scale
          : (side === 'right' ? block.right - box.left : box.right - block.left) / scale + SPACE
      const gap: Gap = {
        pos,
        side,
        top: Math.max(0, (top - block.top) / scale),
        bottom: (bottom - block.top) / scale,
        width
      }
      const same = gaps.get(idOf(gap))
      gaps.set(
        idOf(gap),
        same
          ? {
              ...gap,
              top: Math.min(same.top, gap.top),
              bottom: Math.max(same.bottom, gap.bottom),
              width: Math.max(same.width, gap.width)
            }
          : gap
      )
    }
    return false
  })
  return [...gaps.values()]
}

/** Gives each gap its size. Returns whether one changed. */
function fit(view: EditorView, gaps: Gap[]): boolean {
  const scale = scaleOf(view)
  let hasChanged = false
  for (const { pos, side, top, bottom, width } of gaps) {
    const dom = view.nodeDOM(pos)
    const node = view.state.doc.nodeAt(pos)
    if (!(dom instanceof HTMLElement) || !node) continue
    const element = dom.querySelector<HTMLElement>(`:scope > .shape-gap[data-gap="${side}"]`)
    if (!element) continue
    // No higher than the text: the next paragraph has a gap of its own.
    const end = view.coordsAtPos(pos + node.nodeSize - 1, -1).bottom
    const text = (end - dom.getBoundingClientRect().top) / scale
    const height = side === 'whole' ? bottom : Math.max(1, Math.min(bottom, text))
    const outside = top > 1 ? `inset(${Math.round(Math.min(top, height))}px 0 0 0)` : 'none'
    const look = `width:${Math.round(width)}px;height:${Math.round(height)}px;shape-outside:${outside}`
    if (element.dataset.look === look) continue
    element.dataset.look = look
    element.style.cssText = `float:${side === 'right' ? 'right' : 'left'};${look}`
    hasChanged = true
  }
  return hasChanged
}

export const wrapTextPlugin = (): Plugin =>
  new Plugin<DecorationSet>({
    key,
    state: {
      init: () => DecorationSet.empty,
      apply: (tr, set) => tr.getMeta(key) ?? set.map(tr.mapping, tr.doc)
    },
    props: {
      decorations: (state) => key.getState(state)
    },
    view(view) {
      let frame = 0
      let turns = 0
      let known = ''
      const layout = (): void => {
        frame = 0
        if (view.isDestroyed || !view.dom.isConnected) return
        const gaps = gapsOf(view)
        const next = gaps.map(idOf).join()
        const drawn = key.getState(view.state)?.find().length ?? 0
        let hasChanged = false
        if (next !== known || (!gaps.length && drawn) || (gaps.length && !drawn)) {
          known = next
          hasChanged = true
          const blocks = new Set(gaps.map(({ pos }) => pos))
          const set = DecorationSet.create(view.state.doc, [
            ...gaps.map((gap) =>
              Decoration.widget(gap.pos + 1, () => spacer(gap.side), {
                side: -2,
                key: gap.side,
                ignoreSelection: true
              })
            ),
            ...[...blocks].map((pos) =>
              Decoration.node(pos, pos + (view.state.doc.nodeAt(pos)?.nodeSize ?? 0), {
                class: 'has-shape-gap'
              })
            )
          ])
          view.dispatch(view.state.tr.setMeta(key, set).setMeta('addToHistory', false))
        }
        hasChanged = fit(view, gaps) || hasChanged
        // A gap moves the text, which may bring other lines beside the shape.
        if (hasChanged && ++turns < TURNS) plan()
        else turns = 0
      }
      const plan = (): void => {
        frame ||= requestAnimationFrame(layout)
      }
      const size = new ResizeObserver(() => {
        if (key.getState(view.state)?.find().length) plan()
      })
      size.observe(view.dom)
      plan()
      return {
        update: (_view, before) => {
          if (before.doc !== view.state.doc) {
            turns = 0
            plan()
          }
        },
        destroy: () => {
          cancelAnimationFrame(frame)
          size.disconnect()
        }
      }
    }
  })
