import { derived, get, writable } from 'svelte/store'
import type { ShowSource } from '../show/pages'

/** A line drawn on a page, in parts of its width and height. */
export type Stroke = { tool: 'pen' | 'highlighter'; color: string; points: [number, number][] }
export type ShowTool = 'none' | 'laser' | 'pen' | 'highlighter' | 'eraser'

export type ShowState = {
  title: string
  source: ShowSource
  /** Changes when the document did: pages are made again. */
  version: number
  /** One after the last page is the end of the show. */
  index: number
  step: number
  /** Whether the last move was to go on: only then things are animated. */
  forward: boolean
  blank: '' | 'black' | 'white'
  /** Pages as wide as the screen, `scroll` (0 to 1) of the way down. */
  fitWidth: boolean
  scroll: number
  tool: ShowTool
  color: string
  ink: Record<number, Stroke[]>
  laser: [number, number] | null
  /** The list of all pages, in the window of the audience. */
  isListOpen: boolean
}

/** The running show. Both views draw this and nothing else. */
export const show = writable<ShowState | null>(null)
export const showClock = writable({ startedAt: 0, pausedAt: 0 })
export const isShowRunning = derived(show, ($show) => $show !== null)

const change = (update: (state: ShowState) => Partial<ShowState>): void =>
  show.update((state) => state && { ...state, ...update(state) })

export function beginShow(title: string, source: ShowSource, index: number): void {
  showClock.set({ startedAt: Date.now(), pausedAt: 0 })
  show.set({
    title,
    source,
    version: 0,
    index: Math.max(0, Math.min(index, source.pages.length - 1)),
    step: 0,
    forward: true,
    blank: '',
    fitWidth: false,
    scroll: 0,
    tool: 'none',
    color: '#e03131',
    ink: {},
    laser: null,
    isListOpen: false
  })
}

/** The document changed while it is shown. */
export function replacePages(source: ShowSource): void {
  change(({ index, step, version, source: before }) => {
    // The end stays the end; a page that is gone becomes the last one.
    const isEnd = index >= before.pages.length
    const last = source.pages.length
    const next = isEnd ? last : Math.min(index, last - 1)
    return {
      source,
      version: version + 1,
      index: next,
      step: Math.min(step, source.pages[next]?.steps ?? 0)
    }
  })
}

export const goTo = (index: number): void =>
  change(({ source, index: from }) => ({
    index: Math.max(0, Math.min(index, source.pages.length)),
    step: 0,
    forward: index > from,
    scroll: 0,
    blank: '',
    laser: null,
    isListOpen: false
  }))

export function goOn(): void {
  const state = get(show)
  if (!state) return
  if (state.blank) return change(() => ({ blank: '' }))
  const steps = state.source.pages[state.index]?.steps ?? 0
  if (state.step < steps) return change(({ step }) => ({ step: step + 1, forward: true }))
  if (state.index >= state.source.pages.length) return endShow()
  goTo(state.index + 1)
}

export function goBack(): void {
  const state = get(show)
  if (!state) return
  if (state.step > 0) return change(({ step }) => ({ step: step - 1, forward: false }))
  if (state.index === 0) return
  goTo(state.index - 1)
  // A page left behind had everything on it.
  change(({ source, index }) => ({ step: source.pages[index]?.steps ?? 0 }))
}

export const endShow = (): void => show.set(null)

export const toggleBlank = (blank: 'black' | 'white'): void =>
  change((state) => ({ blank: state.blank === blank ? '' : blank }))
export const setTool = (tool: ShowTool): void =>
  change((state) => ({ tool: state.tool === tool ? 'none' : tool, laser: null }))
export const setColor = (color: string): void => change(() => ({ color }))
export const pointAt = (laser: [number, number] | null): void => change(() => ({ laser }))
export const toggleList = (): void => change((state) => ({ isListOpen: !state.isListOpen }))
export const toggleFitWidth = (): void =>
  change((state) => ({ fitWidth: !state.fitWidth, scroll: 0 }))
export const scrollBy = (part: number): void =>
  change((state) => ({ scroll: Math.max(0, Math.min(1, state.scroll + part)) }))

export const setInk = (index: number, strokes: Stroke[]): void =>
  change(({ ink }) => ({ ink: { ...ink, [index]: strokes } }))
export const clearInk = (): void => change(() => ({ ink: {} }))

export const togglePause = (): void =>
  showClock.update(({ startedAt, pausedAt }) =>
    pausedAt
      ? { startedAt: startedAt + Date.now() - pausedAt, pausedAt: 0 }
      : { startedAt, pausedAt: Date.now() }
  )
export const resetClock = (): void => showClock.set({ startedAt: Date.now(), pausedAt: 0 })

let typedPage = ''

/** The keys of Word, PowerPoint and WPS. Returns whether the show took it. */
export function handleShowKey(event: KeyboardEvent): boolean {
  const state = get(show)
  if (!state) return false
  if (event.metaKey || event.altKey) return false
  const { key } = event
  const run = (action: () => void): true => {
    typedPage = ''
    action()
    return true
  }
  if (event.ctrlKey) {
    const tool = ({ p: 'pen', i: 'highlighter', l: 'laser', e: 'eraser' } as const)[
      key.toLowerCase() as 'p'
    ]
    return tool ? run(() => setTool(tool)) : false
  }
  if (/^\d$/.test(key)) {
    typedPage += key
    return true
  }
  switch (key) {
    case 'Enter': {
      const page = Number(typedPage)
      return run(() => (page ? goTo(page - 1) : goOn()))
    }
    case 'ArrowDown':
    case 'ArrowUp':
      if (state.fitWidth) return run(() => scrollBy(key === 'ArrowDown' ? 0.12 : -0.12))
      return run(key === 'ArrowDown' ? goOn : goBack)
    case ' ':
      return run(event.shiftKey ? goBack : goOn)
    case 'ArrowRight':
    case 'PageDown':
    case 'n':
      return run(goOn)
    case 'ArrowLeft':
    case 'PageUp':
    case 'Backspace':
    case 'p':
      return run(goBack)
    case 'Home':
      return run(() => goTo(0))
    case 'End':
      return run(() => goTo(state.source.pages.length - 1))
    case 'b':
    case '.':
      return run(() => toggleBlank('black'))
    case 'w':
    case ',':
      return run(() => toggleBlank('white'))
    case 'g':
      return run(toggleList)
    case 'z':
      return run(toggleFitWidth)
    case 'e':
      return run(clearInk)
    case 'Escape':
      if (state.isListOpen) return run(toggleList)
      if (state.tool !== 'none') return run(() => setTool('none'))
      return run(endShow)
    default:
      return false
  }
}
