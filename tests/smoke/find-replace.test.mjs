/**
 * Gate: find and replace in the open document (dynadoc#140).
 *
 * Runs a headless Tiptap editor (happy-dom provides the DOM) with the find
 * extension and checks that a match may span formatting, that the replacement
 * takes the formatting of its first character, that Replace all is one undo
 * step, and that chips, code blocks, included files, suggested deletions,
 * read-only documents and Suggesting mode are left alone. Also the variable
 * suggestions (dynadoc#146), which replace matches with chips.
 */

/* eslint-disable @typescript-eslint/explicit-function-return-type --
   plain .mjs: there is no type annotation syntax to satisfy this rule here. */

import { buildSync } from 'esbuild'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { Window } from 'happy-dom'

const here = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(here, '..', '..')
const TAG = '[find-replace]'

let failures = 0
const check = (what, got, expected) => {
  if (JSON.stringify(got) === JSON.stringify(expected)) {
    console.log(`${TAG}   ok    ${what}`)
  } else {
    failures++
    console.error(
      `${TAG}   FAIL  ${what}\n                      expected ${JSON.stringify(expected)}, got ${JSON.stringify(got)}`
    )
  }
}

// One bundle, so there is a single copy of each ProseMirror package.
const outDir = mkdtempSync(path.join(tmpdir(), 'find-replace-'))
const compiled = path.join(outDir, 'bundle.mjs')
const ext = './src/renderer/src/extensions/tiptap/CustomFindReplaceExtension'
const suggestions = './src/renderer/src/extensions/tiptap/CustomVarExtension/suggestions'
// The API, not the command: node_modules/esbuild/bin/esbuild is a script or a
// native program depending on the platform and on --ignore-scripts.
buildSync({
  stdin: {
    resolveDir: repoRoot,
    contents: [
      `export { Editor, Node, Mark } from '@tiptap/core'`,
      `export { default as StarterKit } from '@tiptap/starter-kit'`,
      `export * from '${ext}/CustomFindReplaceExtension.ts'`,
      `export * from '${ext}/findMatches.ts'`,
      `export * from '${ext}/findBar.store.ts'`,
      `export * from '${ext}/monacoContentRegistry.ts'`,
      `export * from '${suggestions}/replaceWithChips.ts'`
    ].join('\n')
  },
  outfile: compiled,
  bundle: true,
  platform: 'node',
  format: 'esm',
  // Packages written for require() ask for Node's own modules with it.
  banner: {
    js: `import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);`
  },
  logLevel: 'error'
})
const m = await import(pathToFileURL(compiled).href)

const win = new Window({ url: 'http://localhost/' })
for (const key of ['window', 'document', 'Node', 'HTMLElement']) {
  const value = key === 'window' ? win : win[key]
  Object.defineProperty(globalThis, key, { value, configurable: true, writable: true })
}
globalThis.requestAnimationFrame ??= (cb) => setTimeout(cb, 0)
globalThis.cancelAnimationFrame ??= (id) => clearTimeout(id)
globalThis.getComputedStyle ??= win.getComputedStyle.bind(win)

