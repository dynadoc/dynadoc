/**
 * Gate: tables of a text document.
 *
 * Rows, columns, merged cells: a change of one part has to keep the whole table in
 * order. This runs a headless Tiptap editor (happy-dom provides the DOM) and checks
 * what each command leaves. Deleting a row used to do nothing, a table with merged
 * cells only changed in part, and most of the ribbon only said "coming soon".
 */

/* eslint-disable @typescript-eslint/explicit-function-return-type --
   plain .mjs: there is no type annotation syntax to satisfy this rule here. */

import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Window } from 'happy-dom'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const TAG = '[tables]'

let failures = 0
const check = (what, got, expected) => {
  const [a, b] = [got, expected].map((value) => JSON.stringify(value))
  if (a === b) return console.log(`${TAG}   ok    ${what}`)
  failures++
  return console.error(`${TAG}   FAIL  ${what}\n          expected ${b}\n          got      ${a}`)
}

const outDir = mkdtempSync(path.join(tmpdir(), 'tables-'))
const compiled = path.join(outDir, 'bundle.mjs')
const folder = './src/renderer/src/extensions/tiptap/CustomTableExtension'
const entry = [
  `export { Editor } from '@tiptap/core'`,
  `export { default as StarterKit } from '@tiptap/starter-kit'`,
  `export { CellSelection } from '@tiptap/pm/tables'`,
  `export * from '${folder}/tableNodes.ts'`,
  `export * from '${folder}/tableCommands.ts'`,
  `export * from '${folder}/tableGrid.ts'`
].join('\n')
const build = spawnSync(
  path.join(repoRoot, 'node_modules', '.bin', 'esbuild'),
  ['--bundle', '--platform=node', '--format=esm', '--log-level=error', `--outfile=${compiled}`],
  { encoding: 'utf-8', cwd: repoRoot, input: entry }
)
if (build.status !== 0) {
  console.error(`${TAG} FAILED - compile\n${build.stderr}`)
  process.exit(1)
}

const window = new Window()
for (const name of [
  'window',
  'document',
  'navigator',
  'Node',
  'Element',
  'HTMLElement',
  'DOMParser',
  'MutationObserver',
  'getComputedStyle',
  'innerHeight',
  'getSelection'
]) {
  const value = name === 'window' ? window : window[name]
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true })
}
globalThis.requestAnimationFrame = (run) => setTimeout(run, 0)
globalThis.cancelAnimationFrame = clearTimeout

const T = await import(compiled)
const element = document.createElement('div')
document.body.append(element)
const editor = new T.Editor({
  element,
  extensions: [T.StarterKit.configure({ trailingNode: false }), ...T.tableNodes()]
})

/** `a_c2` is a cell over two columns, `a_r2` over two rows, `.` an empty one. */
const html = (rows, attrs = '') =>
  `<p>before</p><table ${attrs}><tbody>${rows
    .map(
      (row) =>
        `<tr>${row
          .split(' ')
          .map((cell) => {
            const [text, ...spans] = cell.split('_')
            const attr = spans
              .map((s) => ` ${s[0] === 'c' ? 'colspan' : 'rowspan'}="${s.slice(1)}"`)
              .join('')
            return `<td${attr}><p>${text === '.' ? '' : text}</p></td>`
          })
          .join('')}</tr>`
    )
    .join('')}</tbody></table><p>after</p>`

const tables = () => {
  const found = []
  editor.state.doc.descendants((node) => {
    if (node.type.name !== 'table') return true
    found.push(node)
    return false
  })
  return found
}
const shown = (table = tables()[0]) =>
  table
    ? table.content.content.map((row) =>
        row.content.content
          .map((cell) => {
            const { colspan, rowspan } = cell.attrs
            const text = cell.content.content.map((block) => block.textContent).join('+') || '.'
            return text + (colspan > 1 ? `_c${colspan}` : '') + (rowspan > 1 ? `_r${rowspan}` : '')
          })
          .join(' ')
      )
    : null
