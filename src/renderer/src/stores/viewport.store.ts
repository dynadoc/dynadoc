import { readable } from 'svelte/store'

export type ViewportBreakpoint = 'xs' | 'sm' | 'md' | 'lg' | 'xl' | 'tv'

export type ViewportState = {
  width: number
  height: number
  breakpoint: ViewportBreakpoint
  /** A phone, also when it is turned, or a window as narrow as one. */
  isMobile: boolean
  isTablet: boolean
  isDesktop: boolean
  isTV: boolean
  isPortrait: boolean
  isLandscape: boolean
  /** Fingers are the main way to point. */
  isTouch: boolean
  /** The side bars lie over the document: there is no room beside it. */
  hasDrawers: boolean
}

const getBreakpoint = (width: number): ViewportBreakpoint => {
  if (width < 480) return 'xs'
  if (width < 768) return 'sm'
  if (width < 1024) return 'md'
  if (width < 1440) return 'lg'
  if (width < 1920) return 'xl'
  return 'tv'
}

/**
 * Fingers are the main way to point. Some Android phones say that they have a mouse, so
 * a phone or a tablet is also known by its name.
 */
const hasTouchScreen = (): boolean =>
  Boolean(window.matchMedia?.('(pointer: coarse)').matches) ||
  (navigator.maxTouchPoints > 0 && /Android|iPhone|iPad/.test(navigator.userAgent))

const computeState = (): ViewportState => {
  const hasWindow = typeof window !== 'undefined'
  const width = hasWindow ? window.innerWidth : 0
  const height = hasWindow ? window.innerHeight : 0
  const breakpoint = getBreakpoint(width)
  const isTouch = hasWindow && hasTouchScreen()
  // The screen, and not the window: the keyboard makes the window lower.
  const isPhoneScreen =
    isTouch && typeof screen !== 'undefined' && Math.min(screen.width, screen.height) < 600
  const isMobile = breakpoint === 'xs' || breakpoint === 'sm' || isPhoneScreen
  const isTablet = breakpoint === 'md' && !isMobile
  const isDesktop = (breakpoint === 'lg' || breakpoint === 'xl') && !isMobile
  const isTV = breakpoint === 'tv'
  const isPortrait = height >= width
  const isLandscape = width > height
  const hasDrawers = isMobile || (isTouch && width < 1024)
  return {
    width,
    height,
    breakpoint,
    isMobile,
    isTablet,
    isDesktop,
    isTV,
    isPortrait,
    isLandscape,
    isTouch,
    hasDrawers
  }
}

/**
 * The height that is left above the on-screen keyboard. Safari, and Chrome since
 * version 108, lay the keyboard over the page: what sticks to the bottom of the
 * window would be behind it.
 */
const visibleHeight = (): number => {
  const view = window.visualViewport
  // Zoomed in with two fingers, the visible part says nothing about the keyboard.
  if (!view || view.scale > 1.05) return window.innerHeight
  return Math.min(window.innerHeight, view.height)
}

/** The largest height the window has had, for each width: the phone held up, or turned. */
const tallest = new Map<number, number>()

/** The keyboard lies over the page, or, in some browsers, has made the window lower. */
const hasKeyboard = (seen: number): boolean => {
  const { innerWidth, innerHeight } = window
  const most = Math.max(tallest.get(innerWidth) ?? 0, innerHeight)
  tallest.set(innerWidth, most)
  if (innerHeight - seen > 120) return true
  const field = document.activeElement as HTMLElement | null
  return most - seen > 120 && Boolean(field?.matches('input, textarea, [contenteditable=true]'))
}

const isSame = (a: ViewportState, b: ViewportState): boolean =>
  (Object.keys(a) as Array<keyof ViewportState>).every((key) => a[key] === b[key])

const initialState = computeState()

export const viewport = readable<ViewportState>(initialState, (set) => {
  if (typeof window === 'undefined') return () => {}

  // Safari zooms into a field with small letters, and stays there. This stops it, and
  // not two fingers: it does not listen to it for them. Chrome does, and does not need it.
  if (initialState.isTouch && /iPhone|iPad|Macintosh/.test(navigator.userAgent)) {
    const meta = document.querySelector<HTMLMetaElement>('meta[name="viewport"]')
    if (meta && !meta.content.includes('maximum-scale')) meta.content += ', maximum-scale=1'
  }

  const view = window.visualViewport
  let raf = 0
  let last = initialState
  const update = (): void => {
    cancelAnimationFrame(raf)
    raf = requestAnimationFrame(() => {
      const state = computeState()
      if (!isSame(state, last)) set((last = state))
      const root = document.documentElement
      const seen = visibleHeight()
      root.dataset.viewport = state.breakpoint
      root.dataset.device = state.isMobile ? 'phone' : state.isTouch ? 'tablet' : 'desktop'
      root.toggleAttribute('data-touch', state.isTouch)
      const keyboard = state.isTouch && hasKeyboard(seen)
      root.toggleAttribute('data-keyboard', keyboard)
      // A tablet on its side: the keyboard leaves room for a few lines only.
      root.toggleAttribute('data-low', keyboard && seen < 430)
      root.style.setProperty('--viewport-height', `${state.height}px`)
      root.style.setProperty('--viewport-width', `${state.width}px`)
      root.style.setProperty('--app-height', `${Math.round(seen)}px`)
      // Safari can leave the visible part lower in the window than its top.
      const top = state.isTouch && (view?.scale ?? 1) <= 1.05 ? (view?.offsetTop ?? 0) : 0
      root.style.setProperty('--app-top', `${Math.round(top)}px`)
      root.style.setProperty('--safe-area-bottom', 'env(safe-area-inset-bottom, 0px)')
      // Safari moves the whole page up to show the caret. The document does that itself.
      if (state.isTouch && window.scrollY && (view?.scale ?? 1) <= 1.05) {
        window.scrollTo(0, 0)
      }
    })
  }

  update()
  window.addEventListener('resize', update, { passive: true })
  window.addEventListener('orientationchange', update, { passive: true })
  view?.addEventListener('resize', update)
  view?.addEventListener('scroll', update)

  return () => {
    cancelAnimationFrame(raf)
    window.removeEventListener('resize', update)
    window.removeEventListener('orientationchange', update)
    view?.removeEventListener('resize', update)
    view?.removeEventListener('scroll', update)
  }
})
