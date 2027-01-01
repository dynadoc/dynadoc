// The shells behind the terminal panel.
//
// Each shell belongs to the window that opened it: only that window can type
// into it, resize it or end it, and it ends with the window. Nothing here
// imports Electron, so the smoke test can run it with a fake shell.

import fs from 'fs'
import os from 'os'
import path from 'path'

type Disposable = { dispose: () => void }

/** The part of node-pty's IPty that is used here. */
export type Shell = {
  readonly process?: string
  write: (data: string) => void
  resize: (cols: number, rows: number) => void
  kill: (signal?: string) => void
  pause?: () => void
  resume?: () => void
  onData: (listener: (data: string) => void) => Disposable | void
  onExit: (listener: (event: { exitCode: number; signal?: number }) => void) => Disposable | void
}

export type SpawnShell = (
  file: string,
  args: string[],
  options: {
    name: string
    cwd: string
    cols: number
    rows: number
    env: Record<string, string>
  }
) => Shell

/** The window a shell writes to. */
export type TerminalOwner = {
  id: number
  isDestroyed: () => boolean
  send: (channel: string, payload: unknown) => void
}

export type TerminalRequest = string | { folder?: string; cols?: number; rows?: number } | undefined

export type OpenedTerminal = {
  id: number
  folderPath: string
  shell: string
  /** The folder asked for could not be used and the home folder was taken. */
  fellBack: boolean
}

type Session = {
  owner: TerminalOwner
  shell: Shell
  shellName: string
  pending: string
  timer: ReturnType<typeof setTimeout> | null
  unread: number
  paused: boolean
}

const DEFAULT_COLS = 80
const DEFAULT_ROWS = 24
const MAX_SIDE = 1000
// Output is sent in small groups: one message per chunk costs more than the
// text itself when a program prints fast.
const FLUSH_MS = 6
// A program that prints faster than the panel can draw is made to wait.
const PAUSE_ABOVE = 400_000
const RESUME_BELOW = 80_000

const side = (value: unknown, fallback: number): number => {
  const number = Math.floor(Number(value))
  return Number.isFinite(number) && number > 1 ? Math.min(number, MAX_SIDE) : fallback
}

/** The folder to start in, or the home folder when it is missing. */
export function resolveTerminalFolder(
  asked: unknown,
  home: string = os.homedir()
): { folder: string; fellBack: boolean } {
  let folder = typeof asked === 'string' ? asked.trim() : ''
  if (!folder) return { folder: home, fellBack: false }
  if (folder === '~') folder = home
  else if (/^~[\\/]/.test(folder)) folder = path.join(home, folder.slice(2))

  try {
    if (path.isAbsolute(folder)) {
      const stat = fs.statSync(folder)
      if (stat.isDirectory()) return { folder: path.resolve(folder), fellBack: false }
      if (stat.isFile()) return { folder: path.dirname(path.resolve(folder)), fellBack: false }
    }
  } catch {
    // Missing or not readable: the home folder is used.
  }
  return { folder: home, fellBack: true }
}

/** The shell of the user, and how to start it. */
export function resolveShell(
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env
): { file: string; args: string[] } {
  if (platform === 'win32') return { file: 'powershell.exe', args: ['-NoLogo'] }
  const fallback = platform === 'darwin' ? '/bin/zsh' : '/bin/bash'
  const asked = env.SHELL || ''
  const file = path.isAbsolute(asked) && fs.existsSync(asked) ? asked : fallback
  // An application opened from the Dock does not have the PATH of the user:
  // macOS terminals start a login shell, which reads it.
  return { file, args: platform === 'darwin' ? ['-l'] : [] }
}

export function terminalEnvironment(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform
): Record<string, string> {
  const result: Record<string, string> = {}
  for (const [name, value] of Object.entries(env)) {
    // Settings of the application itself: with them, `node` and other
    // Electron programs started from the terminal behave differently.
    if (value === undefined || /^(ELECTRON_|VITE_)/.test(name)) continue
    if (name === 'NODE_OPTIONS' || name === 'NODE_ENV') continue
    result[name] = value
  }
  result.TERM_PROGRAM = 'dynadoc'
  result.COLORTERM = 'truecolor'
  // Without a language, accents and Japanese are shown as question marks.
  if (platform !== 'win32' && !result.LC_ALL && !result.LC_CTYPE && !result.LANG) {
    result.LANG = 'en_US.UTF-8'
  }
  return result
}

