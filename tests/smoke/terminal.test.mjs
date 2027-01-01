// The shells behind the terminal panel: where they start, who may use them,
// and that none is left behind.

import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { build } from 'esbuild'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'terminal-test-'))
process.on('exit', () => fs.rmSync(dir, { recursive: true, force: true }))
const outfile = path.join(dir, 'terminals.mjs')
await build({
  entryPoints: ['src/main/terminal/terminals.ts'],
  outfile,
  bundle: true,
  platform: 'node',
  format: 'esm'
})
const { createTerminals, resolveShell, resolveTerminalFolder, terminalEnvironment } = await import(
  outfile
)

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function setup() {
  const shells = []
  const terminals = createTerminals(async () => (file, args, options) => {
    const shell = {
      file,
      args,
      options,
      process: path.basename(file),
      written: [],
      size: null,
      killed: 0,
      paused: false,
      write: (data) => shell.written.push(data),
      resize: (cols, rows) => (shell.size = [cols, rows]),
      kill: () => {
        shell.killed++
        shell.exit?.({ exitCode: 0 })
      },
      pause: () => (shell.paused = true),
      resume: () => (shell.paused = false),
      onData: (listener) => void (shell.print = listener),
      onExit: (listener) => void (shell.exit = listener)
    }
    shells.push(shell)
    return shell
  })
  const owner = (id) => ({
    id,
    gone: false,
    sent: [],
    isDestroyed() {
      return this.gone
    },
    send(channel, payload) {
      assert.ok(!this.gone, 'sent to a closed window')
      this.sent.push([channel, payload])
    }
  })
  return { terminals, shells, owner }
}

test('a folder is checked before the shell starts in it', () => {
  const file = path.join(dir, 'letter.xddoc')
  fs.writeFileSync(file, '')
  assert.deepEqual(resolveTerminalFolder(dir, '/home/me'), { folder: dir, fellBack: false })
  assert.deepEqual(resolveTerminalFolder(file, '/home/me'), { folder: dir, fellBack: false })
  assert.deepEqual(resolveTerminalFolder('~/', dir), {
    folder: path.join(dir, ''),
    fellBack: false
  })
  assert.deepEqual(resolveTerminalFolder('', '/home/me'), { folder: '/home/me', fellBack: false })
  for (const missing of ['/no/such/folder', 'relative', '~/no-such-folder']) {
    assert.deepEqual(resolveTerminalFolder(missing, dir), { folder: dir, fellBack: true })
  }
})

test('the shell and its environment', () => {
  assert.equal(resolveShell('win32', {}).file, 'powershell.exe')
  assert.deepEqual(resolveShell('darwin', { SHELL: '/no/shell' }), {
    file: '/bin/zsh',
    args: ['-l']
  })
  const env = terminalEnvironment(
    {
      PATH: '/bin',
      ELECTRON_RUN_AS_NODE: '1',
      NODE_OPTIONS: '--x',
      VITE_KEY: 'k',
      GONE: undefined
    },
    'darwin'
  )
  assert.deepEqual(Object.keys(env).sort(), ['COLORTERM', 'LANG', 'PATH', 'TERM_PROGRAM'])
  assert.equal(terminalEnvironment({ LC_ALL: 'ja_JP.UTF-8' }, 'darwin').LANG, undefined)
})

test('only the window that opened a shell can use it', async () => {
  const { terminals, shells, owner } = setup()
  const [one, two] = [owner(1), owner(2)]
  const { id } = await terminals.open(one, { folder: dir, cols: 120, rows: 40 })
  assert.equal(shells[0].options.cols, 120)
  assert.equal(shells[0].options.name, 'xterm-256color')

  terminals.input(two, id, 'rm')
  terminals.resize(two, id, 10, 10)
  terminals.kill(two, id)
  assert.deepEqual([shells[0].written, shells[0].size, shells[0].killed], [[], null, 0])

  terminals.input(one, id, 'ls\r')
  terminals.input(one, id, { not: 'text' })
  terminals.resize(one, id, 100.7, -5)
  assert.deepEqual([shells[0].written, shells[0].size], [['ls\r'], [100, 24]])
})

test('output goes to its own terminal, and the last lines come before the end', async () => {
  const { terminals, shells, owner } = setup()
  const window = owner(1)
  const a = await terminals.open(window, dir)
  const b = await terminals.open(window, dir)
  shells[0].print('one ')
  shells[0].print('two')
  shells[1].print('other')
  await wait(30)
  assert.deepEqual(window.sent, [
    ['terminal-output', { id: a.id, data: 'one two' }],
    ['terminal-output', { id: b.id, data: 'other' }]
  ])
  window.sent.length = 0
  shells[1].print('error')
  shells[1].exit({ exitCode: 3 })
  assert.deepEqual(window.sent, [
    ['terminal-output', { id: b.id, data: 'error' }],
    ['terminal-closed', { id: b.id, exitCode: 3 }]
  ])
  assert.equal(terminals.count, 1)
})

test('a program that prints too fast waits for the panel', async () => {
  const { terminals, shells, owner } = setup()
  const window = owner(1)
  const { id } = await terminals.open(window, dir)
  shells[0].print('x'.repeat(500_000))
  await wait(30)
  assert.equal(shells[0].paused, true)
  terminals.drawn(window, id, 500_000)
  assert.equal(shells[0].paused, false)
})

test('the running program is named, the waiting shell is not', async () => {
  if (process.platform === 'win32') return
  const { terminals, shells, owner } = setup()
  const window = owner(1)
  const { id } = await terminals.open(window, dir)
  assert.equal(terminals.running(window, id), null)
  shells[0].process = 'vim'
  assert.equal(terminals.running(window, id), 'vim')
  assert.equal(terminals.running(owner(2), id), null)
})

test('no shell stays behind a window', async () => {
  const { terminals, shells, owner } = setup()
  const [one, two] = [owner(1), owner(2)]
  await terminals.open(one, dir)
  await terminals.open(one, dir)
  await terminals.open(two, dir)
  shells[0].print('late')
  one.gone = true
  terminals.killOwnedBy(1)
  await wait(30)
  assert.deepEqual(
    shells.map((shell) => shell.killed),
    [1, 1, 0]
  )
  terminals.killAll()
  assert.equal(shells[2].killed, 1)
  assert.equal(terminals.count, 0)

  two.gone = true
  await terminals.open(two, dir)
  assert.equal(shells[3].killed, 1)
})
