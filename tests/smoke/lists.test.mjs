/**
 * Gate: lists of a text document, with their sub-lists.
 *
 * Every list command reads the lists as a row of paragraphs with a level, as
 * Word and WPS do, and builds the lists again. The numbers are counted from the
 * document and not by the style sheet. This runs a headless Tiptap editor
 * (happy-dom provides the DOM) and checks what each command does to the levels
 * and to the numbers: levels below the second one used to lose their style and
 * their start, and a new sub-list went on counting from the one before.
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
const TAG = '[lists]'

let failures = 0
const check = (what, got, expected) => {
  const [a, b] = [got, expected].map((value) => JSON.stringify(value))
  if (a === b) return console.log(`${TAG}   ok    ${what}`)
  failures++
  return console.error(`${TAG}   FAIL  ${what}\n          expected ${b}\n          got      ${a}`)
}

const outDir = mkdtempSync(path.join(tmpdir(), 'lists-'))
const compiled = path.join(outDir, 'bundle.mjs')
const folder = './src/renderer/src/extensions/tiptap/CustomListStyleExtension'
const entry = [
  `export { Editor } from '@tiptap/core'`,
  `export { NodeSelection } from '@tiptap/pm/state'`,
  `export { default as StarterKit } from '@tiptap/starter-kit'`,
  `export * from '${folder}/CustomListStyleExtension.ts'`,
  `export * from '${folder}/listLevels.ts'`,
  `export * from '${folder}/listNumbering.ts'`,
  `export * from '${folder}/listStructure.ts'`,
  `export { autoNumbering } from '${folder}/listPreferences.ts'`,
  `export { PreserveParagraph } from './src/renderer/src/extensions/tiptap/CustomHtmlAttributesExtension.ts'`
].join('\n')
const build = spawnSync(
  path.join(repoRoot, 'node_modules', '.bin', 'esbuild'),
  ['--bundle', '--platform=node', '--format=esm', '--log-level=error', `--outfile=${compiled}`],
  { encoding: 'utf-8', cwd: repoRoot, input: entry }
)
if (build.status !== 0) {
  console.error(`${TAG} FAIL: could not compile\n${build.stdout}${build.stderr}`)
  rmSync(outDir, { recursive: true, force: true })
  process.exit(1)
}

const win = new Window({ url: 'http://localhost/' })
globalThis.window = win
for (const key of ['document', 'navigator', 'Node', 'HTMLElement', 'CSS', 'localStorage']) {
  Object.defineProperty(globalThis, key, { value: win[key], configurable: true, writable: true })
}
globalThis.requestAnimationFrame ??= (cb) => setTimeout(cb, 0)
globalThis.cancelAnimationFrame ??= (id) => clearTimeout(id)
globalThis.getComputedStyle ??= win.getComputedStyle.bind(win)

const m = await import(`file://${compiled}`)

const element = win.document.createElement('div')
win.document.body.appendChild(element)
const editor = new m.Editor({
  element,
  extensions: [
    m.StarterKit.configure({
      bulletList: false,
      orderedList: false,
      listItem: false,
      listKeymap: false,
      paragraph: false,
      trailingNode: false,
      undoRedo: { newGroupDelay: 1 }
    }),
    m.PreserveParagraph,
    m.CustomBulletList,
    m.CustomOrderedList,
    m.CustomListItem,
    m.CustomTaskList,
    m.CustomTaskItem,
    m.ListCommands
  ]
})

/** `ol: A > ol: a1, a2; B` as HTML, from [text, children] pairs. */
const html = (tag, items) =>
  `<${tag}>${items
    .map((item) => {
      const [text, ...inner] = [item].flat()
      return `<li><p>${text}</p>${inner.join('')}</li>`
    })
    .join('')}</${tag}>`
const ol = (...items) => html('ol', items)
const ul = (...items) => html('ul', items)

/** The document as lines: the level, the number, the text. */
const lines = () => {
  const { doc } = editor.state
  const items = m.numberItems(doc)
  const out = []
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true
    const owner = items.filter((i) => i.pos < pos && pos < i.pos + i.item.nodeSize).at(-1)
    if (!owner) out.push(node.textContent)
    else {
      const isNumbered = owner.pos + 1 === pos
      out.push(`${'  '.repeat(owner.level)}${isNumbered ? owner.label : '|'} ${node.textContent}`)
    }
    return false
  })
  return out
}
const at = (text) => {
  let found = -1
  editor.state.doc.descendants((node, pos) => {
    if (node.isTextblock && node.textContent === text && found < 0) found = pos + 1
  })
  if (found < 0) throw new Error(`no text ${text}`)
  return found
}
const set = (content, text, last = text) => {
  editor.commands.setContent(content)
  select(text, last)
}
const select = (text, last = text) =>
  editor.commands.setTextSelection(
    text === last ? at(text) : { from: at(text), to: at(last) + last.length }
  )
