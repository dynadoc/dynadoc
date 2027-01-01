/**
 * Gate: tables that calculate.
 *
 * The names of the tables used to be given by their order, so each new table changed what
 * the formulas of the others were about, and a row counter that never went back to zero
 * put the cells of the second table under wrong names. Each key also read the whole
 * document. This runs headless editors for two files of a document, once with the undo of
 * a shared text and once with the one of the editor.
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
const TAG = '[table-sheets]'

let failures = 0
const hasOwnHistory = process.env.TABLE_SHEETS_HISTORY === 'editor'
const check = (what, got, expected) => {
  const [a, b] = [got, expected].map((value) => JSON.stringify(value))
  if (a === b) return console.log(`${TAG}   ok    ${what}`)
  failures++
  return console.error(`${TAG}   FAIL  ${what}\n          expected ${b}\n          got      ${a}`)
}

const outDir = mkdtempSync(path.join(tmpdir(), 'table-sheets-'))
const compiled = path.join(outDir, 'bundle.mjs')
const extensions = './src/renderer/src/extensions/tiptap'
const entry = [
  `export { Editor } from '@tiptap/core'`,
  `export { default as StarterKit } from '@tiptap/starter-kit'`,
  `export { default as Collaboration } from '@tiptap/extension-collaboration'`,
  `export { CellSelection } from '@tiptap/pm/tables'`,
  `export { get } from 'svelte/store'`,
  `export * as Y from 'yjs'`,
  `export { yUndoPluginKey } from '@tiptap/y-tiptap'`,
  `export { closeHistory } from '@tiptap/pm/history'`,
  `export * from '${extensions}/CustomTableExtension/tableNodes.ts'`,
  `export * from '${extensions}/CustomTableExtension/tableCommands.ts'`,
  `export * from '${extensions}/CustomExcelTableExtension/CustomExcelTableExtension.ts'`,
  `export * from '${extensions}/CustomExcelTableExtension/SheetEditor.ts'`,
  `export * from '${extensions}/CustomExcelTableExtension/utils/sheetFormula.ts'`,
  `export * from '${extensions}/CustomExcelTableExtension/utils/chartTableBridge.ts'`,
  `export * from '${extensions}/CustomExcelTableExtension/utils/sheetWindow.ts'`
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
  'CustomEvent',
  'getComputedStyle',
  'innerHeight',
  'getSelection'
]) {
  const value = name === 'window' ? window : window[name]
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true })
}
globalThis.requestAnimationFrame = (run) => setTimeout(run, 0)
globalThis.cancelAnimationFrame = clearTimeout

const {
  Editor,
  StarterKit,
  Collaboration,
  Y,
  yUndoPluginKey,
  closeHistory,
  get,
  tableNodes,
  insertRows,
  insertColumns,
  deleteRows,
  deleteWholeTable,
  sortRows,
  transposeTable,
  writeCell,
  CustomExcelTableExtension,
  sheetEditorOf,
  _$_activeCell,
  followMove,
  isWaiting,
  getTableDataFromEditor,
  gridOf,
  editsOf
} = await import(compiled)

const editors = []
/** After it, the next change is another step to undo. */
const pause = async (time = 250) => {
  await new Promise((done) => setTimeout(done, time))
  for (const { state, view } of editors) {
    if (hasOwnHistory) view.dispatch(closeHistory(state.tr))
    else yUndoPluginKey.getState(state).undoManager.stopCapturing()
  }
}

/* ---- A document of two files, with its variables ---- */

const files = {}
const variables = new Map([['v-rate', { name: 'rate', value: '0.5' }]])
const listeners = new Set()
const setVariable = (id, change) => {
  variables.set(id, { ...variables.get(id), ...change })
  for (const listen of listeners) listen(id, variables.get(id).value)
}
let made = 0
let reads = 0
const hostOf = (editorId) => ({
  id: 'document',
  file: `/doc/${editorId}`,
  folder: '/doc',
  readFile: async (file) => {
    reads++
    if (!(file in files)) throw new Error('ENOENT')
    return files[file]
  },
  isReady: () => true,
  variable: (name) => {
    const found = [...variables].find(([id, one]) => id === name || one.name === name)
    return found ? { id: found[0], name: found[1].name, value: found[1].value } : null
  },
  onVariable: (listen) => {
    listeners.add(listen)
    return () => listeners.delete(listen)
  },
  saveCell: (id, name, cell, value) => {
    const key = id ?? `v-${++made}`
    setVariable(key, { name: name ?? variables.get(key)?.name ?? cell, value, cell })
    return key
  }
})

