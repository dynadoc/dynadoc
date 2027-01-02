/** Comments on the text, with their replies. */
import { Mark, mergeAttributes, type Editor } from '@tiptap/core'
import { Fragment, Slice, type Node as PMNode } from '@tiptap/pm/model'
import { Plugin, PluginKey, type EditorState, type Transaction } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import {
  COMMENT,
  commentAt,
  commentMarks,
  commentsOf,
  plainText,
  type CommentEntry,
  type WordCommentAttrs
} from './comments'
import { focusWordComment } from './stores/commentFocus.store'

export interface CommentText {
  text?: string
  html?: string
}

interface CommentState {
  /** The text that a comment is being written about. */
  draft: { from: number; to: number } | null
  /** The comment that is open. */
  active: string | null
}

export const commentKey = new PluginKey<CommentState>('wordComment')

const ENTITIES: Record<string, string> = { quot: '"', apos: "'", lt: '<', gt: '>', amp: '&' }

/** Reads the signs written as entities, once, without reading the text as HTML. */
const decodeOnce = (text: string): string =>
  text.replace(/&(?:#x([\da-f]{1,6})|#(\d{1,7})|([a-z]+));/gi, (whole, hex, decimal, name) => {
    if (name) return ENTITIES[name.toLowerCase()] ?? whole
    const code = hex ? parseInt(hex, 16) : Number(decimal)
    return code <= 0x10ffff ? String.fromCodePoint(code) : whole
  })

/** Comments from Word come with their signs written twice as entities. */
function readThread(element: HTMLElement): CommentEntry[] {
  let raw = element.getAttribute('data-word-comment-thread') ?? ''
  for (let i = 0; raw && i < 3; i += 1) {
    try {
      const thread = JSON.parse(raw)
      if (!Array.isArray(thread)) return []
      // The converter gives the date in words.
      return thread.map(({ date, ...entry }) => ({
        ...entry,
        createdAt: entry.createdAt || Date.parse(date ?? '') || 0
      }))
    } catch {
      raw = decodeOnce(raw)
    }
  }
  return []
}

const newEntry = (author: string, { text, html }: CommentText): CommentEntry => ({
  id: crypto.randomUUID(),
  author,
  text: text || (html ? plainText(html) : ''),
  ...(html ? { html } : {}),
  createdAt: Date.now()
})

/** Gives a comment new values, or takes it out with null. */
function change(
  { doc }: EditorState,
  tr: Transaction,
  id: string,
  next: (attrs: WordCommentAttrs) => WordCommentAttrs | null
): boolean {
  doc.descendants((node, pos) => {
    for (const mark of commentMarks(node)) {
      if (mark.attrs.id !== id) continue
      const attrs = next(mark.attrs as WordCommentAttrs)
      if (attrs === mark.attrs) continue
      tr.removeMark(pos, pos + node.nodeSize, mark)
      if (attrs) tr.addMark(pos, pos + node.nodeSize, mark.type.create({ ...attrs }))
    }
  })
  return tr.docChanged
}

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    wordComment: {
      /** Shows which text the comment being written is about, or nothing with null. */
      setCommentDraft: (range: { from: number; to: number } | null) => ReturnType
      setActiveComment: (id: string | null) => ReturnType
      addWordComment: (
        comment: CommentText,
        author: string,
        range?: { from: number; to: number }
      ) => ReturnType
      replyWordComment: (id: string, comment: CommentText, author: string) => ReturnType
      updateWordComment: (id: string, entryId: string, comment: CommentText) => ReturnType
      deleteWordCommentReply: (id: string, entryId: string) => ReturnType
      resolveWordComment: (id: string, resolved?: boolean) => ReturnType
      deleteWordComments: (ids: string[]) => ReturnType
    }
  }
}

export interface WordCommentOptions {
  /** A comment was clicked in the text. */
  onOpen: (editor: Editor) => void
}

