import { endShow } from '../store/show.store'

export type ShowPlace = 'presenter' | 'audience' | 'fullscreen' | 'swap'

let showWindow: Window | null = null
export const setArrangedWindow = (view: Window | null): void => {
  showWindow = view
}

/**
 * Where the windows of the show are. A browser only lets a page bring forward
 * and enlarge the window the user is in.
 */
export function arrangeShow(place: ShowPlace): void {
  if (window.presentationAPI?.arrange) return window.presentationAPI.arrange(place)
  if (place === 'presenter') return window.focus()
  if (!showWindow || showWindow.closed) return endShow()
  const { document: page } = showWindow
  if (place === 'fullscreen' && page.fullscreenElement) void page.exitFullscreen()
  else if (place === 'fullscreen') page.documentElement.requestFullscreen?.().catch(() => {})
  else showWindow.focus()
}