const cellAt = (text) => {
  let found = null
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name === 'tableCell' && node.textContent === text) found ??= pos
  })
  return found
}
const pick = (from, to = from) => {
  const { state, view } = editor
  if (from === to) editor.commands.setTextSelection(cellAt(from) + 2)
  else {
    const selection = T.CellSelection.create(state.doc, cellAt(from), cellAt(to))
    view.dispatch(state.tr.setSelection(selection))
  }
}
const run = (command) => command(editor.state, editor.view.dispatch)
const after = (rows, from, to, ...commands) => {
  editor.commands.setContent(html(rows))
  pick(from, to)
  commands.forEach(run)
  editor.state.doc.check()
  return shown()
}

const PLAIN = ['a1 b1 c1', 'a2 b2 c2', 'a3 b3 c3']
const HIGH = ['a1_r2 b1 c1', 'b2 c2', 'a3 b3 c3']
const WIDE = ['a1_c2 c1', 'a2 b2 c2', 'a3 b3 c3']

check('a table is read as it is', after(HIGH, 'b1', 'b1'), HIGH)

check('row above', after(PLAIN, 'b2', 'b2', T.insertRows('before')), [
  'a1 b1 c1',
  '. . .',
  'a2 b2 c2',
  'a3 b3 c3'
])
check('two rows below', after(PLAIN, 'b3', 'b3', T.insertRows('after', 2)), [
  ...PLAIN,
  '. . .',
  '. . .'
])
check('row through a high cell', after(HIGH, 'b2', 'b2', T.insertRows('before')), [
  'a1_r3 b1 c1',
  '. .',
  'b2 c2',
  'a3 b3 c3'
])
check('column left', after(PLAIN, 'b2', 'b2', T.insertColumns('before')), [
  'a1 . b1 c1',
  'a2 . b2 c2',
  'a3 . b3 c3'
])
check(
  'column next to a high cell reaches every row',
  after(HIGH, 'a3', 'a3', T.insertColumns('after')),
  ['a1_r2 ._r2 b1 c1', 'b2 c2', 'a3 . b3 c3']
)
check('column through a wide cell', after(WIDE, 'b2', 'b2', T.insertColumns('before')), [
  'a1_c3 c1',
  'a2 . b2 c2',
  'a3 . b3 c3'
])

check('delete a row', after(PLAIN, 'b2', 'b2', T.deleteRows), ['a1 b1 c1', 'a3 b3 c3'])
check('delete two rows', after(PLAIN, 'a1', 'b2', T.deleteRows), ['a3 b3 c3'])
check('delete the first row of a high cell', after(HIGH, 'b1', 'b1', T.deleteRows), [
  'a1 b2 c2',
  'a3 b3 c3'
])
check('delete a column', after(PLAIN, 'b2', 'b2', T.deleteColumns), ['a1 c1', 'a2 c2', 'a3 c3'])
check('delete a column of a wide cell', after(WIDE, 'b2', 'b2', T.deleteColumns), [
  'a1 c1',
  'a2 c2',
  'a3 c3'
])
check('delete a column of a high cell', after(HIGH, 'b2', 'b2', T.deleteColumns), [
  'a1_r2 c1',
  'c2',
  'a3 c3'
])
check('delete all rows: no table is left', after(PLAIN, 'a1', 'a3', T.deleteRows), null)
check('delete all columns: no table is left', after(PLAIN, 'a1', 'c1', T.deleteColumns), null)
check('delete the table', after(HIGH, 'b2', 'b2', T.deleteWholeTable), null)
check('the text around it stays', editor.state.doc.textContent, 'beforeafter')
editor.commands.setContent(html(PLAIN).replace(/<p>(before|after)<\/p>/g, ''))
pick('a1')
run(T.deleteWholeTable)
check('a line is left where the table was alone', editor.getHTML(), '<p></p>')

