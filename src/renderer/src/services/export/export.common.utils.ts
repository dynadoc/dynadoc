import { get } from 'svelte/store'
import { _ } from 'svelte-i18n'
import EditorCommonUtils from '../../utils/common.utils'

const STYLE_ID = 'office-export-toast-styles'
const SHOWN_FOR_MS = 9000

function ensureToastStyles(): void {
  if (document.getElementById(STYLE_ID)) return
  const style = document.createElement('style')
  style.id = STYLE_ID
  style.textContent = `
    .office-export-toast {
      position: fixed;
      right: 20px;
      bottom: 46px;
      z-index: 10000;
      display: flex;
      flex-direction: column;
      gap: 8px;
      box-sizing: border-box;
      width: min(380px, calc(100vw - 24px));
      padding: 14px 16px;
      border: 1px solid var(--line);
      border-radius: 12px;
      background: var(--panel);
      color: var(--text);
      box-shadow: 0 14px 36px rgb(0 0 0 / 0.22);
      font-size: 12.5px;
      opacity: 0;
      transform: translateY(10px);
      transition: opacity 160ms ease, transform 160ms ease;
    }
    html[data-device='phone'] .office-export-toast { right: 12px; }
    .office-export-toast.show { opacity: 1; transform: none; }
    .office-export-toast .title { font-size: 13px; font-weight: 600; }
    .office-export-toast .path {
      color: var(--muted);
      font-size: 11.5px;
      line-height: 1.35;
      overflow-wrap: anywhere;
    }
    .office-export-toast .actions { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 2px; }
    .office-export-toast button {
      height: 30px;
      padding: 0 11px;
      border: 1px solid var(--line);
      border-radius: 7px;
      font-size: 12px;
      cursor: pointer;
    }
    .office-export-toast button:hover { background: var(--hover); }
    .office-export-toast button:first-child {
      border-color: var(--accent);
      background: var(--accent);
      color: var(--accent-on);
      font-weight: 600;
    }
  `
  document.head.appendChild(style)
}

/** Says that a file is there, and offers to open it or to show where it is. */
export function showExportToast(payload: {
  title: string
  path: string
  onOpen: () => void
  onReveal: () => void
}): void {
  ensureToastStyles()
  const t = get(_)
  document.querySelectorAll('.office-export-toast').forEach((old) => old.remove())

  const box = document.createElement('div')
  box.className = 'office-export-toast'
  box.setAttribute('role', 'status')
  const line = (name: string, text: string): HTMLElement => {
    const element = document.createElement('div')
    element.className = name
    element.textContent = text
    return element
  }
  const actions = line('actions', '')
  box.append(line('title', payload.title), line('path', payload.path), actions)

  let timer: ReturnType<typeof setTimeout> | undefined
  const close = (): void => {
    clearTimeout(timer)
    box.classList.remove('show')
    setTimeout(() => box.remove(), 160)
  }
  const wait = (): void => {
    clearTimeout(timer)
    timer = setTimeout(close, SHOWN_FOR_MS)
  }
  const add = (label: string, run: () => unknown, staysOpen = false): void => {
    const button = document.createElement('button')
    button.type = 'button'
    button.textContent = t(label)
    button.addEventListener('click', () => {
      void run()
      if (!staysOpen) close()
    })
    actions.append(button)
  }
  add('Open', payload.onOpen)
  add('Show in folder', payload.onReveal)
  add('Copy the path', () => EditorCommonUtils.copyToClipboard(payload.path), true)
  add('Close', () => undefined)

  // It stays while it is being read.
  box.addEventListener('pointerenter', () => clearTimeout(timer))
  box.addEventListener('pointerleave', wait)
  document.body.appendChild(box)
  requestAnimationFrame(() => box.classList.add('show'))
  wait()
}
