#!/usr/bin/env node
// Checks that one Ctrl/Cmd+Z undoes one step, not two.
//
// Why this exists
//   In a text document the editor's own keymap (Tiptap Collaboration: Mod-z,
//   Shift-Mod-z, Mod-y) runs undo on keydown and prevents the default, then
//   the event bubbles to the title bar's window-level shortcut, which ran undo
//   again on the same editor. The window shortcut now goes through
//   src/renderer/src/services/history/historyShortcut.ts, which ignores a key
//   that was already handled, and keeps working for the canvases that have no
//   keymap of their own.
//
// Usage
//   npm run test:smoke:history-shortcut

/* eslint-disable @typescript-eslint/explicit-function-return-type --
   plain .mjs: there is no type annotation syntax to satisfy this rule here. */

import { buildSync } from 'esbuild'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(here, '..', '..')
const SOURCE = path.join(
  repoRoot,
  'src',
  'renderer',
  'src',
  'services',
  'history',
  'historyShortcut.ts'
)
const TOOLBAR = path.join(
  repoRoot,
  'src',
  'renderer',
  'src',
  'components',
  'titleBar',
  'leftQuickAccess',
  'LeftQuickAccessToolBar.svelte'
)

const log = (...args) => console.log('[history-shortcut]', ...args)
let failures = 0

function check(name, actual, expected) {
  if (actual === expected) {
    log(`  ok    ${name}`)
  } else {
    failures += 1
    console.error(`  FAIL  ${name}\n          expected ${expected}, got ${actual}`)
  }
}

const work = mkdtempSync(path.join(tmpdir(), 'ddoc-history-shortcut-'))
try {
  const compiled = path.join(work, 'historyShortcut.mjs')
  // The API, not the command: node_modules/esbuild/bin/esbuild is a script or a
  // native program depending on the platform and on --ignore-scripts.
  buildSync({
    entryPoints: [SOURCE],
    outfile: compiled,
    bundle: true,
    platform: 'neutral',
    format: 'esm',
    logLevel: 'error'
  })
  const { matchHistoryShortcut } = await import(pathToFileURL(compiled).href)

  // A minimal stand-in for an event target: what the matcher reads of it.
  const element = (tagName, { editable = false, inProseMirror = false, type } = {}) => ({
    tagName,
    type,
    isContentEditable: editable,
    closest: (selector) => (selector === '.ProseMirror' && inProseMirror ? {} : null)
  })
  const canvas = element('CANVAS')
  const proseMirror = element('DIV', { editable: true, inProseMirror: true })
  const key = (k, mods = {}) => ({ key: k, target: canvas, ...mods })

  // --- the keys -------------------------------------------------------------
  check('Ctrl+Z undoes', matchHistoryShortcut(key('z', { ctrlKey: true })), 'undo')
  check('Cmd+Z undoes', matchHistoryShortcut(key('z', { metaKey: true })), 'undo')
  check(
    'Ctrl+Shift+Z redoes (key reported upper case)',
    matchHistoryShortcut(key('Z', { ctrlKey: true, shiftKey: true })),
    'redo'
  )
  check('Ctrl+Y redoes', matchHistoryShortcut(key('y', { ctrlKey: true })), 'redo')
  check('Z alone does nothing', matchHistoryShortcut(key('z')), null)
  check('Ctrl+A does nothing', matchHistoryShortcut(key('a', { ctrlKey: true })), null)

  // --- the bug: a key the editor already handled ----------------------------
  check(
    'Ctrl+Z already handled by the editor keymap is ignored',
    matchHistoryShortcut(key('z', { ctrlKey: true, defaultPrevented: true, target: proseMirror })),
    null
  )
  check(
    'Ctrl+Shift+Z already handled is ignored',
    matchHistoryShortcut(
      key('z', { ctrlKey: true, shiftKey: true, defaultPrevented: true, target: proseMirror })
    ),
    null
  )
  check(
    'Ctrl+Y already handled is ignored',
    matchHistoryShortcut(key('y', { ctrlKey: true, defaultPrevented: true, target: proseMirror })),
    null
  )
  check(
    'Ctrl+Z in an editor that did not handle it still undoes',
    matchHistoryShortcut(key('z', { ctrlKey: true, target: proseMirror })),
    'undo'
  )

  // --- what must keep its own behaviour -------------------------------------
  check(
    'Ctrl+Z during IME composition is ignored',
    matchHistoryShortcut(key('z', { ctrlKey: true, isComposing: true })),
    null
  )
  check(
    'Ctrl+Z in an <input> is left to the field',
    matchHistoryShortcut(key('z', { ctrlKey: true, target: element('INPUT') })),
    null
  )
  for (const type of ['text', 'search', 'number', 'email']) {
    check(
      `Ctrl+Z in an <input type="${type}"> is left to the field`,
      matchHistoryShortcut(key('z', { ctrlKey: true, target: element('INPUT', { type }) })),
      null
    )
  }
  // A ribbon checkbox keeps the focus after a click and has no undo of its own.
  for (const type of ['checkbox', 'radio', 'range', 'color']) {
    check(
      `Ctrl+Z on an <input type="${type}"> undoes in the document`,
      matchHistoryShortcut(key('z', { ctrlKey: true, target: element('INPUT', { type }) })),
      'undo'
    )
  }
  check(
    'Ctrl+Z on a <select> undoes in the document',
    matchHistoryShortcut(key('z', { ctrlKey: true, target: element('SELECT') })),
    'undo'
  )
  check(
    'Ctrl+Z in a <textarea> is left to the field',
    matchHistoryShortcut(key('z', { ctrlKey: true, target: element('TEXTAREA') })),
    null
  )
  check(
    'Ctrl+Z in a contenteditable outside ProseMirror is left to it',
    matchHistoryShortcut(key('z', { ctrlKey: true, target: element('DIV', { editable: true }) })),
    null
  )
  check(
    'Ctrl+Z on the page body still undoes (canvases)',
    matchHistoryShortcut(key('z', { ctrlKey: true, target: element('BODY') })),
    'undo'
  )
  check(
    'Ctrl+Z with no target still undoes',
    matchHistoryShortcut(key('z', { ctrlKey: true, target: null })),
    'undo'
  )

  // --- wiring -----------------------------------------------------------------
  const toolbar = readFileSync(TOOLBAR, 'utf8')
  check(
    'the title bar shortcut goes through matchHistoryShortcut',
    /matchHistoryShortcut\(event\)/.test(toolbar),
    true
  )
} finally {
  rmSync(work, { recursive: true, force: true })
}

if (failures > 0) {
  console.error(`[history-shortcut] ${failures} check(s) failed`)
  process.exit(1)
}
log('all checks passed')
