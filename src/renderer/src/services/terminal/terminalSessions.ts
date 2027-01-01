// The terminals of the panel. They live here and not in the component, so
// hiding the panel, changing the language or enlarging it keeps the shells,
// their text and their programs.

import { get, writable } from 'svelte/store'
import { Terminal, type ITheme } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import { SearchAddon } from '@xterm/addon-search'
import { WebLinksAddon } from '@xterm/addon-web-links'
import { _$_terminalFontSize } from '../../stores/common.store'
import { isMacPlatform } from '../save/saveShortcut'

export type TerminalSession = {
  /** Ours: it exists before the shell has started, and survives a restart. */
  key: string
  shellId: number | null
  folder: string
  name: string
  state: 'starting' | 'running' | 'ended' | 'failed'
  /** It printed something while it was not shown. */
  unseen: boolean
}

export type TerminalsState = {
  sessions: TerminalSession[]
  /** The terminals shown: one, or two side by side. */
  panes: string[]
  active: string | null
}

type View = {
  term: Terminal
  fit: FitAddon
  search: SearchAddon
  host: HTMLElement | null
  observer: ResizeObserver | null
  /** Put at the prompt once the shell is there. */
  waiting: string
}

export type TerminalNotice = { kind: 'error'; message: string } | { kind: 'folder'; folder: string }

const store = writable<TerminalsState>({ sessions: [], panes: [], active: null })
const views = new Map<string, View>()
const isMac = isMacPlatform(typeof navigator === 'undefined' ? undefined : navigator)
let nextKey = 1
let listening = false
let theme: ITheme = {}
let notify: (notice: TerminalNotice) => void = () => {}
let onKey: (action: 'find') => void = () => {}
let onEmpty: () => void = () => {}
let messages = { ended: '', failed: '', restart: '' }

export const MIN_FONT = 8
export const MAX_FONT = 28
export const DEFAULT_FONT = 12

const sessionOf = (key: string | null): TerminalSession | undefined =>
  get(store).sessions.find((session) => session.key === key)

const byShell = (id: number): TerminalSession | undefined =>
  get(store).sessions.find((session) => session.shellId === id)

const change = (key: string, changes: Partial<TerminalSession>): void =>
  store.update((state) => ({
    ...state,
    sessions: state.sessions.map((session) =>
      session.key === key ? { ...session, ...changes } : session
    )
  }))

const folderName = (folder: string): string =>
  folder
    .replace(/[\\/]+$/, '')
    .split(/[\\/]/)
    .pop() || folder

function freeName(wanted: string): string {
  const taken = new Set(get(store).sessions.map((session) => session.name))
  let name = wanted
  for (let count = 2; taken.has(name); count++) name = `${wanted} ${count}`
  return name
}

/** One pair of listeners for all the terminals. */
function listen(): void {
  if (listening) return
  listening = true
  window.terminal.onOutput(({ id, data }) => {
    const session = byShell(id)
    const view = session && views.get(session.key)
    const done = (): void => window.terminal.drawn({ id, count: data.length })
    if (!session || !view) return done()
    view.term.write(data, done)
    if (!session.unseen && !get(store).panes.includes(session.key)) {
      change(session.key, { unseen: true })
    }
  })
  window.terminal.onClosed(({ id, exitCode }) => {
    const session = byShell(id)
    if (!session) return
    // `exit` closes the tab; after an error the text stays, to be read.
    if (!exitCode) return close(session.key)
    change(session.key, { shellId: null, state: 'ended' })
    sayEnded(session.key, messages.ended.replace('{code}', String(exitCode)))
  })
}

function sayEnded(key: string, reason: string): void {
  views.get(key)?.term.write(`\r\n\x1b[2m${reason} ${messages.restart}\x1b[0m\r\n`)
}

