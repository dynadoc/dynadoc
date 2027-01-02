/**
 * Visibility: a text that is hidden, or a note, for who writes the document.
 * Neither is shown to who reads it, prints it or gets a copy.
 */
import { Node, mergeAttributes } from '@tiptap/core'
import { v4 as uuid } from 'uuid'
import { currentAuthor } from '../../../services/currentAuthor'
import { coverableRanges, listOf, takeText, textOf } from '../coveredText/coveredText'
import { toggleCoveredPopover } from '../coveredText/popover'
import NotePopover from './components/NotePopover.svelte'
import { NOTE_KINDS, type NoteKind } from './noteKinds'

export const VISIBILITY = 'visibility'

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    CustomProgrammingStyleComment: {
      /** Hides the selection. */
      setProgrammingStyleComment: () => ReturnType
      /** Shows the hidden text again. */
      unsetProgrammingStyleComment: (pos?: number) => ReturnType
      toggleProgrammingStyleComment: () => ReturnType
      /** Puts a note at the cursor, for who writes the document. */
      addAuthorNote: (kind: NoteKind, note?: string) => ReturnType
    }
  }
}

const text = (name: string, fallback: string | null = '') => ({
  default: fallback,
  parseHTML: (element: HTMLElement) => element.getAttribute(name) || fallback,
  renderHTML: (attributes: Record<string, unknown>) =>
    attributes[name] ? { [name]: attributes[name] } : {}
})

const list = (name: string) => ({
  default: [] as unknown[],
  parseHTML: (element: HTMLElement) => listOf(element.getAttribute(name)),
  renderHTML: (attributes: Record<string, unknown>) => {
    const items = listOf(attributes[name])
    return items.length ? { [name]: JSON.stringify(items) } : {}
  }
})

export const CustomProgrammingStyleCommentExtension = Node.create({
  name: VISIBILITY,
  inline: true,
  atom: true,
  selectable: true,
  group: 'inline',

  addAttributes() {
    return {
      id: text('id', null),
      value: text('value'),
      /** The text with its formatting. */
      content: list('content'),
      /** The formatting of texts that were hidden before `content`. */
      marks: list('marks'),
      context: list('context'),
      author: text('author', null),
      at: text('at', null),
      kind: text('kind', 'hidden'),
      note: text('note')
    }
  },

  parseHTML() {
    return [{ tag: VISIBILITY }]
  },

  renderHTML({ HTMLAttributes }) {
    return [VISIBILITY, mergeAttributes(HTMLAttributes, { class: 'programming-style-comment' })]
  },

  renderText() {
    return ''
  },

  addNodeView() {
    return ({ node: first, editor, getPos }) => {
      let node = first
      const dom = document.createElement('span')
      const icon = document.createElement('i')
      const words = document.createElement('span')
      dom.className = 'covered-note'
      dom.contentEditable = 'false'
      dom.setAttribute('role', 'button')
      dom.append(icon, words)
      const draw = (): void => {
        const kind = NOTE_KINDS.find(({ id }) => id === node.attrs.kind) ?? NOTE_KINDS[0]
        dom.dataset.kind = kind.id
        icon.className = `ph-light ${kind.icon}`
        words.textContent = node.attrs.note || node.attrs.value || '…'
        dom.title = node.attrs.note || node.attrs.value
      }
      draw()
      dom.addEventListener('click', (event) => {
        event.preventDefault()
        toggleCoveredPopover(NotePopover, dom, { editor, getPos })
      })
      return {
        dom,
        update(next) {
          if (next.type !== node.type) return false
          node = next
          draw()
          return true
        },
        stopEvent: (event) => event.type === 'mousedown' || event.type === 'click',
        ignoreMutation: () => true
      }
    }
  },

  addCommands() {
    const made = (): Record<string, unknown> => ({
      id: uuid(),
      author: currentAuthor(),
      at: new Date().toISOString()
    })
    return {
      setProgrammingStyleComment:
        () =>
        ({ tr, state, dispatch }) => {
          const { from, to } = tr.selection
          const { ranges } = coverableRanges(tr.doc, from, to, VISIBILITY)
          if (!ranges.length) return false
          if (!dispatch) return true
          for (const range of ranges.reverse()) {
            const node = state.schema.nodes[VISIBILITY].create({
              ...made(),
              ...takeText(tr.doc, range)
            })
            tr.replaceWith(range.from, range.to, node)
          }
          return true
        },
      unsetProgrammingStyleComment:
        (pos) =>
        ({ tr, state, dispatch }) => {
          const at = pos ?? tr.selection.from
          const node = tr.doc.nodeAt(at)
          if (node?.type.name !== VISIBILITY) return false
          if (dispatch) tr.replaceWith(at, at + node.nodeSize, textOf(state.schema, node.attrs))
          return true
        },
      toggleProgrammingStyleComment:
        () =>
        ({ commands, state }) =>
          state.doc.nodeAt(state.selection.from)?.type.name === VISIBILITY
            ? commands.unsetProgrammingStyleComment()
            : commands.setProgrammingStyleComment(),
      addAuthorNote:
        (kind, note = '') =>
        ({ tr, state, dispatch }) => {
          const { to } = tr.selection
          const node = state.schema.nodes[VISIBILITY].create({ ...made(), kind, note })
          if (!tr.doc.resolve(to).parent.isTextblock) return false
          if (dispatch) tr.insert(to, node)
          return true
        }
    }
  }
})
