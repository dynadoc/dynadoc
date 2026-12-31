import { BulletList } from '@tiptap/extension-bullet-list'
import { OrderedList } from '@tiptap/extension-ordered-list'
import { TaskList } from '@tiptap/extension-task-list'
import { TaskItem } from '@tiptap/extension-task-item'
import ListItem from '@tiptap/extension-list-item'
import { Extension, InputRule, type CommandProps, type Editor } from '@tiptap/core'
import { Plugin, NodeSelection, TextSelection, PluginKey } from 'prosemirror-state'
import type { Node as PMNode } from '@tiptap/pm/model'
import { get } from 'svelte/store'
import {
  readLevels,
  type LevelStyle,
  type ListKind,
  type ListLevels,
  type NumberFormat,
  type NodeAttrs
} from './listLevels'
import { listNumberingPlugin, type ItemMark } from './listNumbering'
import { autoNumbering } from './listPreferences'
import {
  applyLevels,
  applyStyle,
  continueNumber,
  currentItem,
  indentText,
  isInList,
  isPlainText,
  joinNext,
  joinPrevious,
  leaveLevel,
  moveLevel,
  removeList,
  removeNumberAtStart,
  setLevel,
  setNumber,
  toggleList
} from './listStructure'

export const listMarkerSelectionKey = new PluginKey('listMarkerSelection')

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    officeLists: {
      /** One level down in a list; away from the margin for other text. */
      indent: () => ReturnType
      outdent: () => ReturnType
      setListLevel: (level: number) => ReturnType
      removeList: () => ReturnType
      /** The look of the level of the cursor, in its whole list. */
      setListStyle: (
        kind: 'orderedList' | 'bulletList',
        styleOf: (level: number, current: LevelStyle | undefined) => LevelStyle
      ) => ReturnType
      /** The look of all the levels. */
      setListLevels: (kind: 'orderedList' | 'bulletList', levels: ListLevels) => ReturnType
      setListNumber: (value: number) => ReturnType
      continueListNumber: () => ReturnType
    }
  }
}

/**
 * Merges attributes into a clean HTML object.
 * Note: Svelte/Tiptap prefers data-attributes for custom state.
 */
function normalizeListAttrs(attrs: NodeAttrs): NodeAttrs {
  const next = { ...attrs }
  const styles: string[] = []

  if (next.styleType) {
    styles.push(`list-style-type:${next.styleType}`)
    next['data-list-style'] = next.styleType
  }
  if (next.stylePosition) {
    styles.push(`list-style-position:${next.stylePosition}`)
    next['data-list-position'] = next.stylePosition
  }
  if (next.markerColor) {
    styles.push(`--list-marker-color:${next.markerColor}`)
  }
  if (next.markerSize) {
    styles.push(`--list-marker-size:${next.markerSize}`)
  }
  if (next.markerWeight) {
    styles.push(`--list-marker-weight:${next.markerWeight}`)
  }

  if (styles.length) {
    next.style = [next.style, styles.join(';')].filter(Boolean).join('; ')
  }

  if (next.preset) {
    next['data-list-preset'] = next.preset
  }

  // Cleanup internal keys so they don't render as invalid HTML attributes
  delete next.styleType
  delete next.levels
  delete next.stylePosition
  delete next.preset
  delete next.markerColor
  delete next.markerSize
  delete next.markerWeight

  return next
}

function readNumber(value: string | null): number | null {
  const parsed = Number.parseInt(value ?? '', 10)
  return Number.isFinite(parsed) ? parsed : null
}