const open = (file, content) => {
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: [
      StarterKit.configure(hasOwnHistory ? {} : { undoRedo: false }),
      ...tableNodes(),
      CustomExcelTableExtension.configure({ editorId: file, hostOf }),
      Collaboration.configure({ document: new Y.Doc() })
    ]
  })
  editor.commands.setContent(content)
  editors.push(editor)
  return editor
}
const table = (rows, name = '') =>
  `<table${name ? ` data-excel-table-sheet="${name}"` : ''}>${rows
    .map((row) => `<tr>${row.split('|').map(cellOf).join('')}</tr>`)
    .join('')}</table>`
const cellOf = (text) =>
  text.startsWith('=')
    ? `<td data-excel-table-raw="${text.replace(/"/g, '&quot;')}"><p></p></td>`
    : `<td><p>${text}</p></td>`

const tables = (editor) => {
  const list = []
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name === 'table') list.push({ node, pos })
  })
  return list
}
const cellsOf = (editor, index = 0) => {
  const { node, pos } = tables(editor)[index]
  const cells = []
  node.forEach((row, at) => {
    const line = []
    row.forEach((cell, inside) => line.push({ cell, pos: pos + 2 + at + inside }))
    cells.push(line)
  })
  return cells
}
const show = (editor, index = 0) =>
  cellsOf(editor, index).map((row) => row.map(({ cell }) => cell.textContent).join('|'))
const formula = (editor, index, x, y) =>
  cellsOf(editor, index)[y][x].cell.attrs['data-excel-table-raw']
const nameOf = (editor, index) => tables(editor)[index].node.attrs['data-excel-table-sheet']
const posOf = (editor, index, x, y) => cellsOf(editor, index)[y][x].pos
const goTo = (editor, index, x, y) =>
  editor.commands.setTextSelection(posOf(editor, index, x, y) + 2)
const write = (editor, index, x, y, text) => {
  const { tr } = editor.state
  writeCell(tr, posOf(editor, index, x, y), text)
  editor.view.dispatch(tr)
}
const run = (editor, command) => command(editor.state, editor.view.dispatch)

/* ---- Formulas as texts ---- */

const all = () => true
const move = (x, y) => ({ x, y, isTurned: false })
check(
  'a range gets longer with a row in it, and a text stays a text',
  followMove('=SUM(B1:B3)&"B2"&LOG10($B$2)', move([0, 1], [0, 2, 3]), null, all),
  '=SUM(B1:B4)&"B2"&LOG10($B$3)'
)
check(
  'a range gets shorter, and a cell that is gone is an error',
  followMove('=SUM(B1:B3)+B3', move([0, 1], [0, 1, null]), null, all),
  '=SUM(B1:B2)+#REF!'
)
check('a formula waits after a sign', [isWaiting('=SUM(', 5), isWaiting('=A1', 3)], [true, false])

/* ---- One file ---- */

const main = open(
  'main.html',
  `<p>x</p>${table(['a|2|=B1*10', 'b|3|=B2*10', 'sum|=SUM(B1:B2)|=SUM(ABOVE)'], 'Table1')}<p>y</p>${table(
    ['5|=Table1!B3', '=[parts/one.html]Table1!A1|={rate}*4'],
    'Table2'
  )}<p>z</p>${table(['plain|=1+1'])}<p>end</p>`
)
files['/doc/parts/one.html'] = table(['7'], 'Table1')
await pause()
check('formulas are calculated', show(main), ['a|2|20', 'b|3|30', 'sum|5|50'])
check('also about another table, a file on the disk and a variable', show(main, 1), ['5|5', '7|2'])

write(main, 0, 1, 0, '4')
await pause()
check(
  'what depends on a cell follows it',
  [show(main), show(main, 1)[0]],
  [['a|4|40', 'b|3|30', 'sum|7|70'], '5|7']
)
main.commands.undo()
await pause()
check(
  'one undo takes back the change and what followed',
  [show(main), show(main, 1)[0]],
  [['a|2|20', 'b|3|30', 'sum|5|50'], '5|5']
)
main.commands.redo()
await pause()
check('and one redo gives it again', show(main)[2], 'sum|7|70')
main.commands.undo()
await pause()

goTo(main, 0, 1, 1)
run(main, insertRows('before'))
await pause()
check(
  'a row in a range',
  [formula(main, 0, 1, 3), formula(main, 0, 2, 2), show(main)],
  ['=SUM(B1:B3)', '=B3*10', ['a|2|20', '||', 'b|3|30', 'sum|5|50']]
)
check('a formula of another table follows', formula(main, 1, 1, 0), '=Table1!B4')
goTo(main, 0, 0, 0)
run(main, insertColumns('before'))
check('a column before', formula(main, 0, 2, 3), '=SUM(C1:C3)')
await pause()
main.commands.undo()
await pause()
goTo(main, 0, 1, 3)
run(main, deleteRows)
await pause()
check('a deleted row leaves an error', show(main, 1)[0], '5|#REF!')
main.commands.undo()
await pause()
check('that goes with an undo', [show(main, 1)[0], formula(main, 1, 1, 0)], ['5|5', '=Table1!B4'])

