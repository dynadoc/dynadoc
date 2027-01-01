// The code of a document and the document, kept in step in both directions.

/* eslint-disable @typescript-eslint/explicit-function-return-type --
   plain .mjs: there is no type annotation syntax to satisfy this rule here. */

import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { build } from 'esbuild'
import { Window } from 'happy-dom'

const window = new Window()
for (const name of [
  'window',
  'document',
  'DOMParser',
  'Node',
  'Element',
  'HTMLElement',
  'MutationObserver',
  'getComputedStyle',
  'innerHeight',
  'requestAnimationFrame'
]) {
  globalThis[name] = name === 'window' ? window : window[name]
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'document-code-'))
process.on('exit', () => fs.rmSync(dir, { recursive: true, force: true }))
const X = './src/renderer/src'
await build({
  stdin: {
    contents: [
      `export { Editor, Extension } from '@tiptap/core'`,
      `export { default as StarterKit } from '@tiptap/starter-kit'`,
      `export { TableKit } from '@tiptap/extension-table'`,
      `export * from '${X}/extensions/tiptap/CustomHtmlStyleExtension/CustomHtmlStyleExtension.ts'`,
      `export { CustomHtmlCommentExtension } from '${X}/extensions/tiptap/CustomHtmlCommentExtension/CustomHtmlCommentExtension.ts'`,
      `export { DocumentCode } from '${X}/services/code/documentCode.ts'`,
      `export { findHtmlProblem } from '${X}/services/code/htmlProblem.ts'`
    ].join('\n'),
    resolveDir: process.cwd(),
    loader: 'ts'
  },
  outfile: path.join(dir, 'bundle.mjs'),
  bundle: true,
  format: 'esm',
  platform: 'browser',
  logLevel: 'error'
})
const lib = await import(path.join(dir, 'bundle.mjs'))

let nextId = 1
const uuid = () => `00000000-0000-4000-8000-${String(nextId++).padStart(12, '0')}`
const Ids = lib.Extension.create({
  name: 'ids',
  addGlobalAttributes: () => [
    {
      types: ['paragraph', 'heading'],
      attributes: {
        uuid: {
          default: null,
          parseHTML: (element) => element.getAttribute('data-uuid'),
          renderHTML: ({ uuid: id }) => (id ? { 'data-uuid': id } : {})
        }
      }
    }
  ],
  onTransaction({ editor, transaction }) {
    if (!transaction.docChanged) return
    const { tr } = editor.state
    editor.state.doc.descendants((node, pos) => {
      if ('uuid' in node.attrs && !node.attrs.uuid) tr.setNodeAttribute(pos, 'uuid', uuid())
    })
    if (tr.docChanged) editor.view.dispatch(tr)
  }
})

/** An editor, and a code pane that is only a string. */
function open(content) {
  const editor = new lib.Editor({
    element: window.document.createElement('div'),
    extensions: [lib.StarterKit, lib.TableKit, Ids, lib.CustomHtmlCommentExtension].filter(Boolean),
    content
  })
  editor.view.dispatch(editor.state.tr.insertText(' ', 1).delete(1, 2))
  const code = new lib.DocumentCode(editor.schema)
  const pane = {
    editor,
    code,
    text: code.read(editor.state.doc),
    edit(change) {
      if (!change) return
      const lines = pane.text === '' ? [] : pane.text.split('\n')
      const added = change.text === '' ? [] : change.text.replace(/\n$/, '').split('\n')
      lines.splice(change.from, change.to - change.from, ...added)
      pane.text = lines.join('\n')
    },
    /** The user changes the code. */
    type(text) {
      pane.text = text
      const result = code.apply(pane.text, editor.state)
      if (result.state === 'changed') {
        editor.view.dispatch(result.transaction)
        pane.edit(code.settle(editor.state.doc, pane.text))
      }
      return result
    },
    /** The document changed. */
    follow() {
      pane.edit(code.follow(editor.state.doc, pane.text))
    },
    words: () => editor.state.doc.textBetween(0, editor.state.doc.content.size, '|', '¶')
  }
  return pane
}
const plain = (text) => text.replace(/ data-uuid="~\d+"/g, '').replace(/ (col|row)span="1"/g, '')
const same = (pane) =>
  assert.equal(
    plain(pane.text),
    plain(new lib.DocumentCode(pane.editor.schema).read(pane.editor.state.doc))
  )

test('each block has its line, and words keep their spaces', () => {
  const pane = open(
    '<h1>Title</h1><p>one <strong>two</strong> three</p><ul><li><p>a</p></li></ul><pre><code>x\n  y</code></pre>'
  )
  assert.equal(
    plain(pane.text),
    [
      '<h1>Title</h1>',
      '<p>one <strong>two</strong> three</p>',
      '<ul>',
      '  <li>',
      '    <p>a</p>',
      '  </li>',
      '</ul>',
      '<pre><code>x',
      '  y</code></pre>',
      '<p></p>'
    ].join('\n')
  )
  assert.match(pane.text, /data-uuid="~1"/)
})