/** What every kind of list keeps. */
const listAttributes = {
  /** The look of each level; only the outermost list has it. */
  levels: {
    default: null as ListLevels | null,
    parseHTML: (element: HTMLElement) => readLevels(element.getAttribute('data-list-levels')),
    renderHTML: ({ levels }: NodeAttrs) =>
      levels ? { 'data-list-levels': JSON.stringify(levels) } : {}
  },
  stylePosition: {
    default: null,
    parseHTML: (element: HTMLElement) => element.style.listStylePosition || null
  },
  markerColor: {
    default: null,
    parseHTML: (element: HTMLElement) =>
      element.style.getPropertyValue('--list-marker-color') || null
  },
  markerSize: {
    default: null,
    parseHTML: (element: HTMLElement) =>
      element.style.getPropertyValue('--list-marker-size') || null
  },
  markerWeight: {
    default: null,
    parseHTML: (element: HTMLElement) =>
      element.style.getPropertyValue('--list-marker-weight') || null
  }
}

const styleTypeAttribute = {
  default: null,
  parseHTML: (element: HTMLElement) => element.style.listStyleType || null
}

function normalizeListItemAttrs(attrs: NodeAttrs): NodeAttrs {
  const next = { ...attrs }
  const styles: string[] = []

  if (next.markerColor) {
    styles.push(`--list-marker-color:${next.markerColor}`)
  }
  if (next.markerSize) {
    styles.push(`--list-marker-size:${next.markerSize}`)
  }
  if (next.markerWeight) {
    styles.push(`--list-marker-weight:${next.markerWeight}`)
  }
  if (next.markerFont) {
    styles.push(`--list-marker-font:${next.markerFont}`)
  }
  if (next.markerStyle) {
    styles.push(`--list-marker-style:${next.markerStyle}`)
  }
  if (next.markerDecoration) {
    styles.push(`--list-marker-decoration:${next.markerDecoration}`)
  }
  if (next.markerBg) {
    styles.push(`--list-marker-bg:${next.markerBg}`)
  }
  if (next.markerShadow) {
    styles.push(`--list-marker-shadow:${next.markerShadow}`)
  }
  if (next.markerTransform) {
    styles.push(`--list-marker-transform:${next.markerTransform}`)
  }
  if (next.matchContent) {
    next['data-match-content'] = 'true'
  }

  if (styles.length) {
    next.style = [next.style, styles.join(';')].filter(Boolean).join('; ')
  }

  delete next.markerColor
  delete next.markerSize
  delete next.markerWeight
  delete next.markerFont
  delete next.markerStyle
  delete next.markerDecoration
  delete next.markerBg
  delete next.markerShadow
  delete next.markerTransform
  delete next.matchContent

  return next
}