check('delete cells, shift left', after(PLAIN, 'a2', 'a2', T.deleteCells('left')), [
  'a1 b1 c1',
  'b2 c2 .',
  'a3 b3 c3'
])
check('delete cells, shift up', after(PLAIN, 'b1', 'c1', T.deleteCells('up')), [
  'a1 b2 c2',
  'a2 b3 c3',
  'a3 . .'
])
check('insert cells, shift right', after(PLAIN, 'a2', 'a2', T.insertCells('right')), [
  'a1 b1 c1 .',
  '. a2 b2 c2',
  'a3 b3 c3 .'
])
check('insert cells, shift down', after(PLAIN, 'b2', 'b2', T.insertCells('down')), [
  'a1 b1 c1',
  'a2 . c2',
  'a3 b2 c3',
  '. b3 .'
])

check('merge', after(PLAIN, 'a1', 'b2', T.mergeSelected), [
  'a1+b1+a2+b2_c2_r2 c1',
  'c2',
  'a3 b3 c3'
])
check('merge next to a high cell', after(HIGH, 'b2', 'b3', T.mergeSelected), [
  'a1_r2 b1 c1',
  'b2+b3_r2 c2',
  'a3 c3'
])
check(
  'empty cells add no line',
  after(['a1 .', '. .'], 'a1', 'a1', T.selectPart('table'), T.mergeSelected),
  ['a1']
)
check('merge each row', after(PLAIN, 'a1', 'b3', T.mergeEach('x')), [
  'a1+b1 c1',
  'a2+b2 c2',
  'a3+b3 c3'
])
check('merge each column', after(PLAIN, 'a1', 'b2', T.mergeEach('y')), [
  'a1+a2_r2 b1+b2_r2 c1',
  'c2',
  'a3 b3 c3'
])
check('unmerge', after(['a_c2_r2 c', 'd', 'e f g'], 'a', 'a', T.unmerge), [
  'a . c',
  '. . d',
  'e f g'
])
check('split in two columns', after(PLAIN, 'b2', 'b2', T.splitCells(2, 1)), [
  'a1 b1_c2 c1',
  'a2 b2 . c2',
  'a3 b3_c2 c3'
])
check('split in three rows', after(PLAIN, 'b2', 'b2', T.splitCells(1, 3)), [
  'a1 b1 c1',
  'a2_r3 b2 c2_r3',
  '.',
  '.',
  'a3 b3 c3'
])
check('split a wide cell uses its lines', after(WIDE, 'a1', 'a1', T.splitCells(2, 1)), [
  'a1 . c1',
  'a2 b2 c2',
  'a3 b3 c3'
])
check(
  'split again and merge back',
  after(PLAIN, 'b2', 'b2', T.splitCells(2, 2), T.selectPart('row'), T.mergeSelected).length,
  3
)

after(PLAIN, 'b2', 'b2', T.splitTable('y'))
check('split the table by row', tables().map(shown), [['a1 b1 c1'], ['a2 b2 c2', 'a3 b3 c3']])
after(HIGH, 'c1', 'c1', T.splitTable('x'))
check('split the table by column', tables().map(shown), [
  ['a1_r2 b1', 'b2', 'a3 b3'],
  ['c1', 'c2', 'c3']
])
check(
  'the first row cannot start a second table',
  (after(PLAIN, 'b1', 'b1'), run(T.splitTable('y'))),
  false
)

check('transpose', after(WIDE, 'a1', 'a1', T.transposeTable), ['a1_r2 a2 a3', 'b2 b3', 'c1 c2 c3'])
check('transpose twice', after(HIGH, 'a1', 'a1', T.transposeTable, T.transposeTable), HIGH)

const sort = (column, isDescending = false, type = 'text', hasHeader = false) =>
  T.sortRows([{ column, isDescending, type }], hasHeader)