test('opening the code and reading it back changes nothing', () => {
  const html =
    '<h2>T</h2><p>a  b</p><blockquote><p>q</p><pre><code>1\n\n    2</code></pre></blockquote><table><tbody><tr><td><p>c</p></td><td><p>d</p></td></tr></tbody></table><hr><p></p>'
  const pane = open(html)
  const { doc } = pane.editor.state
  assert.equal(pane.code.apply(pane.text, pane.editor.state).state, 'same')
  // Every line counted as changed: the whole text is read again.
  const other = new lib.DocumentCode(pane.editor.schema)
  other.read(pane.editor.schema.node('doc', null, [pane.editor.schema.node('paragraph')]))
  const fresh = open('<p></p>')
  fresh.type(pane.text.replace(/ data-uuid="~\d+"/g, ''))
  assert.equal(fresh.words(), pane.words())
  assert.equal(plain(fresh.text), plain(pane.text))
  assert.ok(doc.eq(pane.editor.state.doc))
})

test('typing in the code changes only the letters typed', () => {
  const pane = open('<p>one</p><p>two</p><p>three</p>')
  const ids = pane.editor.state.doc.children.map((node) => node.attrs.uuid)
  pane.editor.commands.setTextSelection(pane.editor.state.doc.content.size - 1)
  const { from } = pane.editor.state.selection
  const result = pane.type(pane.text.replace('>two<', '>twenty<'))
  assert.equal(result.state, 'changed')
  const [step] = result.transaction.steps
  assert.ok(step.to - step.from <= 1, 'more than the word was replaced')
  assert.equal(pane.words(), 'one|twenty|three')
  assert.deepEqual(
    pane.editor.state.doc.children.map((node) => node.attrs.uuid),
    ids
  )
  assert.equal(pane.editor.state.selection.from, from + 3, 'the cursor moved')
  same(pane)
  pane.editor.commands.undo()
  pane.follow()
  assert.equal(pane.words(), 'one|two|three')
  same(pane)
})

test('a change the document refuses is asked again with the next one', () => {
  const pane = open('<p>one</p><p>two</p><p>three</p>')
  const before = pane.editor.state.doc
  const wanted = pane.text
  const refused = pane.code.apply(wanted.replace('two', 'two and more'), pane.editor.state)
  assert.equal(refused.state, 'changed')
  // Nothing is dispatched, as when a limit of the document is reached.
  pane.code.refused()
  assert.equal(pane.editor.state.doc, before)
  // The next change holds both.
  pane.type(wanted.replace('two', 'two+').replace('three', 'four'))
  assert.equal(pane.words(), 'one|two+|four')
  same(pane)
  // Back to what the document holds: nothing to do.
  const text = pane.text
  pane.code.apply(text.replace('one', 'one more'), pane.editor.state)
  pane.code.refused()
  assert.equal(pane.code.apply(text, pane.editor.state).state, 'same')
})

test('an unfinished tag leaves the document alone', () => {
  const pane = open('<p>one</p><p>two</p>')
  const before = pane.editor.state.doc
  const wanted = pane.text
  const result = pane.type(wanted.replace('two', '<b>two'))
  assert.equal(result.state, 'problem')
  assert.equal(pane.text.slice(result.problem.offset, result.problem.offset + 2), '<b')
  assert.ok(before.eq(pane.editor.state.doc))
  pane.type(wanted.replace('two', '<strong>two</strong>'))
  assert.match(pane.editor.getHTML(), /<strong>two<\/strong>/)
})

test('blocks are added, removed and moved', () => {
  const pane = open('<p>one</p><p>two</p><p>three</p>')
  const [one, two, three] = pane.text.split('\n')
  pane.type([one, '<h2>new</h2>', two, three].join('\n'))
  assert.equal(pane.words(), 'one|new|two|three')
  same(pane)
  pane.type([two, three].join('\n'))
  assert.equal(pane.words(), 'two|three')
  same(pane)
  pane.type([three, two].join('\n'))
  assert.equal(pane.words(), 'three|two')
  pane.type('')
  assert.equal(pane.words(), '')
  pane.type('<p>again</p>')
  assert.equal(pane.words(), 'again')
  same(pane)
})

test('the document writes its changes in the code', () => {
  const pane = open('<p>one</p><ul><li><p>a</p></li></ul><p>three</p>')
  const { editor } = pane
  editor.commands.insertContentAt(editor.state.doc.content.size, '<p>four</p>')
  pane.follow()
  same(pane)
  editor.view.dispatch(editor.state.tr.insertText('zero ', 1))
  pane.follow()
  same(pane)
  editor.view.dispatch(editor.state.tr.delete(0, editor.state.doc.child(0).nodeSize))
  pane.follow()
  assert.equal(pane.words(), 'a|three|four')
  same(pane)
  editor.commands.setContent('<h1>all new</h1>')
  pane.follow()
  same(pane)
})