const cursorText = () => editor.state.selection.$from.parent.textContent
const press = (key, options = {}) => {
  const event = new win.KeyboardEvent('keydown', {
    key,
    bubbles: true,
    cancelable: true,
    ...options
  })
  return editor.view.someProp('handleKeyDown', (handle) => handle(editor.view, event)) === true
}
const type = (text) => {
  for (const letter of text) {
    const { from, to } = editor.state.selection
    const isHandled = editor.view.someProp('handleTextInput', (handle) =>
      handle(editor.view, from, to, letter)
    )
    if (!isHandled) editor.view.dispatch(editor.state.tr.insertText(letter, from, to))
  }
}

const DEEP = ol(['A', ol(['a1', ol('x', 'y')], 'a2')], 'B')

// ── Numbers ─────────────────────────────────────────────────────────────────
set(DEEP, 'A')
check('each level has its own format', lines(), [
  '1. A',
  '  a) a1',
  '    i. x',
  '    ii. y',
  '  b) a2',
  '2. B'
])
set(ol(['A', ol('a1', 'a2')], ['B', ol('b1')]), 'b1')
check('a sub-list starts again under the next item', lines().at(-1), '  a) b1')
editor.commands.continueListNumber()
check('continue: the sub-list goes on from the one before', lines().at(-1), '  c) b1')
editor.commands.setListNumber(1)
check('restart: it starts again', lines().at(-1), '  a) b1')
editor.commands.setListNumber(5)
check('start from 5 in a sub-list', lines().at(-1), '  e) b1')
set(DEEP, 'y')
editor.commands.setListNumber(9)
check('start from 9 half way, three levels down', lines()[3], '    ix. y')
editor.commands.continueListNumber()
check('continue takes the number away', lines()[3], '    ii. y')
set(ol('A', 'B', 'C', 'D'), 'C')
editor.commands.setListNumber(1)
check('restart half way: the next ones count on', lines(), ['1. A', '2. B', '1. C', '2. D'])
select('D')
editor.commands.setTextSelection(at('D') + 1)
press('Enter')
type('E')
check('the item after a restart does not restart too', lines().at(-1), '3. E')
set(`${ol('A', 'B')}<p>text</p>${ol('C')}`, 'C')
check('another list starts from 1', lines().at(-1), '1. C')
editor.commands.continueListNumber()
check('continue from the list before', lines().at(-1), '3. C')
select('A')
editor.commands.setListNumber(4)
check('what continues follows a change of the first list', lines(), [
  '4. A',
  '5. B',
  'text',
  '6. C'
])

// ── Levels ──────────────────────────────────────────────────────────────────
set(DEEP, 'a1')
editor.commands.indent()
check('indent moves the selected item only', lines(), [
  '1. A',
  '    i. a1',
  '    ii. x',
  '    iii. y',
  '  a) a2',
  '2. B'
])
check('the cursor stays in its text', cursorText(), 'a1')
editor.commands.outdent()
check('outdent takes it back', lines()[1], '  a) a1')
set(DEEP, 'A')
check('Tab works on the first item', [press('Tab'), lines()[0]], [true, '  a) A'])
press('Tab', { shiftKey: true })
check('Shift+Tab takes it back', lines(), [
  '1. A',
  '  a) a1',
  '    i. x',
  '    ii. y',
  '  b) a2',
  '2. B'
])
press('Tab', { shiftKey: true })
check('Shift+Tab stays in the list at the first level', lines()[0], '1. A')
set(ol('A', 'B', 'C', 'D'), 'B', 'C')
await new Promise((resolve) => setTimeout(resolve, 5))
editor.commands.indent()
await new Promise((resolve) => setTimeout(resolve, 5))
editor.commands.indent()
check('several items, two levels at once', lines(), ['1. A', '    i. B', '    ii. C', '2. D'])
editor.commands.undo()
check('undo', lines()[1], '  a) B')
set(ol('A', 'B'), 'B')
editor.commands.setListLevel(8)
check('change list level goes down to level 9', lines()[1], '                i. B')
editor.commands.indent()
check('there is no level 10', lines()[1], '                i. B')
editor.commands.setListLevel(0)
check('and back to level 1', lines(), ['1. A', '2. B'])