goTo(main, 0, 0, 0)
run(main, sortRows([{ column: 1, type: 'number', isDescending: true }], false))
await pause()
check('sorted rows calculate with their own cells', show(main).slice(0, 3), [
  'sum|#CYCLE!|#REF!',
  'b|3|30',
  'a|2|20'
])
main.commands.undo()
await pause()
check('an undo of that puts back each text', show(main), ['a|2|20', '||', 'b|3|30', 'sum|5|50'])

/* ---- What is typed ---- */

goTo(main, 1, 0, 0)
main.commands.insertContent('=B1*3')
check('it is a text while it is typed', get(_$_activeCell)?.input.includes('=B1*3'), true)
write(main, 1, 0, 0, '=B1*3')
goTo(main, 1, 0, 0)
await pause()
check('and nothing is calculated before the end', show(main, 1)[0], '=B1*3|5')
goTo(main, 1, 1, 1)
await pause(50)
check(
  'it is a formula once the cursor leaves',
  [show(main, 1)[0], formula(main, 1, 0, 0)],
  ['15|5', '=B1*3']
)
check(
  'the formula bar shows a formula with the names of variables',
  get(_$_activeCell).input,
  '={rate}*4'
)
write(main, 1, 0, 0, '9')
await pause()
check(
  'a value in its place ends a formula',
  [show(main, 1)[0], formula(main, 1, 0, 0)],
  ['9|5', null]
)
write(main, 1, 0, 0, '=> a note')
await pause()
check('an arrow is not a formula', show(main, 1)[0], '=> a note|5')
check('a table that was not asked to does not calculate', show(main, 2), ['plain|'])

/* ---- Variables ---- */

setVariable('v-rate', { value: '2' })
await pause(50)
check('a variable that changes', show(main, 1)[1], '7|8')
const sheets = sheetEditorOf(main.view)
goTo(main, 0, 1, 3)
check('a cell gets a name', sheets.nameCell(posOf(main, 0, 1, 3), 'total'), true)
check('that is not for two', sheets.nameCell(posOf(main, 0, 1, 0), 'rate'), false)
write(main, 0, 1, 0, '10')
await pause()
const total = () => [...variables.values()].find(({ name }) => name === 'total')
check('its variable has the value of the cell', [total().value, total().cell], ['13', 'Table1!B4'])
await sheets.commit(posOf(main, 1, 1, 1), '={total}+1')
check('and a formula can call it', show(main, 1)[1], '7|14')

/* ---- Names of tables ---- */

const copy = main.state.doc.nodeAt(tables(main)[0].pos)
main.commands.insertContentAt(0, copy.toJSON())
await pause()
check(
  'a copy gets its own name, and the first one keeps its own',
  [0, 1, 2].map((i) => nameOf(main, i)),
  ['Table3', 'Table1', 'Table2']
)
check(
  'two cells are not one variable',
  cellsOf(main, 0)[3][1].cell.attrs['data-excel-table-var'],
  null
)
write(main, 0, 1, 0, '100')
await pause()
check(
  'they are calculated apart',
  [show(main, 0)[3], show(main, 1)[3]],
  ['sum|103|1030', 'sum|13|130']
)
check('a name', sheets.renameTable(tables(main)[1].pos, 'My costs'), true)
await pause()
check(
  'formulas have the new name',
  [formula(main, 2, 1, 0), show(main, 2)[0]],
  ["='My costs'!B4", '=> a note|13']
)
check(
  'a name of another one, or that is a cell',
  [
    sheets.renameTable(tables(main)[1].pos, 'table2'),
    sheets.renameTable(tables(main)[1].pos, 'B2')
  ],
  [false, false]
)

goTo(main, 0, 0, 0)
run(main, deleteWholeTable)
await pause()
goTo(main, 0, 0, 0)
run(main, deleteWholeTable)
await pause()
check('a table that is gone', [show(main, 0)[0], total().value], ['=> a note|#REF!', '#REF!'])
main.commands.undo()
await pause()
check('and back', [show(main, 1)[0], total().value], ['=> a note|13', '13'])

goTo(main, 0, 0, 0)
run(main, transposeTable)
await pause()
check(
  'rows as columns',
  [show(main), formula(main, 0, 3, 1)],
  [['a||b|sum', '10||3|13', '100||30|130'], '=SUM(A2:C2)']
)
main.commands.undo()
await pause()

check(
  'charts get numbers',
  getTableDataFromEditor(main, 'My costs', { sr: 0, sc: 0, er: 1, ec: 1 }),
  [
    ['a', 10],
    ['', '']
  ]
)

/* ---- Another file of the document ---- */