export const CustomListItem = ListItem.extend({
  content: 'block+', // Crucial: Allows H1/H2 inside the LI
  addAttributes() {
    return {
      ...this.parent?.(),
      markerColor: {
        default: null,
        parseHTML: (element) => element.style.getPropertyValue('--list-marker-color') || null
      },
      markerSize: {
        default: null,
        parseHTML: (element) => element.style.getPropertyValue('--list-marker-size') || null
      },
      markerWeight: {
        default: null,
        parseHTML: (element) => element.style.getPropertyValue('--list-marker-weight') || null
      },
      markerFont: {
        default: null,
        parseHTML: (element) => element.style.getPropertyValue('--list-marker-font') || null
      },
      markerStyle: {
        default: null,
        parseHTML: (element) => element.style.getPropertyValue('--list-marker-style') || null
      },
      markerDecoration: {
        default: null,
        parseHTML: (element) => element.style.getPropertyValue('--list-marker-decoration') || null
      },
      markerBg: {
        default: null,
        parseHTML: (element) => element.style.getPropertyValue('--list-marker-bg') || null
      },
      markerShadow: {
        default: null,
        parseHTML: (element) => element.style.getPropertyValue('--list-marker-shadow') || null
      },
      markerTransform: {
        default: null,
        parseHTML: (element) => element.style.getPropertyValue('--list-marker-transform') || null
      },
      matchContent: {
        default: true,
        parseHTML: (element) => element.getAttribute('data-match-content') !== 'false'
      },
      value: {
        default: null,
        // The next item counts on: it must not start from the same number.
        keepOnSplit: false,
        parseHTML: (element) => readNumber(element.getAttribute('value')),
        renderHTML: (attributes) => (attributes.value === null ? {} : { value: attributes.value })
      }
    }
  },
  renderHTML({ HTMLAttributes }) {
    return ['li', normalizeListItemAttrs(HTMLAttributes), 0]
  },
  // The keys of lists are in `ListCommands`.
  addKeyboardShortcuts() {
    return {}
  },
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: listMarkerSelectionKey,
        state: {
          init: () => ({ listPos: null as number | null }),
          apply: (tr, value) => {
            const meta = tr.getMeta('selectingAllMarkers')
            if (meta?.listPos != null) {
              return { listPos: meta.listPos }
            }
            if (tr.selectionSet) {
              return { listPos: null }
            }
            return value
          }
        },
        view: (view) => {
          let lastListPos: number | null = null
          const updateClasses = (listPos: number | null): void => {
            if (lastListPos != null) {
              const prevDom = view.nodeDOM(lastListPos) as HTMLElement | null
              prevDom?.classList.remove(
                'list-markers-selected',
                'orderedList-selected',
                'bulletList-selected'
              )
            }
            if (listPos != null) {
              const nextDom = view.nodeDOM(listPos) as HTMLElement | null
              if (nextDom) {
                nextDom.classList.add('list-markers-selected')
                const node = view.state.doc.nodeAt(listPos)
                if (node?.type?.name === 'orderedList') {
                  nextDom.classList.add('orderedList-selected')
                }
                if (node?.type?.name === 'bulletList') {
                  nextDom.classList.add('bulletList-selected')
                }
              }
            }
            lastListPos = listPos
          }
          updateClasses(listMarkerSelectionKey.getState(view.state)?.listPos ?? null)
          return {
            update: (nextView) => {
              const listPos = listMarkerSelectionKey.getState(nextView.state)?.listPos ?? null
              if (listPos !== lastListPos) {
                updateClasses(listPos)
              }
            },
            destroy: () => {
              updateClasses(null)
            }
          }
        }
      })
    ]
  },
  addNodeView() {
    return ({ node, getPos, editor, decorations }) => {
      const container = document.createElement('li')
      container.className = 'ms-office-li'

      const marker = document.createElement('span')
      marker.className = 'li-marker'
      marker.contentEditable = 'false'
      marker.setAttribute('aria-hidden', 'true')
      const label = document.createElement('span')
      label.className = 'li-label'
      marker.append(label)

      // Set the text cursor so the user feels they can "format" it
      marker.style.cursor = 'text'

      const content = document.createElement('div')
      content.className = 'li-content'

      // The number is drawn by the first line, before its text: see editor.css.
      const isOnNumber = ({ target, clientX }: MouseEvent): boolean => {
        if (target instanceof Node && marker.contains(target)) return true
        if (target !== content.firstElementChild || !container.matches('.is-inline')) return false
        const { left, right } = target.getBoundingClientRect()
        return getComputedStyle(target).direction === 'rtl' ? clientX > right : clientX < left
      }

      container.addEventListener('mousedown', (event) => {
        // No text cursor in a number.
        if (isOnNumber(event)) event.preventDefault()
      })

      container.addEventListener('click', (event) => {
        if (!isOnNumber(event)) return
        event.preventDefault()
        event.stopPropagation()

        if (typeof getPos === 'function') {
          const pos = getPos()
          const { selection } = editor.state
          const isAlreadySelected =
            selection instanceof NodeSelection &&
            selection.node?.type?.name === 'listItem' &&
            selection.from === pos

          if (isAlreadySelected) {
            const resolved = editor.state.doc.resolve(pos)
            const parentDepth = resolved.depth - 1
            if (parentDepth >= 0) {
              const parentList = resolved.node(parentDepth)
              const listPos = resolved.before(parentDepth)
              if (
                parentList.type?.name === 'orderedList' ||
                parentList.type?.name === 'bulletList'
              ) {
                const tr = editor.state.tr.setSelection(
                  TextSelection.create(editor.state.doc, listPos, listPos + parentList.nodeSize)
                )
                tr.setMeta('selectingAllMarkers', { listPos })
                editor.view.dispatch(tr)
                editor.commands.focus()
                return
              }
            }
          }

          // setNodeSelection is what creates that "box" highlight around the marker
          editor.commands.setNodeSelection(pos)
        }
      })

      container.addEventListener('contextmenu', (event) => {
        if (isOnNumber(event) && typeof getPos === 'function') {
          const pos = getPos()
          editor.commands.setNodeSelection(pos)
        }
      })

      marker.addEventListener('keydown', (event) => {
        if (event.key.length === 1 && !event.ctrlKey && !event.metaKey) {
          editor.commands.focus('start')
        }
      })

      const applyAttrs = (attrs: NodeAttrs): void => {
        if (attrs.markerColor) {
          container.style.setProperty('--list-marker-color', attrs.markerColor)
        } else {
          container.style.removeProperty('--list-marker-color')
        }
        if (attrs.markerSize) {
          container.style.setProperty('--list-marker-size', attrs.markerSize)
        } else {
          container.style.removeProperty('--list-marker-size')
        }
        if (attrs.markerWeight) {
          container.style.setProperty('--list-marker-weight', attrs.markerWeight)
        } else {
          container.style.removeProperty('--list-marker-weight')
        }
        if (attrs.markerFont) {
          container.style.setProperty('--list-marker-font', attrs.markerFont)
        } else {
          container.style.removeProperty('--list-marker-font')
        }
        if (attrs.markerStyle) {
          container.style.setProperty('--list-marker-style', attrs.markerStyle)
        } else {
          container.style.removeProperty('--list-marker-style')
        }
        if (attrs.markerDecoration) {
          container.style.setProperty('--list-marker-decoration', attrs.markerDecoration)
        } else {
          container.style.removeProperty('--list-marker-decoration')
        }
        if (attrs.markerBg) {
          container.style.setProperty('--list-marker-bg', attrs.markerBg)
        } else {
          container.style.removeProperty('--list-marker-bg')
        }
        if (attrs.markerShadow) {
          container.style.setProperty('--list-marker-shadow', attrs.markerShadow)
        } else {
          container.style.removeProperty('--list-marker-shadow')
        }
        if (attrs.markerTransform) {
          container.style.setProperty('--list-marker-transform', attrs.markerTransform)
        } else {
          container.style.removeProperty('--list-marker-transform')
        }

        if (attrs.matchContent) {
          container.setAttribute('data-match-content', 'true')
        } else {
          container.removeAttribute('data-match-content')
        }
      }

      const applyMark = (item: PMNode, marks: readonly { spec?: NodeAttrs }[]): void => {
        const mark = marks.find(({ spec }) => spec?.listItem)?.spec as ItemMark | undefined
        if (!mark) return
        label.textContent = mark.label
        const first = item.firstChild
        container.classList.toggle('is-carrier', !mark.label)
        container.classList.toggle('is-inline', !!first?.isTextblock && !first.type.spec.code)
        container.dataset.align = mark.align
        container.dataset.follow = mark.follow
        // "initial" is no value: without it an item would have the one of the item it is in.
        const looks: Record<string, string> = {
          '--li-label': JSON.stringify(mark.label),
          '--li-at': `${mark.at}pt`,
          '--li-width': `${mark.width}pt`,
          '--li-font': mark.font,
          '--li-size': mark.size,
          '--li-color': mark.color,
          '--li-weight': mark.bold ? '700' : '',
          '--li-style': mark.italic ? 'italic' : ''
        }
        for (const [name, value] of Object.entries(looks)) {
          container.style.setProperty(name, value || 'initial')
        }
      }

      applyAttrs(node.attrs || {})
      applyMark(node, decorations)
      container.append(marker, content)

      return {
        dom: container,
        contentDOM: content,
        update: (updatedNode, updatedDecorations) => {
          if (updatedNode.type.name !== node.type.name) return false
          applyAttrs(updatedNode.attrs || {})
          applyMark(updatedNode, updatedDecorations)
          return true
        }
      }
    }
  }
})

