import { SHOW_WINDOW_NAME } from '../../../../shared/ipc'

// The window the audience looks at.
//
// It is a blank window that this application draws in. It used to be a second
// copy of the application, which had to start before it could show a page: its
// splash screen came first, and the document was sent to it again for each page.

const FEATURES = 'popup,width=1280,height=720,menubar=no,toolbar=no,location=no,status=no'
/** A style sheet that does not arrive must not keep the screen black. */
const STYLES_WAIT_MS = 3000

function copyStyles(target: Document): Promise<unknown> {
  const { documentElement: root } = document
  target.documentElement.className = root.className
  for (const { name, value } of root.attributes) target.documentElement.setAttribute(name, value)
  const loading: Promise<unknown>[] = []
  const copy = (node: Element): void => {
    const clone = node.cloneNode(true) as HTMLElement
    if (clone instanceof HTMLLinkElement) {
      clone.href = (node as HTMLLinkElement).href
      loading.push(
        new Promise((resolve) => {
          clone.onload = clone.onerror = resolve
        })
      )
    }
    target.head.append(clone)
  }
  document.querySelectorAll('style, link[rel="stylesheet"]').forEach(copy)
  for (const face of document.fonts) {
    try {
      target.fonts.add(face)
    } catch {
      // From a style sheet: it comes with the copy of the sheet.
    }
  }
  const timeout = new Promise((resolve) => setTimeout(resolve, STYLES_WAIT_MS))
  return Promise.race([Promise.all(loading), timeout])
}

export type ShowWindow = {
  window: Window
  /** Settled once the window can show a page as the editor does. */
  ready: Promise<unknown>
}

/** Null when the browser refuses windows. */
export function openShowWindow(title: string): ShowWindow | null {
  const opened = window.open('about:blank', SHOW_WINDOW_NAME, FEATURES)
  if (!opened) return null
  const { document: page } = opened
  // A blank page has no doctype and lays text out by older rules. This also
  // empties it: the same name gives the same window, with a show still in it.
  page.open()
  page.write('<!doctype html><html><head></head><body></body></html>')
  page.close()
  page.title = title
  page.body.style.cssText = 'margin:0;background:#000;overflow:hidden'
  return { window: opened, ready: copyStyles(page) }
}