test('both sides at once: the text being typed is kept', () => {
  const pane = open('<p>one</p><p>two</p><p>three</p>')
  const { editor } = pane
  // An unfinished tag in the first block, while someone writes in the last.
  pane.type(pane.text.replace('>one<', '>one\n<em<'))
  editor.view.dispatch(editor.state.tr.insertText('!', editor.state.doc.content.size - 1))
  pane.follow()
  assert.match(pane.text, /<em</)
  assert.match(pane.text, /three!/)
  pane.type(pane.text.replace('\n<em<', '<'))
  assert.equal(pane.words(), 'one|two|three!')
  same(pane)
  // And in the same block.
  pane.type(pane.text.replace('two', 'two <em>x'))
  const pos = editor.state.doc.child(0).nodeSize + 1
  editor.view.dispatch(editor.state.tr.insertText('0', pos))
  pane.follow()
  assert.match(pane.text, /two <em>x/)
  pane.type(pane.text.replace('<em>x', '<em>x</em>'))
  assert.equal(pane.words(), 'one|two x|three!')
  same(pane)
})

test('a line finds its block and a block its line', () => {
  const pane = open('<p>one</p><ul><li><p>a</p></li><li><p>b</p></li></ul><p>end</p>')
  const line = pane.text.split('\n').findIndex((text) => text.includes('>b<'))
  const pos = pane.code.blockAt(line)
  assert.equal(pane.editor.state.doc.nodeAt(pos).textContent, 'b')
  assert.equal(pane.code.lineAt(pos + 1), line)
  const last = pane.text.split('\n').length - 1
  assert.equal(pane.code.lineAt(pane.editor.state.doc.content.size - 1), last)
  assert.equal(pane.editor.state.doc.nodeAt(pane.code.blockAt(last)).textContent, 'end')
})

test('random changes on both sides never lose step', () => {
  let seed = 7
  const random = (limit) => (seed = (seed * 48271) % 2147483647) % limit
  const pane = open('<p>a</p><p>b</p><ul><li><p>c</p></li></ul><p>d</p>')
  const { editor } = pane
  const blocks = [
    '<p>new</p>',
    '<h3>head</h3>',
    '<ul>\n  <li><p>x</p></li>\n</ul>',
    '<pre><code>1\n  2</code></pre>',
    '<hr>'
  ]
  for (let step = 0; step < 300; step++) {
    const { doc } = editor.state
    const choice = random(5)
    if (choice === 0) {
      const at = random(doc.childCount)
      let pos = 0
      for (let i = 0; i < at; i++) pos += doc.child(i).nodeSize
      if (doc.childCount > 2)
        editor.view.dispatch(editor.state.tr.delete(pos, pos + doc.child(at).nodeSize))
      pane.follow()
    } else if (choice === 1) {
      editor.commands.insertContentAt(
        random(2) ? 0 : doc.content.size,
        blocks[random(blocks.length)]
      )
      pane.follow()
    } else if (choice === 2) {
      const word = pane.text.match(/>(\w+)</g)?.[0]
      if (word) pane.type(pane.text.replace(word, `>w${step}<`))
    } else {
      // A new block before one at the top of the code.
      const lines = pane.text.split('\n')
      const tops = lines.flatMap((text, i) => (/^<[phu]/.test(text) ? [i] : []))
      lines.splice(tops[random(tops.length)] ?? 0, 0, blocks[random(blocks.length)])
      pane.type(lines.join('\n'))
    }
    assert.equal(pane.code.text, pane.text, `step ${step}, choice ${choice}`)
    assert.equal(
      pane.code.apply(pane.text, editor.state).state,
      'same',
      `step ${step}, choice ${choice}`
    )
  }
  const copy = open('<p></p>')
  copy.type(pane.text.replace(/ data-uuid="~\d+"/g, ''))
  assert.equal(copy.words(), pane.words())
})

test('what is unfinished in HTML', () => {
  const kind = (html) => lib.findHtmlProblem(html)?.kind || null
  for (const good of [
    '',
    'a < b',
    '<br><img src=x>',
    '<p title="a > b">x</p>',
    "<p title=it's>x</p>",
    '<!-- <b> --><p>x</p>',
    '<style>a<b{}</style>',
    '<P>x</p>',
    '<br/>'
  ]) {
    assert.equal(kind(good), null, good)
  }
  for (const [bad, expected] of [
    ['<p>x', 'unclosed'],
    ['<p><b>x</p>', 'unclosed'],
    ['x</p>', 'unopened'],
    ['<p', 'unfinished'],
    ['<p class="x>y</p>', 'unfinished'],
    ['<p>x</', 'unfinished'],
    ['<p>x<', 'unfinished'],
    ['<!-- x', 'comment'],
    ['<style>a', 'unclosed']
  ]) {
    assert.equal(kind(bad), expected, bad)
  }
})
