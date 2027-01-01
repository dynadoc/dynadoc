import { autoUpdate, computePosition, flip, offset, shift } from '@floating-ui/dom'

const CLOSE_MS = 180

/** Keeps `menu` beside the row that opens it, on the side that has room. */
export function besideRow(menu: HTMLElement, row: HTMLElement): { destroy: () => void } {
  const place = async (): Promise<void> => {
    const { x, y } = await computePosition(row, menu, {
      strategy: 'fixed',
      placement: 'right-start',
      middleware: [
        offset({ mainAxis: 4, crossAxis: -5 }),
        flip({ fallbackPlacements: ['left-start', 'right-end', 'left-end'] }),
        shift({ padding: 8 })
      ]
    })
    menu.style.left = `${x}px`
    menu.style.top = `${y}px`
  }
  return { destroy: autoUpdate(row, menu, place) }
}

/** Closes a moment after the pointer left, so that it can cross to the submenu. */
export function hoverDelay(set: (isOpen: boolean) => void): {
  enter: () => void
  leave: () => void
} {
  let timer: ReturnType<typeof setTimeout> | undefined
  return {
    enter: () => {
      clearTimeout(timer)
      set(true)
    },
    leave: () => {
      clearTimeout(timer)
      timer = setTimeout(() => set(false), CLOSE_MS)
    }
  }
}

const IS_MAC = typeof navigator !== 'undefined' && /mac|iphone|ipad/i.test(navigator.platform)
const KEYS: [string, string][] = [
  ['⌃', 'Ctrl+'],
  ['⇧', 'Shift+'],
  ['⌥', 'Alt+'],
  ['⌘', 'Ctrl+'],
  ['⌫', 'Del']
]

/** Shortcuts are written for a Mac. Elsewhere they have names, and Ctrl first. */
export function shortcutText(keys: string): string {
  if (IS_MAC) return keys
  const named = KEYS.reduce((text, [sign, name]) => text.replaceAll(sign, name), keys)
  return named.includes('Ctrl+') ? `Ctrl+${named.replaceAll('Ctrl+', '')}` : named
}
