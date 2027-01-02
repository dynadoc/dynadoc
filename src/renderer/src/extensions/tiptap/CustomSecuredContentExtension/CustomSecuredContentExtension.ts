/** A protected text: covered on the page, and sealed when it has a password. */
import { Node, mergeAttributes } from '@tiptap/core'
import { DOMSerializer } from '@tiptap/pm/model'
import { listOf, maskOf } from '../coveredText/coveredText'
import { toggleCoveredPopover } from '../coveredText/popover'
import SecuredPopover from './components/SecuredPopover.svelte'
import {
  SHIELD,
  fragmentOf,
  onOpened,
  openedText,
  needsPassword,
  protectText,
  unprotect,
  type ProtectOptions,
  type ShieldStorage
} from './securedContent'

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    CustomSecuredContentExtension: {
      /** Covers the selection, or the word at the cursor. */
      setSecuredContent: (options?: ProtectOptions) => ReturnType
      /** Puts a text back. One that is locked has to be opened first. */
      unsetSecuredContent: (pos?: number) => ReturnType
      toggleSecuredContent: (options?: ProtectOptions) => ReturnType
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

export const CustomSecuredContentExtension = Node.create<Record<string, never>, ShieldStorage>({
  name: SHIELD,
  inline: true,
  atom: true,
  selectable: true,
  group: 'inline',

  addAttributes() {
    return {
      id: text('id', null),
      /** The text, or the sealed text. */
      value: text('value'),
      /** The text with its formatting, when it is not sealed. */
      content: list('content'),
      /** The formatting of texts that were protected before `content`. */
      marks: list('marks'),
      context: list('context'),
      author: text('author', null),
      at: text('at', null),
      label: text('label'),
      hint: text('hint'),
      shieldMethod: text('shieldMethod', 'lock'),
      securityMethod: text('securityMethod', null),
      originalValueLength: {
        default: null,
        parseHTML: (element) => Number(element.getAttribute('originalValueLength')) || null
      },
      // Kept as they are: nothing reads them yet.
      includeUsers: list('includeUsers'),
      excludeUsers: list('excludeUsers'),
      includeGroups: list('includeGroups'),
      excludeGroups: list('excludeGroups')
    }
  },

  parseHTML() {
    return [{ tag: SHIELD }]
  },

  renderHTML({ HTMLAttributes }) {
    return [SHIELD, mergeAttributes(HTMLAttributes, { class: 'secured-content' })]
  },

  renderText({ node }) {
    return maskOf(node.attrs.originalValueLength || 8)
  },

  addStorage() {
    return { opened: new Map(), listeners: new Set(), timer: undefined }
  },

  onDestroy() {
    clearTimeout(this.storage.timer)
    this.storage.opened.clear()
  },

  addNodeView() {
    return ({ node: first, editor, getPos }) => {
      let node = first
      const dom = document.createElement('span')
      const face = document.createElement('button')
      const icon = document.createElement('i')
      const words = document.createElement('span')
      const open = document.createElement('span')
      dom.className = 'secured'
      dom.contentEditable = 'false'
      face.type = 'button'
      face.className = 'secured-face'
      words.className = 'secured-words'
      open.className = 'secured-open'
      face.append(icon, words)
      dom.append(face, open)

      const draw = (): void => {
        const { shieldMethod, label, originalValueLength, value } = node.attrs
        const isSecret = needsPassword(node)
        const opened = openedText(editor, node)
        const length = originalValueLength || (isSecret ? 10 : String(value).length)
        dom.dataset.look = shieldMethod || 'lock'
        dom.dataset.secret = String(isSecret)
        dom.classList.toggle('is-open', Boolean(opened))
        icon.className = `ph-light ${opened ? 'ph-lock-open' : isSecret ? 'ph-lock-key' : 'ph-eye-slash'}`
        // Never the text itself: it would be one click away in the page, and in a PDF.
        words.textContent = shieldMethod === 'lock' && label ? label : maskOf(length, 'x')
        open.replaceChildren()
        const content = opened && fragmentOf(editor, node)
        if (content) {
          open.append(DOMSerializer.fromSchema(editor.schema).serializeFragment(content))
        }
      }
      draw()
      const stop = onOpened(editor, draw)

      dom.addEventListener('click', (event) => {
        event.preventDefault()
        toggleCoveredPopover(SecuredPopover, dom, { editor, getPos })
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
        ignoreMutation: () => true,
        destroy: stop
      }
    }
  },

  addCommands() {
    return {
      setSecuredContent:
        (options = {}) =>
        ({ editor, state, dispatch }) => {
          const scope = options.scope ?? (state.selection.empty ? 'word' : 'selection')
          // Sealing takes a moment: it is done in its own step, after this command.
          if (dispatch) queueMicrotask(() => void protectText(editor, { ...options, scope }))
          return true
        },
      unsetSecuredContent:
        (pos) =>
        ({ editor, state, dispatch }) => {
          const at = pos ?? state.selection.from
          if (state.doc.nodeAt(at)?.type.name !== SHIELD) return false
          if (dispatch) queueMicrotask(() => unprotect(editor, at))
          return true
        },
      toggleSecuredContent:
        (options) =>
        ({ commands, state }) =>
          state.doc.nodeAt(state.selection.from)?.type.name === SHIELD
            ? commands.unsetSecuredContent()
            : commands.setSecuredContent(options)
    }
  }
})