export const CustomWordCommentExtension = Mark.create<WordCommentOptions>({
  name: COMMENT,

  addOptions() {
    return { onOpen: () => {} }
  },

  inclusive: false,
  // Two comments can be about the same text.
  excludes: '',

  addAttributes() {
    return {
      id: {
        default: null,
        parseHTML: (el) => el.getAttribute('data-word-comment-id'),
        renderHTML: ({ id }) => ({ 'data-word-comment-id': id })
      },
      author: {
        default: '',
        parseHTML: (el) => el.getAttribute('data-word-comment-author') || el.getAttribute('author'),
        renderHTML: ({ author }) => ({ 'data-word-comment-author': author })
      },
      createdAt: {
        default: 0,
        parseHTML: (el) =>
          Date.parse(el.getAttribute('data-word-comment-created-at') || '') || Date.now(),
        renderHTML: ({ createdAt }) =>
          createdAt ? { 'data-word-comment-created-at': new Date(createdAt).toISOString() } : {}
      },
      resolved: {
        default: false,
        parseHTML: (el) => el.getAttribute('data-word-comment-resolved') === 'true',
        renderHTML: ({ resolved }) => ({ 'data-word-comment-resolved': String(Boolean(resolved)) })
      },
      thread: {
        default: [],
        parseHTML: readThread,
        renderHTML: ({ thread }) =>
          thread?.length ? { 'data-word-comment-thread': JSON.stringify(thread) } : {}
      }
    }
  },

  parseHTML() {
    return [{ tag: 'span[data-word-comment-id]', priority: 1000 }]
  },

  renderHTML({ mark, HTMLAttributes }) {
    const names = ['word-comment-highlight', mark.attrs.resolved && 'word-comment-resolved']
    return ['span', mergeAttributes(HTMLAttributes, { class: names.filter(Boolean).join(' ') }), 0]
  },

  addCommands() {
    return {
      setCommentDraft:
        (draft) =>
        ({ tr, dispatch }) => {
          // The window to write it takes the place of the formatting tools.
          dispatch?.(tr.setMeta(commentKey, { draft }).setMeta('bubbleMenu', draft ? 'hide' : null))
          return true
        },
      setActiveComment:
        (active) =>
        ({ tr, dispatch }) => {
          dispatch?.(tr.setMeta(commentKey, { active }))
          return true
        },
      addWordComment:
        (comment, author, range) =>
        ({ state, tr, dispatch }) => {
          const { from, to } = range ?? state.selection
          if (from === to || !(comment.text || comment.html)) return false
          const id = crypto.randomUUID()
          const entry = newEntry(author, comment)
          const attrs = { id, author, createdAt: entry.createdAt, resolved: false, thread: [entry] }
          tr.addMark(from, to, this.type.create(attrs))
          if (!tr.docChanged) return false
          dispatch?.(tr.setMeta(commentKey, { draft: null, active: id }))
          return true
        },
      replyWordComment:
        (id, comment, author) =>
        ({ state, tr, dispatch }) => {
          if (!comment.text && !comment.html) return false
          const reply = newEntry(author, comment)
          // An answer opens the question again.
          const isDone = change(state, tr, id, (attrs) => ({
            ...attrs,
            resolved: false,
            thread: [...(attrs.thread ?? []), reply]
          }))
          if (isDone) dispatch?.(tr)
          return isDone
        },
      updateWordComment:
        (id, entryId, comment) =>
        ({ state, tr, dispatch }) => {
          const isDone = change(state, tr, id, (attrs) => ({
            ...attrs,
            thread: attrs.thread.map((entry) =>
              entry.id === entryId
                ? {
                    ...newEntry(entry.author, comment),
                    id: entry.id,
                    createdAt: entry.createdAt
                  }
                : entry
            )
          }))
          if (isDone) dispatch?.(tr)
          return isDone
        },
      deleteWordCommentReply:
        (id, entryId) =>
        ({ state, tr, dispatch }) => {
          const isDone = change(state, tr, id, (attrs) => ({
            ...attrs,
            thread: attrs.thread.filter((entry) => entry.id !== entryId)
          }))
          if (isDone) dispatch?.(tr)
          return isDone
        },
      resolveWordComment:
        (id, resolved = true) =>
        ({ state, tr, dispatch }) => {
          const isDone = change(state, tr, id, (attrs) => ({ ...attrs, resolved }))
          if (isDone) dispatch?.(tr)
          return isDone
        },
      deleteWordComments:
        (ids) =>
        ({ state, tr, dispatch }) => {
          ids.forEach((id) => change(state, tr, id, () => null))
          if (tr.docChanged) dispatch?.(tr)
          return tr.docChanged
        }
    }
  },

  addProseMirrorPlugins() {
    const { editor, options } = this
    return [
      new Plugin<CommentState>({
        key: commentKey,
        state: {
          init: () => ({ draft: null, active: null }),
          apply(tr, value) {
            const next = { ...value, ...(tr.getMeta(commentKey) as Partial<CommentState>) }
            if (!next.draft || !tr.docChanged) return next
            const from = tr.mapping.map(next.draft.from, 1)
            const to = tr.mapping.map(next.draft.to, -1)
            return { ...next, draft: from < to ? { from, to } : null }
          }
        },
        props: {
          decorations(state) {
            const { draft, active } = commentKey.getState(state) ?? {}
            const looks: Decoration[] = []
            if (draft)
              looks.push(Decoration.inline(draft.from, draft.to, { class: 'comment-draft' }))
            const open = active && commentsOf(state.doc).find(({ id }) => id === active)
            if (open) looks.push(Decoration.inline(open.from, open.to, { class: 'comment-active' }))
            return DecorationSet.create(state.doc, looks)
          },
          handleClick(view, pos, event) {
            const isOn = (event.target as Element | null)?.closest?.('[data-word-comment-id]')
            const comment = isOn ? commentAt(view.state.doc, pos) : null
            const { active } = commentKey.getState(view.state) ?? {}
            if (comment) {
              focusWordComment(comment.id, { scroll: false })
              options.onOpen(editor)
            }
            if (active !== (comment?.id ?? null)) {
              view.dispatch(view.state.tr.setMeta(commentKey, { active: comment?.id ?? null }))
            }
            return false
          },
          // A copy is a comment of its own. What was cut and pasted stays the same one.
          transformPasted(slice, view) {
            const known = new Set(commentsOf(view.state.doc).map(({ id }) => id))
            const names = new Map<string, string>()
            const copy = (fragment: Fragment): Fragment => {
              const nodes: PMNode[] = []
              fragment.forEach((node) => {
                const marks = node.marks.map((mark) => {
                  if (mark.type.name !== COMMENT || !known.has(mark.attrs.id)) return mark
                  const id = names.get(mark.attrs.id) ?? crypto.randomUUID()
                  names.set(mark.attrs.id, id)
                  return mark.type.create({ ...mark.attrs, id })
                })
                nodes.push((node.isText ? node : node.copy(copy(node.content))).mark(marks))
              })
              return Fragment.from(nodes)
            }
            return known.size
              ? new Slice(copy(slice.content), slice.openStart, slice.openEnd)
              : slice
          }
        }
      })
    ]
  }
})
