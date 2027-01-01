import type { EditorView } from '@tiptap/pm/view'

/** Frames the text must stay still before the layout counts as settled. */
const STILL_FRAMES = 4
/** The pages of a long text are counted over several frames; no longer than this. */
const MAX_FRAMES = 90

const scrollParentOf = (dom: HTMLElement): HTMLElement | null => {
  for (let el = dom.parentElement; el; el = el.parentElement) {
    if (
      /(auto|scroll)/.test(getComputedStyle(el).overflowY) &&
      el.scrollHeight > el.clientHeight + 1
    ) {
      return el
    }
  }
  return null
}

const topOf = (view: EditorView, pos: number): number | null => {
  try {
    return view.coordsAtPos(Math.min(pos, view.state.doc.content.size)).top
  } catch {
    return null
  }
}

/** The cursor when it is in sight, else the first text in sight. */
const placeInSight = (view: EditorView, box: DOMRect): number | null => {
  const { head } = view.state.selection
  const cursor = topOf(view, head)
  if (cursor !== null && cursor >= box.top && cursor < box.bottom - 24) return head
  const text = view.dom.getBoundingClientRect()
  const left = Math.max(text.left, box.left) + Math.min(text.width, box.width) / 2
  for (let top = Math.max(text.top, box.top) + 8; top < box.bottom; top += 24) {
    const found = view.posAtCoords({ left, top })
    // Between two pages there is no text; what is found there can be far away.
    const at = found && topOf(view, found.pos)
    if (found && typeof at === 'number' && Math.abs(at - top) < 60) return found.pos
  }
  return null
}

/** Notes the words the reader is at. What it returns, called once the text moved, goes back to them. */
export function rememberPlace(view: EditorView): () => void {
  const dom = view.dom as HTMLElement
  const scroller = scrollParentOf(dom)
  const box = scroller?.getBoundingClientRect()
  const atStart = !scroller || scroller.scrollTop < 4
  const place = box && !atStart ? placeInSight(view, box) : null
  const before = place === null ? null : topOf(view, place)
  if (place === null || before === null || !scroller) return () => undefined
  return () => follow(view, scroller, place, before)
}

function follow(view: EditorView, scroller: HTMLElement, place: number, before: number): void {
  let still = 0
  let stopped = false
  const stop = (): void => {
    stopped = true
  }
  const gestures = ['wheel', 'pointerdown', 'keydown', 'touchstart'] as const
  gestures.forEach((name) =>
    window.addEventListener(name, stop, { capture: true, once: true, passive: true })
  )
  const end = (): void =>
    gestures.forEach((name) => window.removeEventListener(name, stop, { capture: true }))

  const step = (frames: number): void => {
    if (stopped || view.isDestroyed) return end()
    const now = topOf(view, place)
    const moved = now === null ? 0 : now - before
    if (Math.abs(moved) > 1) {
      scroller.scrollTop += moved
      still = 0
    } else {
      still += 1
    }
    if (still >= STILL_FRAMES || frames >= MAX_FRAMES) return end()
    requestAnimationFrame(() => step(frames + 1))
  }
  step(0)
}
