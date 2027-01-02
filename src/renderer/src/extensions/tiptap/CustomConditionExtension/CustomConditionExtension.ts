/** A text that is shown when a variable has a value: one document for several readers. */
import { Mark, mergeAttributes, type Editor } from '@tiptap/core'
import type { Mark as PMMark, Node as PMNode } from '@tiptap/pm/model'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { v4 as uuid } from 'uuid'
import { toggleCoveredPopover } from '../coveredText/popover'
import ConditionPopover from './components/ConditionPopover.svelte'
import { isMet, type Condition } from './conditions'

export const CONDITION = 'condition'

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    CustomCondition: {
      setCondition: (condition: Condition) => ReturnType
      updateCondition: (id: string, condition: Condition) => ReturnType
      /** The text stays, and is always shown. */
      removeCondition: (id: string) => ReturnType
    }
  }
}

export interface ConditionOptions {
  /** The value of a variable of the document now. */
  valueOf: (variable: string) => unknown
  /** Calls back when a variable changes. Returns the way to stop. */
  onVariables: (listener: () => void) => () => void
}

export const conditionOf = (node: PMNode): PMMark | undefined =>
  node.marks.find((mark) => mark.type.name === CONDITION)

const key = new PluginKey<DecorationSet>('condition')

const attribute = (name: string) => ({
  default: '',
  parseHTML: (element: HTMLElement) => element.getAttribute(`data-${name}`) ?? '',
  renderHTML: (attributes: Record<string, unknown>) => ({ [`data-${name}`]: attributes[name] })
})

/** Every place that has a mark with this name. */
function rangesOf(doc: PMNode, id: string): { from: number; to: number; mark: PMMark }[] {
  const ranges: { from: number; to: number; mark: PMMark }[] = []
  doc.descendants((node, pos) => {
    const mark = node.isInline ? conditionOf(node) : undefined
    if (mark?.attrs.id === id) ranges.push({ from: pos, to: pos + node.nodeSize, mark })
  })
  return ranges
}

/** A small button before each conditional text, which says when it is shown. */
function flag(editor: Editor, mark: PMMark, isOn: boolean): HTMLElement {
  const button = document.createElement('span')
  button.className = `covered-note condition-flag ${isOn ? 'is-on' : 'is-off'}`
  button.contentEditable = 'false'
  button.setAttribute('role', 'button')
  button.title = `@${mark.attrs.variable}`
  const icon = document.createElement('i')
  icon.className = `ph-light ${isOn ? 'ph-git-branch' : 'ph-eye-closed'}`
  button.append(icon)
  button.addEventListener('mousedown', (event) => event.preventDefault())
  button.addEventListener('click', (event) => {
    event.preventDefault()
    toggleCoveredPopover(ConditionPopover, button, { editor, condition: mark.attrs })
  })
  return button
}

function decorate(
  doc: PMNode,
  editor: Editor,
  valueOf: ConditionOptions['valueOf']
): DecorationSet {
  const decorations: Decoration[] = []
  let last = ''
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return
    let isAllOff = node.childCount > 0
    node.forEach((child, offset) => {
      const mark = conditionOf(child)
      const isOn = !mark || isMet(mark.attrs as Condition, valueOf(mark.attrs.variable))
      isAllOff &&= !isOn
      const from = pos + 1 + offset
      if (mark) {
        decorations.push(
          Decoration.inline(from, from + child.nodeSize, {
            class: isOn ? 'is-condition-on' : 'is-condition-off'
          })
        )
        if (mark.attrs.id !== last) {
          decorations.push(
            Decoration.widget(from, () => flag(editor, mark, isOn), {
              side: -1,
              marks: [],
              key: `condition-${mark.attrs.id}-${isOn}-${JSON.stringify(mark.attrs)}`
            })
          )
        }
      }
      last = mark?.attrs.id ?? ''
    })
    if (isAllOff) {
      decorations.push(
        Decoration.node(pos, pos + node.nodeSize, { class: 'is-condition-off-block' })
      )
    }
  })
  return DecorationSet.create(doc, decorations)
}

export const CustomConditionExtension = Mark.create<ConditionOptions>({
  name: CONDITION,
  // Typing at the end goes on with the text, as for bold.
  inclusive: true,

  addOptions() {
    return { valueOf: () => undefined, onVariables: () => () => {} }
  },

  addAttributes() {
    return {
      id: attribute('id'),
      variable: attribute('variable'),
      op: attribute('op'),
      value: attribute('value')
    }
  },

  parseHTML() {
    return [{ tag: 'span[data-condition]' }]
  },

  renderHTML({ HTMLAttributes }) {
    return ['span', mergeAttributes({ 'data-condition': '' }, HTMLAttributes), 0]
  },

  addCommands() {
    return {
      setCondition:
        (condition) =>
        ({ tr, state, dispatch }) => {
          const { from, to, empty } = tr.selection
          if (empty || !condition.variable) return false
          if (dispatch) {
            tr.addMark(from, to, state.schema.marks[CONDITION].create({ id: uuid(), ...condition }))
          }
          return true
        },
      updateCondition:
        (id, condition) =>
        ({ tr, state, dispatch }) => {
          const ranges = rangesOf(tr.doc, id)
          if (!ranges.length) return false
          const mark = state.schema.marks[CONDITION].create({ ...condition, id })
          if (dispatch) ranges.forEach(({ from, to }) => tr.addMark(from, to, mark))
          return true
        },
      removeCondition:
        (id) =>
        ({ tr, dispatch }) => {
          const ranges = rangesOf(tr.doc, id)
          if (dispatch) ranges.forEach(({ from, to, mark }) => tr.removeMark(from, to, mark))
          return ranges.length > 0
        }
    }
  },

  addProseMirrorPlugins() {
    const { editor } = this
    const { valueOf, onVariables } = this.options
    return [
      new Plugin({
        key,
        state: {
          init: (_config, { doc }) => decorate(doc, editor, valueOf),
          apply: (tr, shown) =>
            tr.docChanged || tr.getMeta(key) ? decorate(tr.doc, editor, valueOf) : shown
        },
        props: { decorations: (state) => key.getState(state) },
        view(view) {
          let timer: ReturnType<typeof setTimeout> | undefined
          // A form can fill several variables at once.
          const stop = onVariables(() => {
            clearTimeout(timer)
            timer = setTimeout(() => {
              if (!view.isDestroyed) view.dispatch(view.state.tr.setMeta(key, true))
            }, 60)
          })
          return {
            destroy: () => {
              clearTimeout(timer)
              stop()
            }
          }
        }
      })
    ]
  }
})
