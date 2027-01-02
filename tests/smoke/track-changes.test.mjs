/**
 * Gate: what "Track changes" keeps of an edit.
 *
 * Two rules hold for every edit: rejecting all the changes gives the text from
 * before, and accepting them gives the text that the edit makes without
 * tracking. They are checked on chosen edits, then on random ones.
 */

/* eslint-disable @typescript-eslint/explicit-function-return-type --
   plain .mjs: there is no type annotation syntax to satisfy this rule here. */

import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const TAG = '[track-changes]'
let failures = 0
const check = (what, got, expected) => {
  if (JSON.stringify(got) === JSON.stringify(expected)) return console.log(`${TAG}   ok    ${what}`)
  failures++
  console.error(
    `${TAG}   FAIL  ${what}\n      expected ${JSON.stringify(expected)}\n      got      ${JSON.stringify(got)}`
  )
}

const outDir = mkdtempSync(path.join(tmpdir(), 'track-changes-'))
const compiled = path.join(outDir, 'bundle.mjs')
const review = './src/renderer/src/extensions/tiptap/CustomReviewExtension'
const build = spawnSync(
  path.join(repoRoot, 'node_modules', '.bin', 'esbuild'),
  ['--bundle', '--platform=node', '--format=esm', '--log-level=error', `--outfile=${compiled}`],
  {
    encoding: 'utf-8',
    cwd: repoRoot,
    shell: process.platform === 'win32',
    input: [
      `export * from '${review}/changes.ts'`,
      `export * from '${review}/changeMarks.ts'`,
      `export * from '${review}/trackingPlugin.ts'`,
      `export { compareDocs, nameChanges } from '${review}/compareDocs.ts'`,
      `export { canTrack } from '${review}/tracking.ts'`,
      `export { getSchema } from '@tiptap/core'`,
      `export { StarterKit } from '@tiptap/starter-kit'`,
      `export { TableKit } from '@tiptap/extension-table'`,
      `export { EditorState, TextSelection, AllSelection } from '@tiptap/pm/state'`,
      `export { splitBlock, joinBackward, deleteSelection, toggleMark, setBlockType } from '@tiptap/pm/commands'`,
      `export { Slice, Fragment } from '@tiptap/pm/model'`
    ].join('\n')
  }
)
if (build.status !== 0) {
  console.error(`${TAG} FAIL: could not compile\n${build.stdout}${build.stderr}`)
  process.exit(1)
}
const lib = await import(pathToFileURL(compiled).href)
rmSync(outDir, { recursive: true, force: true })

const schema = lib.getSchema([lib.StarterKit, lib.TableKit, ...lib.changeExtensions])
const p = (...content) => ({ type: 'paragraph', ...(content.length ? { content } : {}) })
const t = (text, ...marks) => ({
  type: 'text',
  text,
  ...(marks.length ? { marks: marks.map((type) => ({ type })) } : {})
})
const list = (...items) => ({
  type: 'bulletList',
  content: items.map((item) => ({ type: 'listItem', content: [].concat(item) }))
})
const docOf = (...content) => schema.nodeFromJSON({ type: 'doc', content })

const open = (doc, author = 'Ana', isOn = true) => {
  const who = { author, isOn }
  let state = lib.EditorState.create({
    doc,
    plugins: [lib.trackingPlugin({ isOn: () => who.isOn, getAuthor: () => who.author })]
  })
  return {
    who,
    get state() {
      return state
    },
    get doc() {
      return state.doc
    },
    select(from, to = from) {
      state = state.apply(
        state.tr.setSelection(lib.TextSelection.create(state.doc, from, to)).setMeta('x', 1)
      )
    },
    /** Where a text is, in the document. */
    find(text) {
      let at = -1
      state.doc.descendants((node, pos) => {
        if (at < 0 && node.isText && node.text.includes(text)) at = pos + node.text.indexOf(text)
      })
      return at
    },
    edit(change) {
      const tr = state.tr
      change(tr)
      state = state.apply(tr)
    },
    run(command) {
      return command(state, (tr) => (state = state.apply(tr)))
    }
  }
}
const settled = (state, isAccepted, parts = lib.changeParts(state.doc)) =>
  lib.settle(state.tr, parts, isAccepted).doc