/** `type` is what programs that only know HTML read. */
const HTML_TYPES: Record<string, string> = {
  'upper-alpha': 'A',
  'lower-alpha': 'a',
  'upper-roman': 'I',
  'lower-roman': 'i'
}

export const CustomOrderedList = OrderedList.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      ...listAttributes,
      preset: {
        default: 'default',
        parseHTML: (element) => element.getAttribute('data-list-preset') || 'default'
      },
      styleType: {
        default: null,
        parseHTML: (element) => {
          const type = element.getAttribute('type')
          const named = Object.keys(HTML_TYPES).find((name) => HTML_TYPES[name] === type)
          return styleTypeAttribute.parseHTML(element) ?? named ?? null
        }
      },
      type: { default: null, rendered: false },
      /** The first number, when the list does not start from 1. */
      start: {
        default: null,
        parseHTML: (element) => readNumber(element.getAttribute('start')),
        renderHTML: ({ start }) => (start === null || start === 1 ? {} : { start })
      },
      /** Goes on from the last number of the list before, at the same level. */
      continues: {
        default: false,
        parseHTML: (element) => element.getAttribute('data-list-continues') === 'true',
        renderHTML: ({ continues }) => (continues ? { 'data-list-continues': 'true' } : {})
      },
      /** Written by older versions, which put a start in sub-lists that has no meaning. */
      continueAuto: {
        default: false,
        parseHTML: (element) => element.getAttribute('data-list-continue') === 'true',
        renderHTML: ({ continueAuto }) => (continueAuto ? { 'data-list-continue': 'true' } : {})
      }
    }
  },
  renderHTML({ node, HTMLAttributes }) {
    const type = HTML_TYPES[node.attrs.styleType as string]
    return ['ol', { ...normalizeListAttrs(HTMLAttributes), ...(type ? { type } : {}) }, 0]
  },
  addCommands() {
    return { toggleOrderedList: () => (props) => toggle(props, 'orderedList') }
  },
  addInputRules() {
    return []
  }
})

