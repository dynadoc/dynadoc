/**
 * Gate: the maximums of the "Document limits" pane are applied (dynadoc#245).
 *
 * Runs a headless Tiptap editor and checks that an edit over a limit is
 * refused, that a document already over one can still be made shorter, and
 * that loading, undo and another person's edit always go through.
 */

/* eslint-disable @typescript-eslint/explicit-function-return-type --
   plain .mjs: there is no type annotation syntax to satisfy this rule here. */

import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { Window } from 'happy-dom'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const TAG = '[document-limits]'
let failures = 0
const check = (what, got, expected) => {
  if (JSON.stringify(got) === JSON.stringify(expected)) return console.log(`${TAG}   ok    ${what}`)
  failures++
  console.error(
    `${TAG}   FAIL  ${what}\n      expected ${JSON.stringify(expected)}, got ${JSON.stringify(got)}`
  )
}

const outDir = mkdtempSync(path.join(tmpdir(), 'document-limits-'))
const compiled = path.join(outDir, 'bundle.mjs')
const ext = './src/renderer/src/extensions/tiptap/CustomDocumentRestrictionExtension'
const build = spawnSync(
  path.join(repoRoot, 'node_modules', '.bin', 'esbuild'),
  ['--bundle', '--platform=node', '--format=esm', '--log-level=error', `--outfile=${compiled}`],
  {
    encoding: 'utf-8',
    cwd: repoRoot,
    shell: process.platform === 'win32',
    input: [
      `export { Editor } from '@tiptap/core'`,
      `export { default as StarterKit } from '@tiptap/starter-kit'`,
      `export { default as Collaboration } from '@tiptap/extension-collaboration'`,
      `export * as Y from 'yjs'`,
      `export * from '${ext}/CustomDocumentRestrictionExtension.ts'`,
      `export * from '${ext}/utils/countContent.ts'`
    ].join('\n')
  }
)
if (build.status !== 0) {
  console.error(`${TAG} FAIL: could not compile\n${build.stdout}${build.stderr}`)
  rmSync(outDir, { recursive: true, force: true })
  process.exit(1)
}
const m = await import(pathToFileURL(compiled).href)

const win = new Window({ url: 'http://localhost/' })
for (const key of ['window', 'document', 'Node', 'HTMLElement', 'getSelection']) {
  const value = key === 'window' ? win : win[key]
  Object.defineProperty(globalThis, key, { value, configurable: true, writable: true })
}

let rules = {}
let refused = []
let counts = null
const limits = m.CustomDocumentRestrictionExtension.configure({
  getRules: () => rules,
  onRefused: (key, max) => refused.push([key, max]),
  onCounts: (next) => (counts = next)
})
const open = (content, extensions = [m.StarterKit]) =>
  new m.Editor({
    element: win.document.createElement('div'),
    extensions: [...extensions, limits],
    content
  })
const append = (editor, text) =>
  editor.commands.insertContentAt(editor.state.doc.content.size - 1, text)

try {
  check('English words', m.countWords("Don't split well-known 3.14 words"), 5)
  check('accented words', m.countWords('Été à Genève'), 3)
  check('Japanese has no spaces', m.countWords('日本語 test'), 4)

  rules = { words: { min: 0, max: 5 } }
  let editor = open('<p>one two three</p>')
  append(editor, ' four five')
  check('text up to the limit is accepted', editor.getText(), 'one two three four five')
  append(editor, ' six')
  check('text over it is refused', editor.getText(), 'one two three four five')
  check('and the user is told', refused, [['words', 5]])
  append(editor, 'ish')
  check('the last word can still be finished', editor.getText(), 'one two three four fiveish')
  editor.commands.insertContentAt({ from: 1, to: 4 }, 'ONE')
  check('a word can be replaced', editor.getText(), 'ONE two three four fiveish')
  rules = { words: { min: 0, max: 20 } }
  append(editor, ' six')
  check('a new limit applies at once', editor.getText(), 'ONE two three four fiveish six')
  rules = { words: { min: 0, max: null } }
  append(editor, ' x'.repeat(50))
  check('no limit is stored as null', m.countWords(editor.getText()), 56)

  rules = { words: { min: 0, max: 3 } }
  editor.commands.insertContentAt({ from: 1, to: 4 }, 'a')
  check('a document over the limit can be edited', editor.getText().startsWith('a two'), true)
  append(editor, ' y')
  check('but not made longer', m.countWords(editor.getText()), 56)
  editor.commands.deleteRange({ from: 1, to: editor.state.doc.content.size - 1 })
  check('and it can be emptied', editor.getText(), '')
  editor.commands.undo()
  check('undo brings it all back', m.countWords(editor.getText()), 56)
  editor.commands.setContent('<p>one two three four five six</p>')
  check('loading a longer text works', m.countWords(editor.getText()), 6)

  rules = { heading: { max: 1 }, bulletList: { max: 0 } }
  editor = open('<h1>Title</h1><p>text</p>')
  editor.commands.insertContentAt(editor.state.doc.content.size, '<h2>Second</h2>')
  editor.commands.insertContentAt(editor.state.doc.content.size, '<ul><li>item</li></ul>')
  check('headings and lists have limits too', editor.getHTML(), '<h1>Title</h1><p>text</p>')
  editor.commands.insertContentAt(editor.state.doc.content.size, '<p>wo<strong>rd</strong></p>')
  await new Promise((resolve) => setTimeout(resolve, 400))
  check(
    'the pane gets the counts',
    [counts.words, counts.paragraph, counts.heading, counts.characters],
    [3, 2, 1, 13]
  )

  // Two people in the same document, and only one of them has reached the limit.
  rules = { words: { max: 3 } }
  const [first, second] = [new m.Y.Doc(), new m.Y.Doc()]
  first.on('update', (update) => m.Y.applyUpdate(second, update))
  const shared = (document) => [
    m.StarterKit.configure({ undoRedo: false }),
    m.Collaboration.configure({ document })
  ]
  const mine = open(undefined, shared(second))
  const theirs = new m.Editor({
    element: win.document.createElement('div'),
    extensions: shared(first)
  })
  theirs.commands.insertContent('one two three four five')
  await new Promise((resolve) => setTimeout(resolve, 50))
  check("another person's text always arrives", mine.getText(), theirs.getText())
  append(mine, ' six')
  check('my own is refused', mine.getText(), theirs.getText())

  // Speed: a key in a document of 5,000 paragraphs.
  rules = { words: { max: 1e9 } }
  editor = open('<p>Some words in a paragraph of a long document.</p>'.repeat(5000))
  append(editor, 'a')
  const started = performance.now()
  for (let i = 0; i < 20; i++) m.countContent(editor.state.tr.insertText('a', 1).doc)
  const each = (performance.now() - started) / 20
  console.log(`${TAG}   info  ${each.toFixed(1)} ms for a key in 5,000 paragraphs`)
  check('a key stays fast in a long document', each < 30, true)
} catch (error) {
  failures++
  console.error(`${TAG} FAIL`, error)
} finally {
  rmSync(outDir, { recursive: true, force: true })
}
console.log(failures ? `${TAG} ${failures} failed` : `${TAG} all checks passed`)
process.exit(failures ? 1 : 0)
