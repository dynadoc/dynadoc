/** How changes look in the text, and the small window about the one under the pointer. */
import type { Editor } from '@tiptap/core'
import type { Node as PMNode } from '@tiptap/pm/model'
import { Plugin, PluginKey, type EditorState } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { isCoveredPopoverOpen, toggleCoveredPopover } from '../coveredText/popover'
import ChangePopover from './components/ChangePopover.svelte'
import { reviewerColor } from './changeMarks'
import { changeParts, listChanges, type Change, type ChangeKind, type ChangePart } from './changes'

export interface ReviewFilter {
  /** Empty or missing: everyone, everything. */
  authors?: string[]
  kinds?: ChangeKind[]
}

interface Look {
  decorations: DecorationSet
}

const key = new PluginKey<Look>('reviewLook')

export const isShown = (
  { author, kind }: { author: string; kind: ChangeKind },
  { authors, kinds }: ReviewFilter
): boolean =>
  (!authors?.length || authors.includes(author)) && (!kinds?.length || kinds.includes(kind))

const lists = new WeakMap<PMNode, Change[]>()
/** The changes of a document: read again only when it has changed. */
export function changesOf(doc: PMNode): Change[] {
  const known = lists.get(doc)
  if (known) return known
  const changes = listChanges(doc)
  lists.set(doc, changes)
  return changes
}

/** Whether nothing of a paragraph is left once the changes of a kind are settled. */
function isOnly(block: PMNode, kind: ChangeKind): boolean {
  if (block.attrs.change?.kind !== kind) return false
  const name = kind === 'insert' ? 'insertion' : 'deletion'
  let isSo = true
  block.forEach((child) => {
    if (!child.marks.some((mark) => mark.type.name === name)) isSo = false
  })
  return isSo
}

function look(doc: PMNode, filter: ReviewFilter): Look {
  const parts = changeParts(doc)
  if (!parts.length) return { decorations: DecorationSet.empty }
  const decorations: Decoration[] = []
  const changed = new Map<number, { node: PMNode; author: string }>()

  for (const part of parts) {
    if (!isShown(part, filter)) {
      if (!part.block) {
        decorations.push(
          Decoration.inline(part.from, part.to, { class: `is-unmarked-${part.kind}` })
        )
      }
      continue
    }
    const { author, block } = part
    const around = block ? { node: part.node, pos: part.from } : part.paragraph
    if (around) changed.set(around.pos, { node: around.node, author })
    if (block) decorations.push(blockLook(part))
  }
  for (const [pos, { node, author }] of changed) {
    decorations.push(
      Decoration.node(pos, pos + node.nodeSize, {
        class: 'has-change',
        style: `--review-color: ${reviewerColor(author)}`
      })
    )
  }
  return { decorations: DecorationSet.create(doc, decorations) }
}

function blockLook({ node, from, to, kind, id }: ChangePart): Decoration {
  const names = [node.isTextblock ? `review-break-${kind}` : `review-block-${kind}`]
  if (node.isTextblock && kind !== 'format' && isOnly(node, kind)) names.push(`is-only-${kind}`)
  return Decoration.node(from, to, { class: names.join(' '), 'data-change-id': id })
}

/** The change at a place of the text, the innermost one first. */
export function changeAt({ doc }: EditorState, pos: number): Change | null {
  const inside = changesOf(doc).filter(({ parts }) =>
    parts.some(({ node, from, to, block }) =>
      block ? pos === from + (node.isTextblock ? 1 : 0) : pos >= from && pos <= to
    )
  )
  const width = ({ parts }: Change): number => (parts[0].block ? 1e9 : 0)
  return inside.sort((a, b) => width(a) - width(b) || b.at - a.at)[0] ?? null
}

const HOVER_MS = 450
const LEAVE_MS = 250

function hoverWindow(editor: Editor): {
  over: (event: Event) => void
  close: () => void
} {
  let timer: ReturnType<typeof setTimeout> | undefined
  let shown: HTMLElement | null = null
  let closeWindow: (() => void) | undefined
  const isInside = (target: EventTarget | null): boolean =>
    target instanceof Element &&
    Boolean(shown?.contains(target) || target.closest('.covered-popover'))

  const leave = (event: Event): void => {
    clearTimeout(timer)
    if (!isInside(event.target)) timer = setTimeout(close, LEAVE_MS)
  }
  const close = (): void => {
    clearTimeout(timer)
    document.removeEventListener('mouseover', leave)
    closeWindow?.()
    closeWindow = undefined
    shown = null
  }
  const open = (anchor: HTMLElement): void => {
    const id = anchor.dataset.id
    const change = changesOf(editor.state.doc).filter((one) => one.id === id)
    if (!change.length || !anchor.isConnected || editor.isDestroyed) return
    close()
    // Something is being written in another window.
    if (isCoveredPopoverOpen()) return
    shown = anchor
    closeWindow = toggleCoveredPopover(ChangePopover, anchor, { editor, id })
    document.addEventListener('mouseover', leave)
  }
  return {
    close,
    over(event) {
      const target = (event.target as Element | null)?.closest?.<HTMLElement>('[data-change]')
      clearTimeout(timer)
      if (target && target !== shown) timer = setTimeout(() => open(target), HOVER_MS)
    }
  }
}

export function reviewLookPlugin(getFilter: () => ReviewFilter, editor: Editor): Plugin<Look> {
  const hover = hoverWindow(editor)
  return new Plugin<Look>({
    key,
    state: {
      init: (_config, { doc }) => look(doc, getFilter()),
      apply: (tr, value) => (tr.docChanged || tr.getMeta(key) ? look(tr.doc, getFilter()) : value)
    },
    view: () => ({ destroy: hover.close }),
    props: {
      decorations: (state) => key.getState(state)?.decorations,
      handleDOMEvents: {
        mouseover: (_view, event) => {
          hover.over(event)
          return false
        },
        keydown: () => {
          hover.close()
          return false
        }
      }
    }
  })
}
reviewLookPlugin.key = key