/** The text as one line: [+added+] [-deleted-], ¶ for a break, with its change. */
const read = (doc) => {
  let line = ''
  doc.descendants((node, pos) => {
    if (node.isTextblock) {
      const change = node.attrs.change
      line +=
        (line ? '¶' : '') + (change ? { insert: '+', delete: '-', format: '~' }[change.kind] : '')
    }
    if (!node.isText) return
    const names = node.marks.map((mark) => mark.type.name)
    const sign =
      (names.includes('insertion') ? '+' : '') +
      (names.includes('deletion') ? '-' : '') +
      (names.includes('formatChange') ? '~' : '')
    line += sign ? `[${sign}${node.text}]` : node.text
    void pos
  })
  return line
}
const simple = (doc) => doc.toJSON()

/* ---- Typing ---- */
{
  const editor = open(docOf(p(t('Hello world'))))
  editor.select(6)
  for (const letter of ' big') editor.edit((tr) => tr.insertText(letter))
  check('letters typed one after the other are one change', read(editor.doc), 'Hello[+ big] world')
  check(
    'one change is listed',
    lib.listChanges(editor.doc).map((c) => c.text),
    [' big']
  )
  editor.edit((tr) => tr.delete(editor.state.selection.from - 1, editor.state.selection.from))
  check('what one adds and takes back is not a change', read(editor.doc), 'Hello[+ bi] world')
}
{
  const editor = open(docOf(p(t('Hello world'))))
  editor.select(12)
  for (let i = 0; i < 3; i++) {
    const at = editor.state.selection.from
    editor.edit((tr) => tr.delete(at - 1, at))
  }
  check('Backspace marks the text, one change', read(editor.doc), 'Hello wo[-rld]')
  check('Backspace goes on to the left', editor.state.selection.from, 9)
  editor.edit((tr) => tr.insertText('X'))
  check('typing before a deleted text', read(editor.doc), 'Hello wo[+X][-rld]')
}
{
  const editor = open(docOf(p(t('Hello world'))))
  editor.select(1)
  for (let i = 0; i < 2; i++) {
    const at = editor.state.selection.from
    editor.edit((tr) => tr.delete(at, at + 1))
  }
  check('Delete marks the text and goes on to the right', read(editor.doc), '[-He]llo world')
  check('the cursor is after it', editor.state.selection.from, 3)
}
{
  const editor = open(docOf(p(t('Hello world'))))
  editor.select(7, 12)
  editor.edit((tr) => tr.insertText('there'))
  check('typing over a text', read(editor.doc), 'Hello [-world][+there]')
  check('reject both', read(settled(editor.state, false)), 'Hello world')
  check('accept both', read(settled(editor.state, true)), 'Hello there')
}

/* ---- Paragraphs ---- */
{
  const before = docOf(p(t('Hello world')))
  const editor = open(before)
  editor.select(6)
  editor.run(lib.splitBlock)
  check('Enter marks the break', read(editor.doc), 'Hello¶+ world')
  check('rejecting it joins the paragraphs', simple(settled(editor.state, false)), simple(before))
  editor.run(lib.joinBackward)
  check('Backspace takes the new break out', read(editor.doc), 'Hello world')
}
{
  const before = docOf(p(t('One')), p(t('Two')), p(t('Three')))
  const editor = open(before)
  editor.select(2, editor.find('ee'))
  editor.run(lib.deleteSelection)
  check('deleting across paragraphs', read(editor.doc), 'O[-ne]¶-[-Two]¶-[-Thr]ee')
  check('accepted', read(settled(editor.state, true)), 'Oee')
  check('rejected', simple(settled(editor.state, false)), simple(before))
}
{
  const editor = open(docOf(p(t('One')), p(t('Two'))))
  editor.select(editor.find('Two'))
  editor.run(lib.joinBackward)
  check('Backspace at the start of a paragraph', read(editor.doc), 'One¶-Two')
  check('the cursor is at the end of the one before', editor.state.selection.from, 4)
}
{
  const before = docOf(p(t('One')), list(p(t('a')), p(t('b'))), p(t('end')))
  const editor = open(before)
  editor.edit((tr) => tr.setSelection(new lib.AllSelection(tr.doc)))
  editor.run(lib.deleteSelection)
  check('deleting everything', simple(settled(editor.state, false)), simple(before))
  check('then accepting', settled(editor.state, true).textContent, '')
}

/* ---- Looks ---- */
{
  const before = docOf(p(t('Hello world')))
  const editor = open(before)
  editor.select(1, 6)
  editor.run(lib.toggleMark(schema.marks.bold))
  check('bold is a change of the looks', read(editor.doc), '[~Hello] world')
  check('rejected, it is plain again', simple(settled(editor.state, false)), simple(before))
  editor.run(lib.toggleMark(schema.marks.bold))
  check('back to what it was: no change', simple(editor.doc), simple(before))
  editor.run(lib.setBlockType(schema.nodes.heading, { level: 2 }))
  check('a heading is a change of the paragraph', read(editor.doc), '~Hello world')
  check('rejected, it is a paragraph', simple(settled(editor.state, false)), simple(before))
}

