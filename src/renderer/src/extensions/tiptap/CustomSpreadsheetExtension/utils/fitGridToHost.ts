/**
 * Keeps a fortune-sheet grid as tall as the element it is in.
 *
 * The grid measures its container on mount, then only when the window is
 * resized. The height is not settled yet at mount in a full page, so the grid
 * drew into an empty box; and a resize sent while its tab is hidden makes it
 * measure itself as empty. So the window gets a resize each time the element
 * takes a new height, coming back from a hidden tab included.
 *
 * That resize reaches every grid of the app, the hidden ones too: each place
 * that mounts a grid needs this, or its grid stays blank when its tab returns.
 *
 * Returns the function that stops it.
 */
export function fitGridToHost(host: HTMLElement | null | undefined): () => void {
  if (!host || typeof ResizeObserver === 'undefined') return () => {}
  let lastHeight = 0
  const observer = new ResizeObserver(() => {
    const height = host.clientHeight
    if (height === lastHeight) return
    lastHeight = height
    if (height > 0) window.dispatchEvent(new Event('resize'))
  })
  observer.observe(host)
  return () => observer.disconnect()
}
