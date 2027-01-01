import { mount, unmount } from 'svelte'
import { get, writable } from 'svelte/store'
import toast from 'svelte-hot-french-toast'
import AudienceView from '../components/AudienceView.svelte'
import { beginShow, endShow, replacePages, show } from '../store/show.store'
import { setArrangedWindow } from './arrange'
import type { ShowSource } from './pages'
import { openShowWindow } from './showWindow'

export type ShowRequest = {
  title: string
  /** Makes the pages; called again when the document changes. */
  load: () => ShowSource | Promise<ShowSource>
  index?: number
  /** Calls back when the document changes. Returns what stops it. */
  watch?: (refresh: () => void) => () => void
}

const REFRESH_MS = 300

/** No second window: the show takes the place of the application. */
export const isShowInline = writable(false)
export const isPresenterSmall = writable(false)
/** Width / height of the screen of the audience. */
export const audienceShape = writable(16 / 9)

let stopRunning: (() => void) | null = null

export async function startShow({ title, load, index = 0, watch }: ShowRequest): Promise<void> {
  stopRunning?.()
  // Before anything is awaited: a browser only allows it during the click.
  const opened = openShowWindow(title)
  const cleanups: (() => void)[] = []
  let isStopped = false
  const stop = (): void => {
    if (isStopped) return
    isStopped = true
    if (stopRunning === stop) stopRunning = null
    for (const cleanup of cleanups.reverse()) cleanup()
    if (get(show)) endShow()
  }
  stopRunning = stop

  if (opened) {
    const { window: view } = opened
    setArrangedWindow(view)
    const measure = (): void => audienceShape.set(view.innerWidth / view.innerHeight || 16 / 9)
    const close = (): void => view.close()
    const lookIfClosed = setInterval(() => view.closed && stop(), 400)
    view.addEventListener('resize', measure)
    view.addEventListener('pagehide', stop)
    window.addEventListener('pagehide', close)
    measure()
    cleanups.push(() => {
      clearInterval(lookIfClosed)
      view.removeEventListener('pagehide', stop)
      window.removeEventListener('pagehide', close)
      setArrangedWindow(null)
      if (!view.closed) close()
      window.focus()
    })
  }

  try {
    const [source] = await Promise.all([load(), opened?.ready])
    if (isStopped) return
    if (source.pages.length === 0) return stop()
    isShowInline.set(!opened)
    isPresenterSmall.set(false)
    beginShow(title, source, index)
  } catch (error) {
    console.error('The show could not start', error)
    stop()
    toast.error(String((error as Error)?.message ?? error))
    return
  }

  if (opened) {
    const app = mount(AudienceView, { target: opened.window.document.body })
    cleanups.push(() => void unmount(app))
  }
  cleanups.push(show.subscribe((state) => !state && queueMicrotask(stop)))

  let timer: ReturnType<typeof setTimeout> | null = null
  const refresh = (): void => {
    if (timer) clearTimeout(timer)
    timer = setTimeout(async () => {
      const source = await load()
      if (!isStopped && source.pages.length > 0) replacePages(source)
    }, REFRESH_MS)
  }
  const unwatch = watch?.(refresh)
  cleanups.push(() => {
    if (timer) clearTimeout(timer)
    unwatch?.()
  })
}
