/** The shapes of a text: lines, rectangles, arrows, callouts… and text boxes. */
import { Node } from '@tiptap/core'
import { Fragment, Slice, type Node as PMNode } from '@tiptap/pm/model'
import { NodeSelection, Plugin, PluginKey, TextSelection } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import { get } from 'svelte/store'
import { _$_shapeSelection, _$_shapeWriting } from '../../../stores/shape.store'
import { isOpenShape } from './paintShape'
import {
  changeSelected,
  duplicateSelected,
  removeSelected,
  selectedShapes,
  selectShapes,
  shapesIn,
  withGroups,
  withNewIds
} from './shapeActions'
import { readShape, shapeElement } from './shapeMarkup'
import { ShapeView, shapeViewOf } from './ShapeView'
import { SHAPE_NODE, type DocShape } from './shape.types'
import { wrapTextPlugin } from './wrapText'

const isShape = (node?: PMNode | null): boolean => node?.type.name === SHAPE_NODE
/** It is beside the text, and not one of its letters. */
const isFloating = (node?: PMNode | null): boolean =>
  isShape(node) && node?.attrs.shape?.wrap !== 'inline'

/** Changes the shapes of a part of a text. */
function mapShapes(fragment: Fragment, change: (shape: DocShape) => DocShape): Fragment {
  const nodes: PMNode[] = []
  fragment.forEach((node) => {
    nodes.push(
      isShape(node)
        ? node.type.create({ shape: change(node.attrs.shape) }, null, node.marks)
        : node.isText
          ? node
          : node.copy(mapShapes(node.content, change))
    )
  })
  return Fragment.from(nodes)
}

/** A shape behind the text is pressed where there are no words over it. */
function shapeBehind(view: EditorView, event: MouseEvent): string | null {
  const target = event.target as Element
  if (!view.dom.contains(target) || target.closest('.doc-shape, img, table, button')) return null
  const under = document
    .elementsFromPoint(event.clientX, event.clientY)
    .map((element) => element.closest<HTMLElement>('.doc-shape.is-behind'))
    .find(Boolean)
  if (!under) return null
  const caret = document.caretRangeFromPoint?.(event.clientX, event.clientY)
  if (caret?.startContainer.nodeType === globalThis.Node.TEXT_NODE) {
    const { startContainer, startOffset } = caret
    const around = document.createRange()
    around.setStart(startContainer, Math.max(0, startOffset - 1))
    around.setEnd(startContainer, Math.min(startContainer.textContent!.length, startOffset + 1))
    const isOnWord = [...around.getClientRects()].some(
      ({ left, right, top, bottom }) =>
        event.clientX >= left &&
        event.clientX <= right &&
        event.clientY >= top &&
        event.clientY <= bottom
    )
    if (isOnWord) return null
  }
  return under.dataset.shape ?? null
}

