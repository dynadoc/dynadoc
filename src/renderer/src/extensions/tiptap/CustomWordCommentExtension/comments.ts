/** The comments of a document: each is a mark on the text it is about. */
import type { Mark, Node as PMNode } from '@tiptap/pm/model'

export interface CommentEntry {
  id: string
  author: string
  text: string
  /** With its looks, when it has any. */
  html?: string
  createdAt: number
}

export interface WordCommentAttrs {
  id: string
  author: string
  createdAt: number
  resolved: boolean
  /** The comment, then the replies to it. */
  thread: CommentEntry[]
}

export interface CommentItem extends WordCommentAttrs {
  from: number
  to: number
  /** The text that it is about. */
  quote: string
}

export const COMMENT = 'wordComment'

export const commentMarks = (node: PMNode): Mark[] =>
  node.marks.filter((mark) => mark.type.name === COMMENT)

const lists = new WeakMap<PMNode, CommentItem[]>()

export function commentsOf(doc: PMNode): CommentItem[] {
  const known = lists.get(doc)
  if (known) return known
  const found = new Map<string, CommentItem>()
  doc.descendants((node, pos) => {
    for (const mark of commentMarks(node)) {
      const attrs = mark.attrs as WordCommentAttrs
      const item = found.get(attrs.id)
      const text = node.isText ? (node.text ?? '') : ''
      if (item) {
        item.quote += item.to < pos && text ? ` ${text}` : text
        item.to = pos + node.nodeSize
      } else {
        found.set(attrs.id, {
          ...attrs,
          thread: Array.isArray(attrs.thread) ? attrs.thread : [],
          from: pos,
          to: pos + node.nodeSize,
          quote: text
        })
      }
    }
  })
  const comments = [...found.values()]
  lists.set(doc, comments)
  return comments
}

export const commentAt = (doc: PMNode, pos: number): CommentItem | null =>
  commentsOf(doc)
    .filter(({ from, to }) => from <= pos && pos <= to)
    .sort((a, b) => a.to - a.from - (b.to - b.from))[0] ?? null

export const plainText = (html: string): string =>
  new DOMParser().parseFromString(html, 'text/html').body.textContent?.trim() ?? ''

export const entryText = (entry?: Partial<CommentEntry>): string =>
  entry?.text || (entry?.html ? plainText(entry.html) : '')