export const CustomBulletList = BulletList.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      ...listAttributes,
      preset: {
        default: 'default',
        parseHTML: (element) => element.getAttribute('data-list-preset') || 'default'
      },
      styleType: styleTypeAttribute
    }
  },
  renderHTML({ HTMLAttributes }) {
    return ['ul', normalizeListAttrs(HTMLAttributes), 0]
  },
  addCommands() {
    return { toggleBulletList: () => (props) => toggle(props, 'bulletList') }
  },
  addInputRules() {
    return []
  }
})

export const CustomTaskList = TaskList.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      ...listAttributes,
      preset: {
        default: 'task',
        parseHTML: (element) => element.getAttribute('data-list-preset') || 'task'
      }
    }
  },
  renderHTML({ HTMLAttributes }) {
    return ['ul', { ...normalizeListAttrs(HTMLAttributes), 'data-type': this.name }, 0]
  },
  addCommands() {
    return { toggleTaskList: () => (props) => toggle(props, 'taskList') }
  }
})

export const CustomTaskItem = TaskItem.extend({
  content: 'block+',
  addKeyboardShortcuts() {
    return {}
  }
}).configure({ nested: true })

const toggle = ({ state, tr }: CommandProps, kind: ListKind): boolean => toggleList(state, tr, kind)

// Asking a state of Tiptap for `tr` again brings its document up to date.
const move = ({ state }: CommandProps, step: 1 | -1): boolean => {
  const hasIndented = indentText(state, state.tr, step)
  return moveLevel(state, state.tr, step) || hasIndented
}