async function start(key: string): Promise<void> {
  const session = sessionOf(key)
  const view = views.get(key)
  if (!session || !view) return
  change(key, { state: 'starting' })
  const { cols, rows } = view.term
  try {
    const opened = await window.terminal.open({ folder: session.folder, cols, rows })
    // Closed by the user while it was starting.
    if (!views.has(key)) return window.terminal.kill(opened.id)
    change(key, { shellId: opened.id, folder: opened.folderPath, state: 'running' })
    if (opened.fellBack) notify({ kind: 'folder', folder: session.folder })
    if (view.term.cols !== cols || view.term.rows !== rows) sendSize(key)
    if (view.waiting) {
      const text = view.waiting
      view.waiting = ''
      // The prompt comes first, or the shell prints the text twice.
      setTimeout(() => views.get(key)?.term.paste(text), 600)
    }
  } catch (error) {
    if (!views.has(key)) return
    const message = String((error as Error)?.message || error).replace(
      /^Error invoking remote method '[^']+': (\w*Error: )?/,
      ''
    )
    change(key, { shellId: null, state: 'failed' })
    sayEnded(key, messages.failed)
    notify({ kind: 'error', message })
  }
}

function sendSize(key: string): void {
  const view = views.get(key)
  const id = sessionOf(key)?.shellId
  if (view && id) window.terminal.resize({ id, cols: view.term.cols, rows: view.term.rows })
}

function fitNow(key: string): void {
  const view = views.get(key)
  // Without a size the add-on would ask for a terminal of two columns.
  if (!view?.host || view.host.clientWidth < 40 || view.host.clientHeight < 20) return
  view.fit.fit()
}

const openLink = (event: MouseEvent, uri: string): void => {
  // A plain click selects text; the main process decides which links open.
  if (isMac ? event.metaKey : event.ctrlKey) window.open(uri, '_blank', 'noopener')
}

function handleKey(key: string, event: KeyboardEvent): boolean {
  if (event.type !== 'keydown') return true
  const view = views.get(key)
  if (!view) return true
  const { term } = view
  const letter = event.key.toLowerCase()
  const mod = isMac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey
  const take = (): boolean => {
    event.preventDefault()
    event.stopPropagation()
    return false
  }
  const type = (data: string): boolean => {
    term.input(data)
    return take()
  }

  // The shortcut that hides the panel is for the application.
  if (event.ctrlKey && event.code === 'Backquote') return false
  if (sessionOf(key)?.state !== 'running') {
    if (event.key === 'Enter' && sessionOf(key)?.state !== 'starting') {
      void start(key)
      return take()
    }
  }
  if (mod && !event.altKey) {
    if (letter === 'f' && !event.shiftKey) {
      onKey('find')
      return take()
    }
    if (event.key === '=' || event.key === '+') return (setFontSize(1), take())
    if (event.key === '-') return (setFontSize(-1), take())
    if (event.key === '0') return (setFontSize(0), take())
  }
  if (isMac) {
    if (mod && letter === 'k') return (term.clear(), take())
    // As in the other terminals of the Mac.
    if (mod && event.key === 'ArrowLeft') return type('\x01')
    if (mod && event.key === 'ArrowRight') return type('\x05')
    if (mod && event.key === 'Backspace') return type('\x15')
    if (event.altKey && !mod && event.key === 'ArrowLeft') return type('\x1bb')
    if (event.altKey && !mod && event.key === 'ArrowRight') return type('\x1bf')
  } else if (mod && !event.altKey) {
    // Ctrl+C copies when something is selected, and stops the program when not.
    if (letter === 'c' && (event.shiftKey || term.hasSelection())) {
      if (term.hasSelection()) {
        void copy(key)
        term.clearSelection()
      }
      return take()
    }
    // Left to the browser, which pastes.
    if (letter === 'v') return false
  }
  return true
}

