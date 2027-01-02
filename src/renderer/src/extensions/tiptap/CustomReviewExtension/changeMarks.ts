/** The marks and the attribute that hold tracked changes, in the document and its HTML. */
import { Extension, Mark, mergeAttributes } from '@tiptap/core'
import type { BlockChange, ChangeInfo, ChangeKind } from './changes'

/** One colour for each reviewer, dark enough on paper. */
const HUES = [355, 215, 145, 275, 25, 185, 320, 95]

export function reviewerColor(author: string): string {
  let hash = 0
  for (const letter of author) hash = (hash * 31 + letter.charCodeAt(0)) >>> 0
  return `hsl(${HUES[hash % HUES.length]} 65% 40%)`
}

const readInfo = (element: HTMLElement): ChangeInfo => ({
  id: element.getAttribute('data-id') || crypto.randomUUID(),
  author: element.getAttribute('data-author') || element.getAttribute('author') || '',
  at:
    Number(element.getAttribute('data-at') || element.getAttribute('data-timestamp')) || Date.now()
})

const writeInfo = ({ id, author, at }: ChangeInfo): Record<string, unknown> => ({
  'data-id': id,
  'data-author': author,
  'data-at': at,
  style: `--review-color: ${reviewerColor(author)}`
})

const hidden = { default: null, rendered: false }

function changeMark(name: string, kind: ChangeKind, tag: 'ins' | 'del' | 'span'): Mark {
  return Mark.create({
    name,
    // Above the looks, so that the line of a change is not cut by them.
    priority: 1100,
    inclusive: false,

    addAttributes() {
      return {
        id: hidden,
        author: { ...hidden, default: '' },
        at: { ...hidden, default: 0 },
        ...(kind === 'format' ? { before: { ...hidden, default: '[]' } } : {})
      }
    },

    parseHTML() {
      // Documents from before had one kind of element for both.
      const older = ['review', 'span[data-suggestion]'].map((selector) => ({
        tag: selector,
        priority: 1100,
        getAttrs: (element: HTMLElement) => {
          const mode = element.getAttribute('data-mode') || element.getAttribute('mode') || 'insert'
          return mode === kind && readInfo(element)
        }
      }))
      return [
        {
          tag: `${tag}[data-change="${kind}"]`,
          priority: 1100,
          getAttrs: (element) => ({
            ...readInfo(element),
            ...(kind === 'format' ? { before: element.getAttribute('data-before') || '[]' } : {})
          })
        },
        ...(kind === 'format' ? [] : older)
      ]
    },

    renderHTML({ mark, HTMLAttributes }) {
      return [
        tag,
        mergeAttributes(HTMLAttributes, {
          ...writeInfo(mark.attrs as ChangeInfo),
          'data-change': kind,
          class: `review-${kind}`,
          ...(kind === 'format' ? { 'data-before': mark.attrs.before } : {})
        }),
        0
      ]
    }
  })
}

const readBlock = (element: HTMLElement): BlockChange | null => {
  try {
    return JSON.parse(element.getAttribute('data-block-change') || 'null')
  } catch {
    return null
  }
}

const BlockChanges = Extension.create({
  name: 'blockChanges',
  addGlobalAttributes() {
    return [
      {
        types: 'nodes',
        attributes: {
          change: {
            default: null,
            // The second half of a paragraph that is split is not the same change.
            keepOnSplit: false,
            parseHTML: readBlock,
            renderHTML: ({ change }) =>
              change ? { 'data-block-change': JSON.stringify(change) } : {}
          }
        }
      }
    ]
  }
})

export const changeExtensions = [
  changeMark('insertion', 'insert', 'ins'),
  changeMark('deletion', 'delete', 'del'),
  changeMark('formatChange', 'format', 'span'),
  BlockChanges
]