// Stand-ins with the shape of the app's nodes; the real ones need the app.
const Chip = m.Node.create({
  name: 'chip',
  group: 'inline',
  inline: true,
  atom: true,
  parseHTML: () => [{ tag: 'chip' }],
  renderHTML: () => ['chip']
})
const Variable = m.Node.create({
  name: 'variable',
  group: 'inline',
  inline: true,
  atom: true,
  addAttributes: () => ({ name: { default: '' }, value: { default: '' } }),
  parseHTML: () => [{ tag: 'variable' }],
  renderHTML: ({ HTMLAttributes }) => ['variable', HTMLAttributes]
})
const Review = m.Node.create({
  name: 'review',
  group: 'inline',
  inline: true,
  content: 'inline*',
  addAttributes: () => ({ mode: { default: 'insert' } }),
  addStorage: () => ({ enabled: false }),
  parseHTML: () => [{ tag: 'review' }],
  renderHTML: ({ HTMLAttributes }) => ['review', HTMLAttributes, 0]
})
const Deletion = m.Mark.create({
  name: 'deletion',
  parseHTML: () => [{ tag: 'gone' }],
  renderHTML: () => ['gone', 0]
})
const Include = m.Node.create({
  name: 'include',
  group: 'block',
  content: 'block+',
  parseHTML: () => [{ tag: 'include' }],
  renderHTML: () => ['include', 0]
})
const SheetTable = m.Node.create({
  name: 'sheetTable',
  group: 'block',
  content: 'block+',
  addAttributes: () => ({ 'data-excel-table-sheet': { default: null } }),
  parseHTML: () => [{ tag: 'sheet-table' }],
  renderHTML: ({ HTMLAttributes }) => ['sheet-table', HTMLAttributes, 0]
})
const Monaco = m.Node.create({
  name: 'monacoCodeBlock',
  group: 'block',
  atom: true,
  addAttributes: () => ({ src: { default: '' } }),
  parseHTML: () => [{ tag: 'monaco' }],
  renderHTML: ({ HTMLAttributes }) => ['monaco', HTMLAttributes]
})

const open = (content) => {
  const element = win.document.createElement('div')
  win.document.body.appendChild(element)
  return new m.Editor({
    element,
    extensions: [
      m.StarterKit,
      Chip,
      Variable,
      Review,
      Deletion,
      Include,
      SheetTable,
      Monaco,
      m.CustomFindReplaceExtension
    ],
    content
  })
}
const found = (editor, query, options) =>
  m
    .findMatches(editor.state.doc, query, options)
    .map(({ from, to }) => editor.state.doc.textBetween(from, to))
/** The HTML after a Replace all on `html`. */
const replaced = (html, query, replacement, options) => {
  const editor = open(html)
  editor.commands.replaceMatches(query, replacement, options)
  const result = editor.getHTML()
  editor.destroy()
  return result
}

// --- a match may span formatting -------------------------------------------
{
  const html = '<p>Acme <strong>Corp</strong></p>'
  const editor = open(html)
  check('a match spans two text nodes', found(editor, 'Acme Corp'), ['Acme Corp'])
  check('Replace all succeeds', editor.commands.replaceMatches('Acme Corp', 'Globex Inc'), true)
  check('the replacement is plain, like its "A"', editor.getHTML(), '<p>Globex Inc</p>')
  editor.commands.undo()
  check('one undo restores the original', editor.getHTML(), html)
  check(
    'nothing to replace reports false',
    editor.commands.replaceMatches('absent', 'Globex'),
    false
  )
  editor.destroy()
}
check(
  'the replacement takes the first character formatting',
  replaced('<p><em>Ac</em>me</p>', 'Acme', 'Globex'),
  '<p><em>Globex</em></p>'
)
check(
  'an empty replacement deletes the match',
  replaced('<p>un <strong>deux</strong> trois</p>', 'deux ', ''),
  '<p>un trois</p>'
)
check(
  'no match across two blocks',
  replaced('<p>Ac</p><p>me</p>', 'Acme', 'X'),
  '<p>Ac</p><p>me</p>'
)

// --- Replace all is one undo step ------------------------------------------
{
  const html = '<h2>Café</h2><ul><li><p>café, café</p></li></ul><p>un café</p>'
  const editor = open(html)
  editor.commands.replaceMatches('café', 'thé vert')
  check(
    'every match of every block changes',
    editor.getHTML(),
    '<h2>thé vert</h2><ul><li><p>thé vert, thé vert</p></li></ul><p>un thé vert</p>'
  )
  editor.commands.undo()
  check('one undo restores them all', editor.getHTML(), html)
  editor.destroy()
}