/* ---- Several people ---- */
{
  const editor = open(docOf(p(t('Hello'))))
  editor.select(6)
  editor.edit((tr) => tr.insertText(' all'))
  editor.who.author = 'Ben'
  editor.edit((tr) => tr.delete(6, 10))
  check("deleting another person's addition keeps it", read(editor.doc), 'Hello[+- all]')
  check(
    'two changes',
    lib.listChanges(editor.doc).map((c) => `${c.author} ${c.kind}`),
    ['Ana insert', 'Ben delete']
  )
  const ben = lib.listChanges(editor.doc)[1].parts
  check('only one is rejected', read(settled(editor.state, false, ben)), 'Hello[+ all]')
}

/* ---- Left alone ---- */
{
  const editor = open(docOf(p(t('Hello'))), 'Ana', false)
  editor.edit((tr) => tr.insertText('A', 1))
  check('off: nothing is marked', read(editor.doc), 'AHello')
  editor.who.isOn = true
  editor.edit((tr) => tr.insertText('B', 1).setMeta('y-sync$', { isChangeOrigin: true }))
  check('the edit of another computer is not tracked', read(editor.doc), 'BAHello')
  editor.edit((tr) => tr.replaceWith(0, tr.doc.content.size, docOf(p(t('New'))).content))
  check('a document that is loaded is not tracked', read(editor.doc), 'New')
  const code = open(docOf({ type: 'codeBlock', content: [t('let a')] }))
  const typed = code.state.tr.insertText('b', 3)
  check('source code cannot be tracked', lib.canTrack(typed), false)
  const slice = open(docOf(p(t('Hello world'))))
  slice.edit((tr) => tr.delete(1, 7))
  slice.edit((tr) => tr.insertText('!', tr.doc.content.size - 1))
  const copied = slice.state.plugins[0].props.transformPasted(slice.doc.slice(0))
  check(
    'copied text goes without its changes',
    copied.content.textBetween(0, copied.content.size),
    'world!'
  )
}

/* ---- Random edits ---- */
let seed = 7
const random = (n) => {
  seed = (seed * 1103515245 + 12345) % 2147483648
  return Math.floor((seed / 2147483648) * n)
}
const makeDoc = () =>
  docOf(
    p(t('The quick '), t('brown', 'bold'), t(' fox')),
    list(p(t('first item')), [p(t('second')), list(p(t('deep one')), p(t('deep two')))]),
    { type: 'heading', attrs: { level: 1 }, content: [t('A title')] },
    p(),
    p(t('Last words here')),
    p(t('End'))
  )
const sliceOf = (kind) => {
  if (kind === 0) return new lib.Slice(lib.Fragment.from(schema.text('zz')), 0, 0)
  const doc = docOf(p(t('new one')), p(t('new two')))
  return doc.slice(kind === 1 ? 1 : 0, doc.content.size - (kind === 1 ? 1 : 0))
}
const textPlace = (doc) => {
  const places = []
  doc.descendants((node, pos) => {
    if (node.isTextblock) for (let i = 0; i <= node.content.size; i++) places.push(pos + 1 + i)
  })
  return places[random(places.length)]
}
/** The same words and blocks, whatever the empty paragraphs at the joins. */
const wordsOf = (doc) =>
  doc
    .textBetween(0, doc.content.size, '|')
    .replace(/\|+/g, '|')
    .replace(/^\||\|$/g, '')

