import type { ShowPageInfo } from './pages'

// Element.animate runs on the clock of the window the element is in: the show
// keeps moving when it covers the window of the application.

type Frames = Keyframe[]
const HIDDEN = { opacity: 0 }
const SHOWN = { opacity: 1 }

const ENTRANCES: Record<string, Frames> = {
  appear: [SHOWN, SHOWN],
  'fade-in': [HIDDEN, SHOWN],
  'fly-in': [
    { opacity: 0, transform: 'translateX(-80px)' },
    { opacity: 1, transform: 'none' }
  ],
  'zoom-in': [
    { opacity: 0, transform: 'scale(.7)' },
    { opacity: 1, transform: 'none' }
  ],
  dynamic: [
    { opacity: 0, transform: 'translateY(60px) scale(.9)' },
    { opacity: 1, transform: 'none' }
  ],
  blinds: [{ clipPath: 'inset(0 0 100% 0)' }, { clipPath: 'inset(0)' }],
  box: [{ clipPath: 'inset(50%)' }, { clipPath: 'inset(0)' }],
  checker: [
    { opacity: 0, clipPath: 'inset(0 50% 0 0)' },
    { opacity: 1, clipPath: 'inset(0)' }
  ]
}

const TRANSITIONS: Record<string, Frames> = {
  fade: [HIDDEN, SHOWN],
  push: [{ transform: 'translateY(100%)' }, { transform: 'none' }],
  wipe: [{ clipPath: 'inset(0 0 0 100%)' }, { clipPath: 'inset(0)' }],
  split: [{ clipPath: 'inset(0 50%)' }, { clipPath: 'inset(0)' }],
  zoom: [
    { opacity: 0, transform: 'scale(.6)' },
    { opacity: 1, transform: 'none' }
  ]
}

const stepOf = (el: HTMLElement): number => Number(el.dataset.showStep) || 0

/** Shows what is on the page after `step` clicks. `play` moves what is new. */
export function showSteps(page: HTMLElement, step: number, play: boolean): void {
  for (const el of page.querySelectorAll<HTMLElement>('[data-show-step]')) {
    const own = stepOf(el)
    el.getAnimations().forEach((animation) => animation.cancel())
    el.style.visibility = own <= step ? '' : 'hidden'
    if (!play || own !== step) continue
    el.animate(ENTRANCES[el.dataset.animationType ?? ''] ?? ENTRANCES['fade-in'], {
      duration: (Number(el.dataset.animationDuration) || 0.5) * 1000,
      delay: (Number(el.dataset.showDelay) || 0) * 1000,
      easing: 'ease-out',
      fill: 'backwards'
    })
  }
}

export function playTransition(page: HTMLElement, info: ShowPageInfo): Animation | null {
  const frames = TRANSITIONS[info.transition ?? '']
  if (!frames) return null
  return page.animate(frames, { duration: info.transitionMs ?? 600, easing: 'ease-in-out' })
}