const part = open('parts/one.html', `${table(['7|1'], 'Table1')}<p>p</p>`)
await pause()
write(part, 0, 0, 0, '70')
await pause()
check('a file that is open gives what is typed', show(main, 1)[1], '70|14')
goTo(part, 0, 0, 0)
run(part, insertRows('before'))
await pause()
check(
  'its rows are followed',
  [formula(main, 1, 0, 1), show(main, 1)[1]],
  ['=[parts/one.html]Table1!A2', '70|14']
)
await sheetEditorOf(part.view).commit(posOf(part, 0, 1, 0), "=[main.html]'My costs'!B1")
check('a wrong name is an error', show(part)[0], '|#ERROR!')
await sheetEditorOf(part.view).commit(posOf(part, 0, 1, 0), "='[main.html]My costs'!B1*2")
check('and back again, with a name in quotes', show(part)[0], '|20')
part.destroy()
write(main, 0, 1, 0, '11')
await pause()
check('it closes', show(main, 1)[1], '70|15')

/* ---- Many tables ---- */

const count = 300
const many = open(
  'many.html',
  Array.from({ length: count }, (_, i) =>
    table(
      [
        ...Array.from({ length: 9 }, (__, y) => `row|${y}|2|=B${y + 1}*C${y + 1}`),
        `sum|=SUM(ABOVE)|${i ? `=Table${i}!C10+1` : '1'}|=SUM(ABOVE)`
      ],
      `Table${i + 1}`
    )
  ).join('<p>-</p>')
)
for (let i = 0; i < 100 && show(many, count - 1)[9] !== `sum|36|${count}|72`; i++) await pause(200)
check(`${count} tables, each about the one before`, show(many, count - 1)[9], `sum|36|${count}|72`)
goTo(many, 150, 1, 4)
for (let i = 0; i < 20; i++) many.commands.insertContent('1')
check('a key does not calculate', show(many, 150)[4].endsWith('|8'), true)
await pause()
check('the pause after it does', show(many, 150)[4].endsWith('|8'), false)
check('each table keeps its name', nameOf(many, 150), 'Table151')
const start = performance.now()
await sheetEditorOf(many.view).commit(posOf(many, 0, 2, 9), '=B10')
const chain = performance.now() - start
check(
  `one change goes through all the tables (${Math.round(chain)} ms)`,
  show(many, count - 1)[9],
  `sum|36|${count + 35}|72`
)

/* ---- The spreadsheet window ---- */

const book = open(
  'window.html',
  `${table(['a|1|=SUM(LEFT)', 'b|2|={rate}'], 'Costs')}<p>-</p>${table(['c|=Costs!C1*2'], 'Other')}`
)
await pause(400)
const bookSheets = sheetEditorOf(book.view)
const given = gridOf(bookSheets.tables(), 'Other')
check(
  'formulas are as a spreadsheet knows them, and the others are values',
  [given[0].data[0][2].f, given[0].data[1][2].f ?? null, given[1].id],
  ['=SUM(A1:B1)', null, 'sheet-1']
)
const rate = show(book)[1].split('|')[2]
const changedGrid = structuredClone(given)
changedGrid[0].data[0][1] = { v: 10, m: '10' }
changedGrid[0].data[3][0] = { v: 'new' }
changedGrid[0].data[0][3] = { f: '=B1*3', v: 30, m: '30' }
changedGrid[1].name = 'Second'
const edits = editsOf(given, changedGrid)
check(
  'only what was changed there comes back',
  edits.map(({ cells }) => cells.length),
  [3, 0]
)
await pause()
bookSheets.apply(edits)
await pause(400)
check('a table grows for what was added', show(book), [
  'a|10|10|30',
  `b|2|${rate}|`,
  '|||',
  'new|||'
])
check('a new cell has no formula', formula(book, 0, 2, 2), null)
check('the tables about it follow', show(book, 1), ['c|20'])
check('a sheet with another name', nameOf(book, 1), 'Second')
book.commands.undo()
await pause(400)
check('all of it is undone', show(book), ['a|1|1', `b|2|${rate}`])
check('the results too', show(book, 1), ['c|2'])
goTo(book, 0, 0, 0)
check('a formula is tried without being written', await bookSheets.preview('=B1+B2'), '3')

check('no file is read twice for nothing', reads < 5, true)
for (const editor of [main, many, book]) editor.destroy()
rmSync(outDir, { recursive: true, force: true })
if (failures) {
  console.error(`${TAG} FAILED - ${failures} check(s)`)
  process.exit(1)
}
console.log(`${TAG} OK`)
if (hasOwnHistory) process.exit(0)
console.log(`${TAG} again, with the undo of the editor`)
const env = { ...process.env, TABLE_SHEETS_HISTORY: 'editor' }
process.exit(spawnSync(process.execPath, [process.argv[1]], { stdio: 'inherit', env }).status ?? 1)