export function createTerminals(loadSpawn: () => Promise<SpawnShell>) {
  const sessions = new Map<number, Session>()
  let nextId = 1

  const send = (session: Session, channel: string, payload: unknown): void => {
    if (!session.owner.isDestroyed()) session.owner.send(channel, payload)
  }

  const flush = (id: number, session: Session): void => {
    if (session.timer) clearTimeout(session.timer)
    session.timer = null
    if (!session.pending) return
    const data = session.pending
    session.pending = ''
    session.unread += data.length
    send(session, 'terminal-output', { id, data })
    if (!session.paused && session.unread > PAUSE_ABOVE) {
      session.paused = true
      session.shell.pause?.()
    }
  }

  const owned = (owner: { id: number }, id: unknown): Session | null => {
    const session = sessions.get(Number(id))
    return session && session.owner.id === owner.id ? session : null
  }

  const end = (id: number): void => {
    const session = sessions.get(id)
    if (!session) return
    sessions.delete(id)
    if (session.timer) clearTimeout(session.timer)
    try {
      session.shell.kill()
    } catch {
      // It has already ended.
    }
  }

  return {
    async open(owner: TerminalOwner, request: TerminalRequest): Promise<OpenedTerminal> {
      const asked = typeof request === 'string' ? { folder: request } : request || {}
      const { folder, fellBack } = resolveTerminalFolder(asked.folder)
      const { file, args } = resolveShell()
      const spawn = await loadSpawn()
      const shell = spawn(file, args, {
        name: 'xterm-256color',
        cwd: folder,
        cols: side((asked as any).cols, DEFAULT_COLS),
        rows: side((asked as any).rows, DEFAULT_ROWS),
        env: terminalEnvironment()
      })
      const id = nextId++
      const session: Session = {
        owner,
        shell,
        shellName: path.basename(file).replace(/\.exe$/i, ''),
        pending: '',
        timer: null,
        unread: 0,
        paused: false
      }
      sessions.set(id, session)

      shell.onData((data) => {
        session.pending += data
        if (!session.timer) session.timer = setTimeout(() => flush(id, session), FLUSH_MS)
      })
      shell.onExit(({ exitCode }) => {
        // The last lines (an error, often) come before the news of the end.
        flush(id, session)
        if (sessions.get(id) !== session) return
        sessions.delete(id)
        send(session, 'terminal-closed', { id, exitCode })
      })

      // The window was closed while the shell was starting.
      if (owner.isDestroyed()) end(id)
      return { id, folderPath: folder, shell: session.shellName, fellBack }
    },

    input(owner: { id: number }, id: unknown, data: unknown): void {
      if (typeof data === 'string') owned(owner, id)?.shell.write(data)
    },

    resize(owner: { id: number }, id: unknown, cols: unknown, rows: unknown): void {
      const session = owned(owner, id)
      if (!session) return
      try {
        session.shell.resize(side(cols, DEFAULT_COLS), side(rows, DEFAULT_ROWS))
      } catch {
        // It ended between the two messages.
      }
    },

    /** The panel has drawn this many characters. */
    drawn(owner: { id: number }, id: unknown, count: unknown): void {
      const session = owned(owner, id)
      if (!session) return
      session.unread = Math.max(0, session.unread - (Number(count) || 0))
      if (session.paused && session.unread < RESUME_BELOW) {
        session.paused = false
        session.shell.resume?.()
      }
    },

    /** The program running in the shell, or null when it only waits. */
    running(owner: { id: number }, id: unknown): string | null {
      const session = owned(owner, id)
      if (!session) return null
      // On Windows node-pty gives the name of the terminal, not of the program.
      if (process.platform === 'win32') return null
      const name = path.basename(String(session.shell.process || '')).replace(/^-/, '')
      return name && name !== session.shellName ? name : null
    },

    kill(owner: { id: number }, id: unknown): void {
      if (owned(owner, id)) end(Number(id))
    },

    killOwnedBy(ownerId: number): void {
      for (const [id, session] of [...sessions]) if (session.owner.id === ownerId) end(id)
    },

    killAll(): void {
      for (const id of [...sessions.keys()]) end(id)
    },

    get count(): number {
      return sessions.size
    }
  }
}