export const CustomShapeExtension = Node.create({
  name: SHAPE_NODE,
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  draggable: false,
  priority: 1100,

  addAttributes() {
    return {
      shape: {
        default: null,
        parseHTML: (element) => readShape(element.dataset.docShape),
        rendered: false
      }
    }
  },

  parseHTML: () => [
    {
      tag: 'span[data-doc-shape]',
      priority: 100,
      getAttrs: (element) => (readShape((element as HTMLElement).dataset.docShape) ? null : false)
    }
  ],

  renderHTML: ({ node }) =>
    node.attrs.shape ? shapeElement(node.attrs.shape, node.type.schema) : ['span'],

  renderText: () => '',

  addNodeView() {
    return ({ editor, node, getPos }) => new ShapeView(editor, node, getPos)
  },

  onSelectionUpdate() {
    const { selection, doc } = this.editor.state
    const now = get(_$_shapeSelection)
    if (selection instanceof NodeSelection && isShape(selection.node)) {
      const { id } = selection.node.attrs.shape
      if (now?.editor !== this.editor || !now.ids.includes(id)) {
        _$_shapeSelection.set({ editor: this.editor, ids: withGroups(doc, [id]) })
      }
    } else if (now?.editor === this.editor) {
      _$_shapeWriting.set(null)
      _$_shapeSelection.set(null)
    }
  },

  onTransaction({ transaction }) {
    // The toolbar and the ribbon show the shape as it is now.
    if (transaction.docChanged && get(_$_shapeSelection)?.editor === this.editor) {
      _$_shapeSelection.update((selection) => selection && { ...selection })
    }
  },

  onDestroy() {
    if (get(_$_shapeSelection)?.editor === this.editor) {
      _$_shapeWriting.set(null)
      _$_shapeSelection.set(null)
    }
  },

  addProseMirrorPlugins() {
    const { editor } = this
    return [
      wrapTextPlugin(),
      new Plugin({
        key: new PluginKey('docShapeKeys'),
        props: {
          handleKeyDown(view, event) {
            const { selection } = view.state
            const isMod = event.metaKey || event.ctrlKey
            if (!(selection instanceof NodeSelection) || !isShape(selection.node)) {
              // The cursor goes past a shape that floats, as if it was not in the line.
              if (
                !(selection instanceof TextSelection) ||
                !selection.empty ||
                isMod ||
                event.altKey
              )
                return false
              const isBack = event.key === 'ArrowLeft' || event.key === 'Backspace'
              if (!isBack && event.key !== 'ArrowRight' && event.key !== 'Delete') return false
              let at = selection.from
              for (;;) {
                const $at = view.state.doc.resolve(at)
                if (!isFloating(isBack ? $at.nodeBefore : $at.nodeAfter)) break
                at += isBack ? -1 : 1
              }
              if (at !== selection.from) {
                view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, at)))
              }
              return false
            }
            const shape = selection.node.attrs.shape as DocShape
            if (event.keyCode === 229) {
              // A word that is composed has to start in the shape.
              shapeViewOf(view, shape.id)?.write()
              return false
            }
            if (isMod) {
              if (!/^d$/i.test(event.key)) return false
              return duplicateSelected() || true
            }
            if (event.key === 'Delete' || event.key === 'Backspace') return removeSelected()
            if (event.key === 'Enter' || event.key === 'F2') {
              shapeViewOf(view, shape.id)?.write()
              return true
            }
            if (event.key === 'Escape') {
              view.dispatch(
                view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(selection.to)))
              )
              return true
            }
            const step = event.shiftKey ? 10 : 1
            const move = {
              ArrowLeft: [-step, 0],
              ArrowRight: [step, 0],
              ArrowUp: [0, -step],
              ArrowDown: [0, step]
            }[event.key]
            if (move) {
              if (shape.wrap === 'inline') return false
              return changeSelected(({ x, y }) => ({ x: x + move[0], y: y + move[1] }))
            }
            if (event.key.length === 1 && !event.altKey) {
              if (!isOpenShape(shape)) shapeViewOf(view, shape.id)?.type(event.key)
              return true
            }
            return false
          },
          /** All the selected shapes are copied, not the last one only. */
          transformCopied(slice, view) {
            const { selection } = view.state
            if (!(selection instanceof NodeSelection) || !isShape(selection.node)) return slice
            const all = selectedShapes(editor)
            if (all.length < 2) return slice
            return new Slice(
              Fragment.from(all.map(({ shape }) => selection.node.type.create({ shape }))),
              0,
              0
            )
          },
          transformPasted(slice, view) {
            const given = shapesIn(view.state.schema.topNodeType.create(null, slice.content))
            if (!given.length) return slice
            const known = new Set(shapesIn(view.state.doc).map(({ shape }) => shape.id))
            const next = withNewIds(given.map(({ shape }) => shape))
            let i = 0
            const content = mapShapes(slice.content, (shape) => {
              const copy = next[i++]
              // Beside the first one, where it can be seen.
              return known.has(shape.id) ? { ...copy, x: copy.x + 16, y: copy.y + 16 } : copy
            })
            return new Slice(content, slice.openStart, slice.openEnd)
          },
          handlePaste(view, _event, slice) {
            const { selection } = view.state
            if (!(selection instanceof NodeSelection) || !isShape(selection.node)) return false
            // A paste comes beside the selected shape: it does not take its place.
            const shapes = shapesIn(view.state.schema.topNodeType.create(null, slice.content))
            const at = selection.to
            if (!shapes.length) {
              view.dispatch(
                view.state.tr
                  .setSelection(TextSelection.create(view.state.doc, at))
                  .replaceSelection(slice)
                  .scrollIntoView()
              )
              return true
            }
            view.dispatch(
              view.state.tr.insert(
                at,
                shapes.map(({ shape }) => selection.node.type.create({ shape }))
              )
            )
            selectShapes(
              editor,
              shapes.map(({ shape }) => shape.id)
            )
            return true
          },
          handleDOMEvents: {
            mousedown(view, event) {
              const id = event.button === 0 || event.button === 2 ? shapeBehind(view, event) : null
              if (!id) return false
              event.preventDefault()
              selectShapes(editor, [id])
              return true
            },
            cut() {
              // The others go with the one the editor cuts.
              const all = selectedShapes(editor)
              if (all.length > 1) queueMicrotask(() => removeLeft(all.map(({ shape }) => shape.id)))
              return false
            }
          }
        }
      })
    ]

    function removeLeft(ids: string[]): void {
      const { tr } = editor.state
      for (const { pos, shape } of shapesIn(tr.doc).reverse()) {
        if (ids.includes(shape.id)) tr.delete(pos, pos + 1)
      }
      if (tr.docChanged) editor.view.dispatch(tr)
    }
  }
})