// ── Kinds ───────────────────────────────────────────────────────────────────
set(DEEP, 'x')
editor.commands.toggleBulletList()
check('a sub-sub-list becomes bullets, the others stay', lines(), [
  '1. A',
  '  a) a1',
  '    ◆ x',
  '    ◆ y',
  '  b) a2',
  '2. B'
])
set(ol('A', 'B', 'C'), 'B', 'B')
editor.commands.setTextSelection({ from: at('B'), to: at('B') + 1 })
editor.commands.toggleBulletList()
check('one selected item: the numbers go on after it', lines(), ['1. A', '● B', '2. C'])
editor.commands.toggleOrderedList()
check('and it joins its list again', lines(), ['1. A', '2. B', '3. C'])
editor.commands.toggleOrderedList()
check('off: the text leaves the list, the rest goes on', lines(), ['1. A', 'B', '2. C'])
editor.commands.toggleOrderedList()
check('on again', lines(), ['1. A', '2. B', '3. C'])
set(DEEP, 'a1')
editor.commands.toggleOrderedList()
check('off in a sub-list: the text stays under its item', lines().slice(0, 4), [
  '1. A',
  '| a1',
  '    i. x',
  '    ii. y'
])
set('<p>one</p><p>two</p><p>three</p>', 'one', 'two')
editor.commands.toggleTaskList()
editor.commands.setTextSelection(at('two'))
press('Tab')
check('a checklist has sub-items', editor.state.doc.firstChild.childCount, 1)
set('<p>one</p><table></table><p>two</p>', 'one', 'two')
editor.commands.toggleBulletList()
check('several paragraphs', lines(), ['● one', '● two'])

// ── Styles ──────────────────────────────────────────────────────────────────
const style = (format, text) => (level, current) => ({
  ...current,
  format,
  text: m.ownNumber(text, level)
})
set(ol(['A', ol('a1')], ['B', ol('b1')]), 'b1')
editor.commands.setListStyle('orderedList', style('upper-roman', '(%)'))
check('a style is for the whole level', lines(), ['1. A', '  (I) a1', '2. B', '  (I) b1'])
const levelsOf = (id) => m.TEMPLATES.find((template) => template.id === id).levels
editor.commands.setListLevels('orderedList', levelsOf('path'))
check('1.1.: the number has those of the levels above', lines(), [
  '1. A',
  '  1.1. a1',
  '2. B',
  '  2.1. b1'
])
select('B')
editor.commands.setListNumber(7)
check('and follows them', lines().at(-1), '  7.1. b1')
set(ul(['A', ol('a1')]), 'a1')
editor.commands.setListLevels('orderedList', levelsOf('path-steps'))
check('a multilevel list changes all its levels', lines(), ['1. A', '  1.1. a1'])
set(`${ol('A')}<p>new</p>`, 'new')
editor.commands.setListStyle('orderedList', style('upper-alpha', '%.'))
check('text with another style is a list of its own', lines(), ['1. A', 'A. new'])
check(
  'AA comes after Z, then BB',
  [m.formatNumber(27, 'upper-alpha'), m.formatNumber(28, 'lower-alpha')],
  ['AA', 'bb']
)
check(
  'other formats',
  ['circled', 'ideographic', 'lower-roman', 'decimal-leading-zero'].map((f) =>
    m.formatNumber(14, f)
  ),
  ['⑭', '十四', 'xiv', '14']
)

// ── Keys ────────────────────────────────────────────────────────────────────
set(ol(['A', ol('a1', 'a2')], 'B'), 'a2')
editor.commands.setTextSelection(at('a2') + 2)
press('Enter')
press('Enter')
type('new')
check('Enter twice in a sub-list: one level up', lines(), [
  '1. A',
  '  a) a1',
  '  b) a2',
  '2. new',
  '3. B'
])
set(ol('A', 'B', 'C'), 'B')
press('Backspace')
check('Backspace takes the number, the text stays', lines(), ['1. A', '| B', '2. C'])
press('Backspace')
check('Backspace again joins the text', [lines(), cursorText()], [['1. AB', '2. C'], 'AB'])
set(ol('A', 'B'), 'A')
press('Backspace')
check('Backspace in the first item leaves the list', lines(), ['A', '1. B'])
set(ol(['A', ol('a1')], 'B'), 'A')
editor.commands.setTextSelection(at('A') + 1)
press('Delete')
check('Delete at the end takes the next item', lines(), ['1. Aa1', '2. B'])
set(ol('A'), 'A')
editor.commands.setTextSelection(at('A') + 1)
press('Enter')
press('Enter')
check('Enter in the last empty item leaves the list', lines(), ['1. A', ''])

