import type { NodeView } from '@tiptap/pm/view'

type Stops = Pick<NodeView, 'stopEvent'>

/**
 * Whether the document leaves an event to the block it happened in. A part
 * marked `data-own-events` (a code editor) gets all of its own: otherwise a
 * click selects the block and the first letter typed replaces it.
 */
export function keepsEvent(view: Stops | null | undefined, event: Event): boolean {
  const target = event.target
  if (target instanceof Element && target.closest('[data-own-events]')) return true
  return view?.stopEvent?.(event) ?? false
}
