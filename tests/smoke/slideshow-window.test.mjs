#!/usr/bin/env node
// Checks in the sources what broke the slide show's window before.
// tests/e2e/presentation.spec.ts drives the real window.
//
// Why this exists
//   1. A browser only opens a window during the click: startShow must open it
//      before it waits for anything.
//   2. With `noopener`, window.open returned null although the window opened,
//      and a second one was opened (#150).
//   3. A blank window has no doctype. Text was laid out by older rules there,
//      and the audience did not see the page the speaker saw.
//   4. The window must not be a second copy of the app: its splash screen and
//      the loading of the document came before the first page.
//
// Usage
//   npm run test:smoke:slideshow-window

/* eslint-disable @typescript-eslint/explicit-function-return-type --
   plain .mjs: there is no type annotation syntax to satisfy this rule here. */

import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const src = path.resolve(here, '..', '..', 'src')
const read = (...parts) => readFileSync(path.join(src, ...parts), 'utf8')
const show = (file) =>
  read('renderer', 'src', 'extensions', 'tiptap', 'CustomPresentationExtension', 'show', file)

const log = (...args) => console.log('[slideshow-window]', ...args)
let failures = 0
function check(name, ok) {
  if (ok) {
    log(`  ok    ${name}`)
  } else {
    failures += 1
    console.error(`  FAIL  ${name}`)
  }
}

const controller = show('controller.ts')
const start = controller.slice(controller.indexOf('export async function startShow'))
const opensAt = start.indexOf('openShowWindow(')
const waitsAt = start.search(/\bawait\s/)
check('the window is opened before anything is awaited', opensAt > 0 && opensAt < waitsAt)

const showWindow = show('showWindow.ts')
const features = showWindow.match(/const FEATURES = '([^']*)'/)?.[1]
check('no noopener or noreferrer', Boolean(features) && !/noopener|noreferrer/.test(features))
check('it opens a blank page', showWindow.includes("window.open('about:blank', SHOW_WINDOW_NAME"))
check('the blank page gets a doctype', /page\.write\('<!doctype html>/i.test(showWindow))

const main = read('main', 'showWindow.ts')
check(
  'the desktop app allows that window and no other',
  /frameName === SHOW_WINDOW_NAME && url === 'about:blank'/.test(main)
)
check(
  'no route starts the app in the window',
  !/#\/present(ation|er)/.test(read('renderer', 'src', 'main.ts'))
)

if (failures) {
  console.error(`[slideshow-window] ${failures} check(s) failed`)
  process.exit(1)
}
log('all checks passed')