/** Number signs typed at the start of a line, as in `1.`, `a)` or `I.` */
const TYPED_NUMBER = /^(\d{1,3}|[aAiI])([.)])\s$/
const TYPED_BULLET = /^\s*[-+*]\s$/
const TYPED_FORMATS: Record<string, NumberFormat> = {
  a: 'lower-alpha',
  A: 'upper-alpha',
  i: 'lower-roman',
  I: 'upper-roman'
}

/** The commands and the keys of all lists. */
export const ListCommands = Extension.create({
  name: 'listCommands',

  addCommands() {
    return {
      indent: () => (props) => move(props, 1),
      outdent: () => (props) => move(props, -1),
      setListLevel:
        (level) =>
        ({ state, tr }) =>
          setLevel(state, tr, level),
      removeList:
        () =>
        ({ state, tr }) =>
          removeList(state, tr),
      setListStyle:
        (kind, styleOf) =>
        ({ state, tr }) =>
          applyStyle(state, tr, kind, styleOf),
      setListLevels:
        (kind, levels) =>
        ({ state, tr }) =>
          applyLevels(state, tr, kind, levels),
      setListNumber:
        (value) =>
        ({ state, tr }) =>
          setNumber(state, tr, value),
      continueListNumber:
        () =>
        ({ state, tr }) =>
          continueNumber(state, tr)
    }
  },

  addKeyboardShortcuts() {
    const change = (command: (props: CommandProps) => boolean) => (): boolean =>
      this.editor.commands.command(command)
    const backspace = change(
      ({ state, tr }) => removeNumberAtStart(state, tr) || joinPrevious(state, tr)
    )
    const remove = change(({ state, tr }) => joinNext(state, tr))
    // In a list the key must not take the focus to the next button.
    const tab = (step: 1 | -1) => (): boolean => {
      if (!isInList(this.editor.state)) return false
      this.editor.commands.command(({ state, tr }) => moveLevel(state, tr, step))
      return true
    }
    return {
      Tab: tab(1),
      'Shift-Tab': tab(-1),
      Enter: ({ editor }) => {
        const { $from, empty } = editor.state.selection
        if (!isInList(editor.state) || !$from.parent.isTextblock || $from.parent.type.spec.code) {
          return false
        }
        if (empty && editor.commands.command(({ state, tr }) => leaveLevel(state, tr))) return true
        if (isPlainText(editor.state)) return editor.commands.splitBlock()
        return editor.commands.splitListItem($from.node(-1).type.name)
      },
      Backspace: backspace,
      'Mod-Backspace': backspace,
      Delete: remove,
      'Mod-Delete': remove
    }
  },

  addInputRules() {
    const canStart = (editor: Editor): boolean => get(autoNumbering) && !isInList(editor.state)
    return [
      new InputRule({
        find: TYPED_BULLET,
        handler: ({ state, range }) => {
          if (!canStart(this.editor)) return null
          state.tr.delete(range.from, range.to)
          toggleList(state, state.tr, 'bulletList')
          return undefined
        }
      }),
      new InputRule({
        find: TYPED_NUMBER,
        handler: ({ state, range, match: [, typed, sign] }) => {
          if (!canStart(this.editor)) return null
          const format = TYPED_FORMATS[typed] ?? 'decimal'
          state.tr.delete(range.from, range.to)
          if (format === 'decimal' && sign === '.') toggleList(state, state.tr, 'orderedList')
          else {
            applyStyle(state, state.tr, 'orderedList', (level, current) => ({
              ...current,
              format,
              text: `%${level + 1}${sign}`
            }))
          }
          const first = Number(typed)
          const { tr } = state
          if (first > 1 && currentItem(state)?.index === 0) setNumber(state, tr, first)
          return undefined
        }
      })
    ]
  },

  addProseMirrorPlugins() {
    return [listNumberingPlugin()]
  }
})