/** Opens a new tab, or a second pane beside the one in use. */
export function create(options: { folder?: string; text?: string; beside?: boolean } = {}): string {
  listen()
  const key = `t${nextKey++}`
  const term = new Terminal({
    cursorBlink: true,
    // The search add-on marks its results with decorations, still behind this.
    allowProposedApi: true,
    fontSize: get(_$_terminalFontSize) || DEFAULT_FONT,
    fontFamily:
      '"IBM Plex Mono", ui-monospace, Menlo, "Cascadia Mono", Consolas, "DejaVu Sans Mono", "Noto Sans Mono CJK JP", monospace',
    scrollback: 10_000,
    theme,
    minimumContrastRatio: 4.5,
    macOptionClickForcesSelection: true,
    rightClickSelectsWord: isMac,
    linkHandler: { activate: openLink }
  })
  const view: View = {
    term,
    fit: new FitAddon(),
    search: new SearchAddon(),
    host: null,
    observer: null,
    waiting: options.text || ''
  }
  term.loadAddon(view.fit)
  term.loadAddon(view.search)
  term.loadAddon(new WebLinksAddon(openLink))
  term.attachCustomKeyEventHandler((event) => handleKey(key, event))
  term.onData((data) => {
    const id = sessionOf(key)?.shellId
    if (id) window.terminal.sendInput({ id, data })
  })
  term.onResize(() => sendSize(key))
  views.set(key, view)

  const folder = options.folder || '~'
  store.update((state) => ({
    sessions: [
      ...state.sessions,
      {
        key,
        shellId: null,
        folder,
        name: freeName(folderName(folder)),
        state: 'starting',
        unseen: false
      }
    ],
    panes:
      options.beside && state.panes.length === 1
        ? [...state.panes, key]
        : state.panes.length
          ? state.panes.map((pane) => (pane === state.active ? key : pane))
          : [key],
    active: key
  }))
  return key
}

/** Draws a terminal in `host`; the same terminal can move to another place. */
export function attach(host: HTMLElement, key: string): { destroy: () => void } {
  const view = views.get(key)
  if (!view) return { destroy: () => {} }
  const first = !view.term.element
  view.host = host
  if (first) view.term.open(host)
  else host.appendChild(view.term.element as HTMLElement)
  fitNow(key)
  view.observer = new ResizeObserver(() => requestAnimationFrame(() => fitNow(key)))
  view.observer.observe(host)
  const { observer } = view
  if (first) void start(key)
  else view.term.refresh(0, view.term.rows - 1)
  if (get(store).active === key) view.term.focus()
  return {
    destroy: () => {
      observer.disconnect()
      if (view.host === host) view.host = null
    }
  }
}

export function activate(key: string): void {
  store.update((state) => ({
    sessions: state.sessions.map((session) =>
      session.key === key && session.unseen ? { ...session, unseen: false } : session
    ),
    panes: state.panes.includes(key)
      ? state.panes
      : state.panes.length
        ? state.panes.map((pane) => (pane === state.active ? key : pane))
        : [key],
    active: key
  }))
  views.get(key)?.term.focus()
}

/** Clicking in a pane makes it the one the buttons act on. */
export function touch(key: string): void {
  if (get(store).active !== key) store.update((state) => ({ ...state, active: key }))
}

export function unsplit(): void {
  store.update((state) => ({ ...state, panes: state.active ? [state.active] : [] }))
  focus()
}

export function close(key: string): void {
  const session = sessionOf(key)
  const view = views.get(key)
  if (!session || !view) return
  views.delete(key)
  if (session.shellId) window.terminal.kill(session.shellId)
  view.observer?.disconnect()
  store.update((state) => {
    const index = state.sessions.findIndex((entry) => entry.key === key)
    const sessions = state.sessions.filter((entry) => entry.key !== key)
    let panes = state.panes.filter((pane) => pane !== key)
    if (!panes.length && sessions.length) {
      panes = [sessions[Math.min(index, sessions.length - 1)].key]
    }
    const active = panes.includes(state.active || '') ? state.active : panes[0] || null
    return { sessions, panes, active }
  })
  view.term.dispose()
  if (get(store).sessions.length) focus()
  else onEmpty()
}

export function closeAll(): void {
  for (const { key } of [...get(store).sessions].reverse()) close(key)
}

/** The programs still running in these terminals. */
export async function running(keys: string[]): Promise<string[]> {
  const names = await Promise.all(
    keys.map((key) => {
      const id = sessionOf(key)?.shellId
      return id ? window.terminal.running(id).catch(() => null) : null
    })
  )
  return names.filter((name): name is string => !!name)
}

export function rename(key: string, name: string): void {
  if (name.trim()) change(key, { name: name.trim().slice(0, 60) })
}

export function focus(): void {
  const { active } = get(store)
  if (active) views.get(active)?.term.focus()
}

export async function copy(key: string | null): Promise<void> {
  const text = key ? views.get(key)?.term.getSelection() : ''
  if (text) await navigator.clipboard.writeText(text)
}

export function paste(key: string | null, text: string): void {
  const view = key ? views.get(key) : null
  if (!view || !text) return
  view.term.paste(text)
  view.term.focus()
}