check('sort text', after(['n v', 'é 1', 'b 2', 'a 3'], 'n', 'n', sort(0, false, 'text', true)), [
  'n v',
  'a 3',
  'b 2',
  'é 1'
])
check('sort numbers', after(['a 10', 'b 9', 'c 1,200', 'd .'], 'a', 'a', sort(1, true, 'number')), [
  'c 1,200',
  'a 10',
  'b 9',
  'd .'
])
check('a high cell cannot be sorted', (after(HIGH, 'b1', 'b1'), run(sort(0))), false)

check(
  'sum of columns, in the empty row below',
  after(['x y', '1 2', '3 4.5', '. .'], '1', '4.5', T.calculate('sum')),
  ['x y', '1 2', '3 4.5', '4 6.5']
)
check('sum of columns adds a row', after(['1 2', '3 4'], '1', '4', T.calculate('average')), [
  '1 2',
  '3 4',
  '2 3'
])
check('sum of a row', after(['1 2 .', '3 4 .'], '1', '2', T.calculate('max')), ['1 2 2', '3 4 .'])
check(
  'numbers of other countries',
  ['1 234,5 €', '1,234.50', '(12)', '1,200', 'abc'].map((x) => String(T.numberIn(x))),
  ['1234.5', '1234.5', '-12', '1200', 'NaN']
)

check('empty the cells', after(PLAIN, 'a1', 'b2', T.clearCells), ['. . c1', '. . c2', 'a3 b3 c3'])
check('Backspace on whole rows', after(PLAIN, 'a2', 'c2', T.deleteSelectedCells), [
  'a1 b1 c1',
  'a3 b3 c3'
])
check('Backspace on some cells', after(PLAIN, 'a2', 'b2', T.deleteSelectedCells), [
  'a1 b1 c1',
  '. . c2',
  'a3 b3 c3'
])
check('Backspace on the whole table', after(PLAIN, 'a1', 'c3', T.deleteSelectedCells), null)

// One column, with a line for each text.
const column = (texts, ...commands) => {
  const row = (text) => `<tr><td><p>${text}</p></td></tr>`
  editor.commands.setContent(`<table><tbody>${texts.map(row).join('')}</tbody></table>`)
  const last = tables()[0].content.size - tables()[0].lastChild.nodeSize
  editor.commands.setTextSelection(last + 4)
  commands.forEach(run)
  return tables()[0].content.content.map((line) => line.textContent)
}
const total = (...texts) => column([...texts, ''], T.calculate('sum')).at(-1)
check('a title with a year is not in the sum', total('Sales 2026', '10', '20'), '30')
check('thousands with dots are in the sum', total('Total', '1.234.567', '10'), '1234577')
check('a date is not in the sum', total('x', '12/05/2026', '10'), '10')
check('numbers with a unit are in the sum', total('Load', '10 kg', '2,5 kg', '4 m²'), '16.5')
check('amounts are in the sum', total('10 €', 'CHF 1,5', '$2', '(3)', '-1 EUR'), '9.5')

const byDate = (texts, isDayFirst) =>
  column(texts, T.sortRows([{ column: 0, type: 'date', isDescending: false }], false, isDayFirst))
check(
  'dates with the day first',
  byDate(['05/03/2026', '04/06/2026', '13/01/2026', '02/12/2025'], false),
  ['02/12/2025', '13/01/2026', '05/03/2026', '04/06/2026']
)
check('dates with the month first', byDate(['03/05/2026', '06/04/2026', '01/13/2026'], true), [
  '01/13/2026',
  '03/05/2026',
  '06/04/2026'
])
check('as asked, when the dates do not tell', byDate(['01/12/2026', '02/03/2026'], true), [
  '02/03/2026',
  '01/12/2026'
])
check('as asked, the other way', byDate(['02/03/2026', '01/12/2026'], false), [
  '01/12/2026',
  '02/03/2026'
])
check('dates of other forms', byDate(['2026-02-01', '15.01.26', '2026-01-15 08:30'], true), [
  '15.01.26',
  '2026-01-15 08:30',
  '2026-02-01'
])

