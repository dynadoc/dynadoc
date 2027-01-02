/** The small window of a covered text: one at a time, next to the text. */
import { mount, unmount, type Component } from 'svelte'

// Each popover has its own props: they are checked where it is opened.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyComponent = Component<any>

let shown: { anchor: HTMLElement; close: () => void } | null = null

export const closeCoveredPopover = (): void => shown?.close()

export function toggleCoveredPopover(
  component: AnyComponent,
  anchor: HTMLElement,
  props: Record<string, unknown>
): void {
  const isSame = shown?.anchor === anchor
  closeCoveredPopover()
  if (isSame) return

  const host = document.createElement('div')
  host.className = 'covered-popover'
  host.setAttribute('role', 'dialog')
  document.body.append(host)
  const close = (): void => {
    if (shown?.anchor !== anchor) return
    shown = null
    observer.disconnect()
    document.removeEventListener('pointerdown', onPointer, true)
    document.removeEventListener('keydown', onKey, true)
    window.removeEventListener('scroll', place, true)
    window.removeEventListener('resize', place)
    void unmount(instance)
    host.remove()
  }
  const place = (): void => {
    const box = anchor.getBoundingClientRect()
    // The text is gone: deleted, or its document is closed.
    if (!anchor.isConnected || !box.width) return close()
    const below = box.bottom + 6
    const isAbove = below + host.offsetHeight > window.innerHeight && box.top > host.offsetHeight
    host.style.top = `${isAbove ? box.top - host.offsetHeight - 6 : below}px`
    host.style.left = `${Math.max(8, Math.min(box.left, window.innerWidth - host.offsetWidth - 8))}px`
  }
  const onPointer = (event: PointerEvent): void => {
    const target = event.target as globalThis.Node
    if (!host.contains(target) && !anchor.contains(target)) close()
  }
  const onKey = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape') return
    event.preventDefault()
    event.stopPropagation()
    close()
  }
  const instance = mount(component, { target: host, props: { ...props, close } })
  const observer = new ResizeObserver(place)
  shown = { anchor, close }
  observer.observe(host)
  document.addEventListener('pointerdown', onPointer, true)
  document.addEventListener('keydown', onKey, true)
  window.addEventListener('scroll', place, true)
  window.addEventListener('resize', place)
  place()
}