/** True when the shell would run the lines of a pasted text one by one. */
export function runsOnPaste(key: string | null, text: string): boolean {
  const view = key ? views.get(key) : null
  return !!view && /[\r\n]/.test(text.trimEnd()) && !view.term.modes.bracketedPasteMode
}

export const hasSelection = (key: string | null): boolean =>
  !!key && !!views.get(key)?.term.hasSelection()

export const selectAll = (key: string | null): void =>
  void (key && views.get(key)?.term.selectAll())

export const clear = (key: string | null): void => void (key && views.get(key)?.term.clear())

const searchColours = {
  matchBackground: '#f2c94c66',
  matchOverviewRuler: '#f2c94c',
  activeMatchBackground: '#00beac99',
  activeMatchColorOverviewRuler: '#00beac'
}

export function find(
  key: string | null,
  text: string,
  direction: 'next' | 'previous',
  incremental = false
): boolean {
  const view = key ? views.get(key) : null
  if (!view) return false
  if (!text) {
    view.search.clearDecorations()
    return true
  }
  const options = { decorations: searchColours, incremental }
  return direction === 'next'
    ? view.search.findNext(text, options)
    : view.search.findPrevious(text, options)
}

export function endFind(): void {
  for (const view of views.values()) view.search.clearDecorations()
  focus()
}

/** 1 larger, -1 smaller, 0 back to the normal size. */
export function setFontSize(step: number): void {
  const current = get(_$_terminalFontSize) || DEFAULT_FONT
  const size = step ? Math.min(MAX_FONT, Math.max(MIN_FONT, current + step)) : DEFAULT_FONT
  _$_terminalFontSize.set(size)
  for (const [key, { term }] of views) {
    term.options.fontSize = size
    fitNow(key)
  }
}

const ANSI = {
  light: {
    black: '#2c2c2e',
    red: '#c4314b',
    green: '#0f7b3f',
    yellow: '#8a6100',
    blue: '#0b62c4',
    magenta: '#9b2fae',
    cyan: '#046377',
    white: '#6e6e76',
    brightBlack: '#6e6e76',
    brightRed: '#d9364f',
    brightGreen: '#12894a',
    brightYellow: '#996b00',
    brightBlue: '#1a73d9',
    brightMagenta: '#ae48be',
    brightCyan: '#067a92',
    brightWhite: '#2c2c2e'
  },
  dark: {
    black: '#3a3a40',
    red: '#ff6b81',
    green: '#4ade80',
    yellow: '#ffd166',
    blue: '#6cb6ff',
    magenta: '#d79bff',
    cyan: '#1ed6c2',
    white: '#d5d5da',
    brightBlack: '#8f8f97',
    brightRed: '#ff8fa0',
    brightGreen: '#7bed9f',
    brightYellow: '#ffe08a',
    brightBlue: '#93cbff',
    brightMagenta: '#e6bcff',
    brightCyan: '#66e8d9',
    brightWhite: '#ffffff'
  }
}

/** Takes the colours of the application, light or dark. */
export function applyColours(mode: 'light' | 'dark'): void {
  const styles = getComputedStyle(document.documentElement)
  const colour = (name: string, fallback: string): string =>
    styles.getPropertyValue(name).trim() || fallback
  const dark = mode === 'dark'
  theme = {
    background: colour('--panel', dark ? '#252528' : '#ffffff'),
    foreground: colour('--text', dark ? '#e7e7ea' : '#2c2c2e'),
    cursor: colour('--accent', '#00beac'),
    cursorAccent: colour('--panel', dark ? '#252528' : '#ffffff'),
    selectionBackground: dark ? '#1ed6c24d' : '#00beac40',
    ...ANSI[mode]
  }
  for (const { term } of views.values()) term.options.theme = theme
}

/** What the panel does for the terminals while it is shown. */
export function connect(panel: {
  notify: (notice: TerminalNotice) => void
  onKey: (action: 'find') => void
  onEmpty: () => void
  messages: typeof messages
}): void {
  notify = panel.notify
  onKey = panel.onKey
  onEmpty = panel.onEmpty
  messages = panel.messages
}

export const _$_terminals = { subscribe: store.subscribe }