editor.commands.setContent(
  '<table><tbody><tr><td><p>one</p><p>two</p></td><td><p>b</p></td></tr></tbody></table>'
)
editor.commands.setTextSelection(4)
run(T.tableToText('\t'))
check(
  'to text, the lines of a cell stay apart',
  editor.state.doc.firstChild.textContent,
  'one two\tb'
)

after(PLAIN, 'b2', 'b2', T.tableToText('\t'))
check(
  'to text',
  editor.state.doc.content.content.map((node) => node.textContent),
  ['before', 'a1\tb1\tc1', 'a2\tb2\tc2', 'a3\tb3\tc3', 'after']
)
editor.commands.setContent('<p>a,b</p><p>c</p>')
editor.commands.selectAll()
run(T.textToTable(','))
check('from text', shown(), ['a b', 'c .'])

const borders = (text) => editor.state.doc.nodeAt(cellAt(text)).attrs.borders
after(PLAIN, 'b2', 'b2', T.setBorders('left', '2px solid red'))
check(
  'a line is the same for the two cells next to it',
  [borders('b2'), borders('a2')],
  [{ left: '2px solid red' }, { right: '2px solid red' }]
)
after(PLAIN, 'a1', 'b2', T.setBorders('inside', '1px solid blue'))
check(
  'inside borders',
  [borders('a1'), borders('b2'), borders('c1')],
  [
    { bottom: '1px solid blue', right: '1px solid blue' },
    { top: '1px solid blue', left: '1px solid blue' },
    null
  ]
)

editor.commands.setContent(html(PLAIN, 'data-column-size="50,30,20"'))
pick('a1')
run(T.insertColumns('after'))
check(
  'a new column is as wide as the one next to it',
  tables()[0].attrs.columnSize,
  '33.333,33.333,20,13.333'
)
run(T.deleteColumns)
check('the others keep their share', tables()[0].attrs.columnSize, '50,30,20')
pick('b1')
run(T.setColumnWidth(100, 400))
check('the width of a column', tables()[0].attrs.tableWidth < 100, true)
run(T.setRowAttrs({ height: 40 }))
run(T.setCellAttrs({ backgroundColor: '#ff0000', verticalAlign: 'middle' }))
run(T.setBorders('all', '2px dashed #00ff00'))
const saved = editor.getHTML()
editor.commands.setContent(saved)
check('all of it is saved and read back', editor.getHTML(), saved)
check(
  'and it is there',
  [tables()[0].firstChild.attrs.height, borders('b1').top],
  [40, '2px dashed #00ff00']
)

// As it is in a document that others change with an older version.
const { schema } = editor
const flat = tables()[0]
const grouped = flat.type.create(flat.attrs, [
  schema.nodes.tableRowGroup.create(null, flat.content)
])
editor.view.dispatch(editor.state.tr.insert(0, grouped))
check('rows in a group come out of it', tables()[0].firstChild.type.name, 'tableRow')
check('and the table keeps what it had', tables()[0].attrs.columnSize, flat.attrs.columnSize)

editor.commands.setContent(html(PLAIN))
pick('b2')
run(T.deleteRows)
editor.commands.undo()
check('undo gives it all back', shown(), PLAIN)

// At once, as fast as a computer does it: typed in the last cell, and deleted.
pick('b2')
editor.view.dispatch(editor.state.tr.insertText('x'))
run(T.deleteRows)
editor.commands.undo()
check('an undo of a command keeps what was typed before it', shown()[1].includes('x'), true)

editor.destroy()
rmSync(outDir, { recursive: true, force: true })
if (failures) {
  console.error(`${TAG} FAILED - ${failures} check(s)`)
  process.exit(1)
}
console.log(`${TAG} OK`)