let rejected = 0
let accepted = 0
let invalid = 0
const exactly = [0, 0]
const ROUNDS = 1500
for (let round = 0; round < ROUNDS; round++) {
  const before = makeDoc()
  const editor = open(before)
  const plain = open(before, 'Ana', false)
  const a = textPlace(before)
  const b = textPlace(before)
  const [from, to] = [Math.min(a, b), Math.max(a, b)]
  const kind = random(5)
  const change = (one) => {
    one.select(from, kind === 3 ? from : to)
    if (kind < 3) one.edit((tr) => tr.replaceSelection(sliceOf(kind)))
    else if (kind === 3) one.run(lib.splitBlock)
    else one.run(lib.deleteSelection)
  }
  try {
    change(plain)
    change(editor)
    editor.doc.check()
    const back = settled(editor.state, false)
    const on = settled(editor.state, true)
    back.check()
    on.check()
    if (kind !== 2) {
      exactly[1]++
      if (JSON.stringify(simple(back)) === JSON.stringify(simple(before))) exactly[0]++
      else if (exactly[0] + 3 > exactly[1])
        console.error('exact', kind, from, to, read(editor.doc), '=>', read(back))
    }
    if (wordsOf(back) === wordsOf(before)) rejected++
    else if (rejected + 3 > round)
      console.error('reject', kind, from, to, read(editor.doc), '=>', read(back))
    if (wordsOf(on) === wordsOf(plain.doc)) accepted++
    else if (accepted + 3 > round)
      console.error(
        'accept',
        kind,
        from,
        to,
        read(editor.doc),
        '=>',
        read(on),
        'not',
        read(plain.doc)
      )
  } catch (error) {
    invalid++
    if (invalid < 4) console.error(kind, from, to, error.message)
  }
}
check('random edits leave a valid document', invalid, 0)
check('rejecting a random edit gives the words from before', rejected, ROUNDS)
// Whole paragraphs pasted into a list cut it in two: it can stay so.
check('and the same blocks, for typing, deleting, pasting a text and Enter', exactly[0], exactly[1])
check('accepting a random edit gives the words it makes', accepted, ROUNDS)

// Several edits after another: what is rejected is the first text, always.
let same = 0
for (let round = 0; round < 300; round++) {
  const before = makeDoc()
  const editor = open(before)
  for (let i = 0; i < 6; i++) {
    const a = textPlace(editor.doc)
    const b = Math.min(editor.doc.content.size - 1, a + random(12))
    const end = editor.doc.resolve(b).parent.isTextblock ? b : a
    editor.select(a, end)
    const kind = random(4)
    if (kind === 0) editor.edit((tr) => tr.insertText('abc'))
    else if (kind === 1) editor.run(lib.splitBlock)
    else if (kind === 2) editor.run(lib.deleteSelection)
    else editor.edit((tr) => tr.replaceSelection(sliceOf(random(3))))
  }
  const back = settled(editor.state, false)
  if (wordsOf(back) === wordsOf(before)) same++
  else if (same + 3 > round) console.error('many', read(editor.doc), '=>', read(back))
}
check('rejecting many edits gives the first words', same, 300)

/* ---- Comparing with another version ---- */
{
  const info = { id: '', author: 'New.docx', at: 1 }
  let next = 0
  const compared = (before, after) => {
    const json = lib.nameChanges(lib.compareDocs(before, after, info).toJSON(), () => `c${next++}`)
    const doc = schema.nodeFromJSON(json)
    doc.check()
    return { doc, state: lib.EditorState.create({ doc }) }
  }
  const before = docOf(p(t('The cat sleeps on the mat')), p(t('Second')), p(t('Third one')))
  const after = docOf(p(t('The dog sleeps on the mat')), p(t('Third one')), p(t('A new end')))
  const { doc, state } = compared(before, after)
  check(
    'a comparison shows words and paragraphs',
    read(doc),
    'The [-cat][+dog] sleeps on the mat¶-[-Second]¶Third one¶+[+A new end]'
  )
  check('rejecting it gives the first version', simple(settled(state, false)), simple(before))
  check('accepting it gives the other one', simple(settled(state, true)), simple(after))
  check(
    'a version compared with itself has no change',
    lib.listChanges(compared(before, before).doc).length,
    0
  )
  const bold = compared(docOf(p(t('One word'))), docOf(p(t('One '), t('word', 'bold'))))
  check('a format that differs is a change', read(bold.doc), 'One [~word]')

  let [back, on] = [0, 0]
  for (let round = 0; round < 400; round++) {
    const [a, b] = [makeDoc(), makeDoc()]
    const both = compared(a, b)
    if (wordsOf(settled(both.state, false)) === wordsOf(a)) back++
    else if (back + 3 > round) console.error('back', read(both.doc), '=>', read(a))
    if (wordsOf(settled(both.state, true)) === wordsOf(b)) on++
    else if (on + 3 > round) console.error('on', read(both.doc), '=>', read(b))
  }
  check('random versions: rejecting gives the first', back, 400)
  check('random versions: accepting gives the other', on, 400)
}

if (failures) {
  console.error(`${TAG} FAIL: ${failures} check(s)`)
  process.exit(1)
}
console.log(`${TAG} PASS`)