// --- inline objects, code blocks and suggested deletions --------------------
check(
  'a chip inside a word hides it, and positions after it stay right',
  replaced('<p>Ac<chip></chip>me Acme</p>', 'Acme', 'X'),
  '<p>Ac<chip></chip>me X</p>'
)
check(
  'a suggested insertion keeps the positions after it right',
  replaced('<p>Ac<review mode="insert">Acme</review>me Acme</p>', 'Acme', 'X'),
  '<p>Ac<review mode="insert">X</review>me X</p>'
)
{
  m.registerMonacoContent('/doc/a.js', 'const acme = 1')
  const html =
    '<p><gone>Acme</gone></p><monaco src="a.js"></monaco>' +
    '<include><ul><li><p>Included Acme text</p></li></ul></include><p>Acme</p>'
  const editor = open(html)
  editor.commands.setFindQuery('acme')
  await Promise.resolve()
  let state
  m._$_findBar.subscribe((s) => (state = s))()
  check('locked matches are found and counted', [state.totalCount, state.lockedCount], [4, 3])

  for (let i = 0; i < 3; i++) editor.commands.replaceCurrentMatch('X')
  check('Replace steps over locked matches', editor.getHTML(), open(html).getHTML())
  editor.commands.replaceCurrentMatch('X')
  check(
    'only the replaceable match changes',
    editor.getHTML(),
    open(html).getHTML().replace('<p>Acme</p>', '<p>X</p>')
  )
  check(
    'Replace all changes only that match too',
    replaced(html, 'acme', 'X'),
    open(html).getHTML().replace('<p>Acme</p>', '<p>X</p>')
  )
  editor.destroy()
}

// --- Replace goes to the next match, not into its own replacement ----------
{
  const editor = open('<p>Acme Acme Acme</p>')
  editor.commands.setFindQuery('Acme')
  editor.commands.replaceCurrentMatch('Acme Corp')
  const { from, to } = editor.state.selection
  check('the next match is selected', [from, to], [11, 15])
  editor.commands.replaceCurrentMatch('Acme Corp')
  check('each Replace changes one match', editor.getHTML(), '<p>Acme Corp Acme Corp Acme</p>')
  editor.destroy()
}

// --- the current match is shown, even though the editor has no focus --------
{
  const shown = []
  win.Element.prototype.scrollIntoView = function () {
    shown.push(this.closest('p').textContent)
  }
  const editor = open('<p>1 Acme</p><p>2 Acme</p><p>3 Acme</p>')
  const run = async (command, ...args) => {
    shown.length = 0
    editor.commands[command](...args)
    await Promise.resolve()
    return shown.slice()
  }
  check('typing a query shows the first match', await run('setFindQuery', 'Acme'), ['1 Acme'])
  check('Replace shows the next match', await run('replaceCurrentMatch', 'X'), ['2 Acme'])
  check('Next shows its match', await run('findNext'), ['3 Acme'])
  check('Previous shows its match', await run('findPrev'), ['2 Acme'])
  check('other edits do not scroll', await run('insertContentAt', 1, 'Z'), [])
  check('closing the bar does not scroll', await run('clearFind'), [])
  editor.destroy()
}

// --- whole word and case ----------------------------------------------------
{
  const editor = open('<p>Société générale, élan, café. İstanbul Izmir (a+b)</p>')
  const word = { wholeWord: true }
  for (const query of ['Société', 'générale', 'élan', 'café']) {
    check(`whole word finds ${query}`, found(editor, query, word), [query])
  }
  check('whole word ignores part of an accented word', found(editor, 'soci', word), [])
  check('without whole word it is found', found(editor, 'soci'), ['Soci'])
  check('Match Case', found(editor, 'société', { caseSensitive: true }), [])
  check('positions hold after a letter that grows in lower case', found(editor, 'izmir'), ['Izmir'])
  check('the query is literal text', found(editor, '(a+b)'), ['(a+b)'])
  editor.destroy()
}
{
  const nfd = 'Société générale'.normalize('NFD')
  const editor = open(`<p>${nfd}</p>`)
  check('decomposed text is found by a composed query', found(editor, 'Société'), [
    'Société'.normalize('NFD')
  ])
  check('accents count by default', found(editor, 'societe', { wholeWord: true }), [])
  check(
    'ignoring accents, societe covers the original letters',
    found(editor, 'societe', { ignoreAccents: true, wholeWord: true }),
    ['Société'.normalize('NFD')]
  )
  editor.destroy()
}
check(
  'whole word sees through formatting',
  replaced('<p>re<em>do</em></p>', 'do', 'X', { wholeWord: true }),
  '<p>re<em>do</em></p>'
)