// ── Typing ──────────────────────────────────────────────────────────────────
for (const [typed, expected] of [
  ['1. x', '1. x'],
  ['a) x', 'a) x'],
  ['I. x', 'I. x'],
  ['3) x', '3) x'],
  ['- x', '● x']
]) {
  editor.commands.setContent('<p></p>')
  editor.commands.setTextSelection(1)
  type(typed)
  check(`typing "${typed}" makes a list`, lines()[0], expected)
}
m.autoNumbering.set(false)
editor.commands.setContent('<p></p>')
type('1. x')
check('not when it is switched off', lines()[0], '1. x')
check('not when it is switched off: no list', editor.state.doc.firstChild.type.name, 'paragraph')
m.autoNumbering.set(true)

// ── Other text ──────────────────────────────────────────────────────────────
set('<p style="color: red">text</p>', 'text')
editor.commands.indent()
editor.commands.indent()
check(
  'indent moves text in no list',
  editor.state.doc.firstChild.attrs.style,
  'color: red; margin-left: 42pt'
)
editor.commands.outdent()
editor.commands.outdent()
check('and back', editor.getHTML().includes('margin'), false)

// ── Files ───────────────────────────────────────────────────────────────────
const again = () => {
  const before = lines()
  const saved = editor.getHTML()
  editor.commands.setContent(saved)
  return [lines(), before, editor.getHTML() === saved]
}
set(ol(['A', ol('a1', 'a2')], ['B', ol('b1')]), 'b1')
editor.commands.setListLevels('orderedList', levelsOf('roman-path'))
editor.commands.continueListNumber()
select('a2')
editor.commands.setListNumber(8)
let [after, before, isSame] = again()
check('a list is the same after saving', [after, isSame], [before, true])
check('with its numbers', after, [
  'I. A',
  '  I.I. a1',
  '  I.VIII. a2',
  '2'.replace('2', 'II.') + ' B',
  '  II.IX. b1'
])
set(ul(['A', ul('b')]), 'b')
editor.commands.setListStyle('bulletList', (_level, current) => ({ ...current, text: '➢' }))
;[after, before, isSame] = again()
check('and bullets', [after, isSame], [['● A', '  ➢ b'], true])
set('<p>t</p>', 't')
editor.commands.toggleTaskList()
again()
check('a checklist is still one', editor.state.doc.firstChild.type.name, 'taskList')

const OLD =
  '<ol data-list-preset="default" data-list-continue="true" style="list-style-type:decimal" start="3">' +
  '<li><p>A</p><ol data-list-continue="true" start="4" style="list-style-type:upper-alpha"><li><p>a</p></li></ol></li></ol>'
set(OLD, 'a')
check('a list of an older version', lines(), ['3. A', '  A. a'])
set('<ol data-list-preset="legal"><li><p>A</p><ol><li><p>a</p></li></ol></li></ol>', 'a')
check('the old legal list', lines(), ['1. A', '  1.1 a'])
set(
  `<ol data-list-levels='[{"number":{"format":"url","text":"%1.","font":{"color":"red;background:url(x)"}}}]'><li><p>A</p></li></ol>`,
  'A'
)
check('a level nobody can trust is not used', editor.state.doc.firstChild.attrs.levels, [
  { number: { text: '%1.', font: {} } }
])

set(`${ol('A', 'B')}<p>t</p>${ol(['C', ol('c')])}`, 'C')
editor.commands.continueListNumber()
select('c')
editor.commands.setListStyle('orderedList', style('lower-alpha', '%.'))
const plain = m.withPlainNumbers(editor.state.doc)
check(
  'for other programs, a list says its start and its format',
  [plain.child(2).attrs.start, plain.child(2).firstChild.child(1).attrs.styleType],
  [3, 'lower-alpha']
)

// A long list must stay quick to type in.
editor.commands.setContent(ol(...Array.from({ length: 3000 }, (_v, i) => `item ${i}`)))
const started = performance.now()
for (let i = 0; i < 20; i += 1) m.numberItems(editor.state.tr.insertText('x', 4 + i).doc)
const each = (performance.now() - started) / 20
check(`3000 items are counted in less than 30 ms (${each.toFixed(1)})`, each < 30, true)

editor.destroy()
rmSync(outDir, { recursive: true, force: true })
await win.happyDOM.close()
if (failures) {
  console.error(`${TAG} ${failures} FAILED`)
  process.exit(1)
}
console.log(`${TAG} all passed`)
process.exit(0)
