import { loadSystemFonts } from '../stores/systemFonts.store'

/**
 * Prepares what people use first, once the application can be used.
 *
 * Nothing here is part of the launch: it starts after the first screen has been
 * still for a while, and does one thing at a time, only while nobody is typing
 * or clicking. Only small things belong here. Exports, code editor, diagrams
 * and the like stay on demand: they would cost memory to people who never use
 * them.
 */
const TASKS: (() => Promise<unknown>)[] = [
  loadSystemFonts,
  () => import('../components/app/editor/Editor.svelte'),
  () => import('../components/common/contextMenu/components/ContextMenuWidget.svelte')
]

const START_MS = 1500
const QUIET_MS = 400
const INPUT_EVENTS = ['pointerdown', 'keydown', 'wheel'] as const

const wait = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms))
const idle = (): Promise<void> =>
  new Promise((done) =>
    typeof requestIdleCallback === 'function'
      ? requestIdleCallback(() => done(), { timeout: 5000 })
      : setTimeout(done, 50)
  )

export async function warmUp(): Promise<void> {
  let lastInput = 0
  const note = (): void => void (lastInput = performance.now())
  for (const name of INPUT_EVENTS) window.addEventListener(name, note, { passive: true })
  try {
    await wait(START_MS)
    for (const task of TASKS) {
      while (lastInput && performance.now() - lastInput < QUIET_MS) await wait(QUIET_MS)
      await idle()
      // It is loaded again, and reports its own error, when it is needed.
      await task().catch(() => {})
    }
  } finally {
    for (const name of INPUT_EVENTS) window.removeEventListener(name, note)
  }
}