// --- when replacing is not allowed -----------------------------------------
{
  const editor = open('<p>Acme</p>')
  editor.commands.setFindQuery('Acme')
  editor.storage.review.enabled = true
  check('Suggesting mode allows Replace all', editor.can().replaceMatches('Acme', 'X'), true)
  check('Suggesting mode allows Replace', editor.can().replaceCurrentMatch('X'), true)
  editor.storage.review.enabled = false
  editor.setEditable(false)
  check('read-only refuses Replace all', editor.commands.replaceMatches('Acme', 'X'), false)
  check('read-only refuses Replace', editor.commands.replaceCurrentMatch('X'), false)
  check('the document did not change', editor.getHTML(), '<p>Acme</p>')
  editor.destroy()
}

/** The HTML and the counts after the values became chips, then the HTML after one undo. */
const chipped = (html, items) => {
  const editor = open(html)
  const { tr } = editor.state
  const counts = m.replaceWithChips(tr, items).map(({ replaced, skipped }) => [replaced, skipped])
  editor.view.dispatch(tr)
  const result = editor.getHTML()
  editor.commands.undo()
  const undone = editor.getHTML() === html
  editor.destroy()
  return [result, counts, undone]
}
const client = { text: 'ACME SARL', name: 'client' }
const chipOf = (name, value) => `<variable name="${name}" value="${value}"></variable>`
const acme = chipOf('client', 'ACME SARL')
check(
  'every occurrence becomes a chip with its formatting, undone at once',
  chipped('<p>Pour ACME SARL et <strong>chez ACME SARL.</strong></p><p>ACME SARL</p>', [client]),
  [`<p>Pour ${acme} et <strong>chez ${acme}.</strong></p><p>${acme}</p>`, [[3, 0]], true]
)
check(
  'mixed formatting, code and included text are skipped',
  chipped(
    '<include><p>ACME SARL</p></include><p>ACME <strong>SARL</strong> <code>ACME SARL</code> ACME SARL</p>',
    [client]
  ),
  [
    `<include><p>ACME SARL</p></include><p>ACME <strong>SARL</strong> <code>ACME SARL</code> ${acme}</p>`,
    [[1, 3]],
    true
  ]
)
check(
  'the numbers of a table that calculates stay numbers',
  chipped(
    '<sheet-table data-excel-table-sheet="Table1"><p>1200</p></sheet-table><sheet-table><p>1200</p></sheet-table><p>End</p>',
    [{ text: '1200', name: 'prix' }]
  ),
  [
    `<sheet-table data-excel-table-sheet="Table1"><p>1200</p></sheet-table><sheet-table><p>${chipOf('prix', '1200')}</p></sheet-table><p>End</p>`,
    [[1, 1]],
    true
  ]
)
check(
  'the longest value first, whole words only',
  chipped('<p>Rue 12, 69000 Lyon, Lyon, Lyonnais</p>', [
    { text: 'Lyon', name: 'ville' },
    { text: 'Rue 12, 69000 Lyon', name: 'adresse' }
  ]),
  [
    `<p>${chipOf('adresse', 'Rue 12, 69000 Lyon')}, ${chipOf('ville', 'Lyon')}, Lyonnais</p>`,
    [
      [1, 0],
      [1, 0]
    ],
    true
  ]
)

await win.happyDOM.close()
rmSync(outDir, { recursive: true, force: true })

if (failures) {
  console.error(`${TAG} ${failures} check(s) failed`)
  process.exit(1)
}
console.log(`${TAG} all checks passed`)
// Editors left open for comparison keep timers alive.
process.exit(0)
