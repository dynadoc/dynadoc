// The code of a document in Markdown and in Pug: nothing is lost, whatever the language.

/* eslint-disable @typescript-eslint/explicit-function-return-type --
   plain .mjs: there is no type annotation syntax to satisfy this rule here. */

import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { build } from 'esbuild'
import { Window } from 'happy-dom'

import realPug from 'pug'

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

window.innerHeight ||= 800
globalThis.requestAnimationFrame ||= (run) => setTimeout(run, 0)

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'code-languages-'))
process.on('exit', () => fs.rmSync(dir, { recursive: true, force: true }))
const X = './src/renderer/src'
await build({
  stdin: {
    contents: [
      `export { Editor, Extension, Node, mergeAttributes } from '@tiptap/core'`,
      `export { default as StarterKit } from '@tiptap/starter-kit'`,
      `export { TableKit } from '@tiptap/extension-table'`,
      `export { TaskList, TaskItem } from '@tiptap/extension-list'`,
      `export { TextStyle, Color } from '@tiptap/extension-text-style'`,
      `export { default as Image } from '@tiptap/extension-image'`,
      `export { default as TextAlign } from '@tiptap/extension-text-align'`,
      `export * from '${X}/extensions/tiptap/CustomHtmlStyleExtension/CustomHtmlStyleExtension.ts'`,
      `export { CustomHtmlCommentExtension } from '${X}/extensions/tiptap/CustomHtmlCommentExtension/CustomHtmlCommentExtension.ts'`,
      `export { DocumentCode } from '${X}/services/code/documentCode.ts'`,
      `export { markdown } from '${X}/services/code/languages/markdown.ts'`,
      `export { pug, pugToHtml } from '${X}/services/code/languages/pug.ts'`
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
const LANGUAGES = { markdown: lib.markdown, pug: lib.pug, html: null }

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
          // As dynadoc does: a block without one gets one at once.
          parseHTML: (element) => element.getAttribute('data-uuid') || uuid(),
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
const attribute = (name, value = null) => ({ [name]: { default: value } })
/** A diagram, a form: a block that is only values. */
const Diagram = lib.Node.create({
  name: 'diagram',
  group: 'block',
  atom: true,
  addAttributes: () => ({ ...attribute('code', ''), ...attribute('src') }),
  parseHTML: () => [{ tag: 'my-diagram' }],
  renderHTML: ({ HTMLAttributes }) => ['my-diagram', HTMLAttributes]
})
const Variable = lib.Node.create({
  name: 'variable',
  group: 'inline',
  inline: true,
  atom: true,
  addAttributes: () => attribute('name'),
  parseHTML: () => [{ tag: 'my-variable' }],
  renderHTML: ({ HTMLAttributes }) => ['my-variable', HTMLAttributes]
})
/** The block of code of dynadoc. */
const Code = lib.Node.create({
  name: 'monacoCodeBlock',
  group: 'block',
  content: 'text*',
  marks: '',
  code: true,
  addAttributes: () => ({ ...attribute('language', 'javascript'), ...attribute('index', 1) }),
  parseHTML: () => [{ tag: 'code[language]', preserveWhitespace: 'full', priority: 60 }],
  renderHTML: ({ HTMLAttributes }) => ['code', HTMLAttributes, 0]
})

function open(content, language = null) {
  const editor = new lib.Editor({
    element: window.document.createElement('div'),
    extensions: [
      lib.StarterKit.configure({ codeBlock: false }),
      lib.TableKit,
      lib.TaskList,
      lib.TaskItem.configure({ nested: true }),
      lib.TextStyle,
      lib.Color,
      lib.Image.configure({ inline: true }),
      lib.TextAlign.configure({ types: ['paragraph', 'heading'] }),
      Ids,
      Diagram,
      Variable,
      Code,
      lib.CustomHtmlCommentExtension
    ],
    content
  })
  editor.view.dispatch(editor.state.tr.setNodeAttribute(0, 'uuid', null))
  const pane = {
    editor,
    use(next) {
      pane.code = new lib.DocumentCode(editor.schema, next)
      pane.text = pane.code.read(editor.state.doc)
    },
    edit(change) {
      if (!change) return
      const lines = pane.text === '' ? [] : pane.text.split('\n')
      const added = change.text === '' ? [] : change.text.replace(/\n$/, '').split('\n')
      lines.splice(change.from, change.to - change.from, ...added)
      pane.text = lines.join('\n')
    },
    type(text) {
      pane.text = text
      const result = pane.code.apply(pane.text, editor.state)
      if (result.state === 'changed') {
        editor.view.dispatch(result.transaction)
        pane.edit(pane.code.settle(editor.state.doc, pane.text))
      }
      return result
    },
    follow: () => pane.edit(pane.code.follow(editor.state.doc, pane.text)),
    html: () => editor.getHTML().replace(/ data-uuid="[^"]*"/g, '')
  }
  pane.use(language)
  return pane
}

const RICH = `
<h1>Title alpha</h1>
<h2 style="text-align: center">Centered beta</h2>
<p>one <strong>bold gamma</strong> and <em>slanted</em>, <s>gone</s>, <u>under</u> <code>a*b\`c</code>.</p>
<p style="text-align: right">right delta</p>
<p><span style="color: #ff0000">red epsilon</span> word, <strong>太字。</strong>です, a<strong>b!</strong>c</p>
<p>a <a href="https://example.com/a b?x=(1)">link zeta</a> and <my-variable name="client"></my-variable> eta</p>
<p># not a title theta</p><p>- not a list iota</p><p>1. not a number</p>
<p>*stars* _lines_ [x](y) &lt;b&gt; &amp;amp; snake_case #{x} #[b y] \\ back ~~no~~ | pipe</p>
<p>line kappa<br>second line</p>
<p></p>
<ul><li><p>item lambda</p><ul><li><p>deeper mu</p></li></ul></li><li><p>two</p><p>more nu</p></li></ul>
<ol start="3"><li><p>three xi</p></li><li><p>four</p></li></ol>
<ul data-type="taskList"><li data-type="taskItem" data-checked="true"><p>done omicron</p></li><li data-type="taskItem" data-checked="false"><p>todo</p><ul data-type="taskList"><li data-type="taskItem" data-checked="false"><p>sub</p></li></ul></li></ul>
<blockquote><p>quote pi</p><ul><li><p>in quote</p></li></ul></blockquote>
<code language="python" index="4">def rho():

    return "\`\`\`"  # &lt;b&gt; #{x}
</code>
<table><tbody><tr><th><p>head sigma</p></th><th><p>b | c</p></th></tr><tr><td><p>cell tau</p></td><td><p></p></td></tr></tbody></table>
<table><tbody><tr><td colwidth="120"><p>plain upsilon</p></td><td><p>x</p></td></tr></tbody></table>
<table><tbody><tr><td colspan="2"><p>merged phi</p></td></tr><tr><td><p>1</p></td><td><p>2</p></td></tr></tbody></table>
<my-diagram code="graph TD
  A --&gt; B

  B --&gt; &quot;C's&quot;"></my-diagram>
<p>picture chi <img src="https://example.com/a.png" alt="A cat"> and <img src="b.png" width="40"></p>
<hr>
<p>last omega</p>`
const WORDS =
  'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho sigma tau upsilon phi chi omega'.split(
    ' '
  )

for (const [name, language] of Object.entries(LANGUAGES)) {
  test(`${name}: a word is changed and nothing else, wherever it is`, () => {
    const pane = open(RICH, language)
    for (const word of WORDS) {
      const before = JSON.stringify(pane.editor.state.doc.toJSON())
      const exact = new RegExp(`(?<![\\w])${word}(?![\\w])`, 'g')
      assert.equal(pane.text.match(exact)?.length, 1, `${word} is not once in the code`)
      const result = pane.type(pane.text.replace(exact, `${word}2`))
      assert.equal(result.state, 'changed', word)
      assert.equal(
        JSON.stringify(pane.editor.state.doc.toJSON()),
        before.replace(exact, `${word}2`),
        word
      )
    }
  })

  test(`${name}: the whole text read again is the same document`, () => {
    const pane = open(RICH, language)
    const all = pane.editor.state.doc.children
    const got = pane.code.parse(pane.text, all)
    assert.deepEqual(
      got.map((node) => node.toJSON()),
      all.map((node) => node.toJSON())
    )
    // And what the code says by itself, in a new document.
    const copy = open('<p></p>', language)
    copy.type(pane.text.replace(/ data-uuid="~\d+"/g, ''))
    assert.equal(copy.editor.state.doc.textContent, pane.editor.state.doc.textContent)
  })
}

test('going from one language to the next changes nothing', () => {
  const pane = open(RICH)
  const before = pane.editor.state.doc
  const html = pane.text
  for (const language of [lib.markdown, lib.pug, null, lib.pug, lib.markdown, null]) {
    pane.use(language)
    assert.equal(pane.code.apply(pane.text, pane.editor.state).state, 'same')
  }
  assert.ok(before.eq(pane.editor.state.doc))
  assert.equal(pane.text, html)
})

test('backslashes stay where they are, in addresses and in tables', () => {
  const content = String.raw`<p><a href="https://example.com/a\_b\(c)\d" title="t\&quot;u\">link</a></p>
<table><tbody><tr><th><p>a\|b \</p></th><th><p><code>c\|d\</code></p></th></tr><tr><td><p>\\||</p></td><td><p><code>|</code></p></td></tr></tbody></table><p></p>`
  for (const language of Object.values(LANGUAGES)) {
    const pane = open(content, language)
    const all = pane.editor.state.doc.children
    // No block to lean on: each is read from its code alone.
    const plain = (nodes) =>
      JSON.stringify(nodes.map((node) => node.toJSON())).replace(/"uuid":"[^"]*"/g, '"uuid":null')
    assert.equal(plain(pane.code.parse(pane.text, all)), plain(all))
    const copy = open('<p></p>', language)
    copy.type(pane.text.replace(/ data-uuid="~\d+"/g, ''))
    assert.equal(copy.editor.state.doc.textContent, pane.editor.state.doc.textContent)
    const links = (html) => html.match(/(href|title)="[^"]*"/g)
    assert.deepEqual(links(copy.html()), links(pane.html()))
    assert.equal(links(pane.html()).length, 2)
    if (language === lib.markdown) {
      assert.ok(
        pane.text.includes(String.raw`[link](<https://example.com/a\\_b\\(c)\\d>`),
        pane.text
      )
    }
  }
})

test('markdown reads like markdown', () => {
  const pane = open(RICH, lib.markdown)
  const text = pane.text
  for (const part of [
    '# Title alpha\n\n## Centered beta\n\n',
    'one **bold gamma** and *slanted*, ~~gone~~, <u>under</u>',
    '- item lambda\n  - deeper mu\n- two\n\n  more nu\n',
    '3. three xi\n4. four\n',
    '- [x] done omicron\n- [ ] todo\n  - [ ] sub\n',
    '> quote pi\n>\n> - in quote\n',
    '```python\ndef rho():\n\n    return',
    '| head sigma | b \\| c |\n| --- | --- |\n| cell tau |  |\n',
    '| plain upsilon | x |\n| --- | --- |\n',
    'line kappa\\\nsecond line',
    '![A cat](https://example.com/a.png)'
  ]) {
    assert.ok(text.includes(part), `${part}\n---- is not in ----\n${text}`)
  }
})

test('markdown written by hand', () => {
  const pane = open('<p>start</p>', lib.markdown)
  pane.type(
    '# New\n\nsome **text** with\ntwo lines\n\n- a\n- b\n\nthen\n\n- [ ] todo\n- [x] done\n\n```js\nlet a = 1\n```\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\n> said\n\n<p style="text-align: center">middle</p>\n'
  )
  assert.deepEqual(
    pane.editor.state.doc.children.map((node) => node.type.name),
    'heading paragraph bulletList paragraph taskList monacoCodeBlock table blockquote paragraph'.split(
      ' '
    )
  )
  assert.match(pane.html(), /<code language="javascript" index="1">let a = 1<\/code>/)
  assert.match(pane.html(), /data-checked="true"/)
  assert.match(pane.html(), /<p style="text-align: center;?">middle<\/p>/)
})

test('markdown: a title changes its level, a task is done, a block is moved', () => {
  const pane = open(
    '<h2 style="text-align: center">T</h2><p style="text-align: right">r</p><ul data-type="taskList"><li data-type="taskItem" data-checked="false"><p>t</p></li></ul>',
    lib.markdown
  )
  pane.type(pane.text.replace('## T', '# T'))
  pane.type(pane.text.replace('[ ]', '[x]'))
  assert.match(pane.html(), /<h1 style="text-align: center;?">T<\/h1>/)
  assert.match(pane.html(), /data-checked="true"/)
  pane.type('r\n\n# T\n')
  assert.match(
    pane.html(),
    /^<p style="text-align: right;?">r<\/p><h1 style="text-align: center;?">/
  )
})

test('a line that belongs to the one above', () => {
  const md = open('<ul><li><p>a</p></li></ul><p>end</p>', lib.markdown)
  md.type('- a\n\n  more\n\nend\n')
  assert.match(md.html(), /<li><p>a<\/p><p>more<\/p><\/li><\/ul><p>end<\/p>/)
  md.type('- a\n\n  more\n\nbefore\nend\n')
  assert.match(md.html(), /<p>before end<\/p>/)
  const pug = open('<ul><li><p>a</p></li></ul><p>end</p>', lib.pug)
  pug.type(pug.text.replace(/\np/, '\n  li: p b\np'))
  assert.match(pug.html(), /<li><p>b<\/p><\/li><\/ul><p>end/)
})

test('pug is read as the real pug reads it', () => {
  for (const text of [
    'p Hello',
    'p  two spaces ',
    'p',
    'div.a.b#c(d="e")',
    '.a\n  #b\n    p x',
    'ul\n  li a\n  li: p b\n  li\n    | one\n    | two',
    'p one #[strong two #[em three]] four',
    'p a\n  b c\n  | d',
    "a(href='x?a=1&b=2', title=\"it's\" data-x) link",
    'a(\n  href="x"\n  title="y"\n) link',
    'p(data-a=true data-b=false data-c=3)',
    'pre\n  code.\n    x\n      y\n\n    z',
    'p.\n  one\n  two #[b three]\np next',
    'p \\#[x] \\#{y}',
    '<b>raw</b>\n<i>more</i>\np x',
    'p(title="a\\nb\\"c") x',
    'img(src="a.png")\nbr\nhr',
    "p(class='a b').c x",
    'p &lt;b&gt; &amp;',
    '//- hidden\n  more\np x',
    'p x\n\n\np y\n',
    'blockquote: p a',
    'style.\n  a { b: c }\n  d > e {}'
  ]) {
    const clean = (html) => html.replace(/\/>/g, '>').replace(/(data-[xa])="(?:\1)?"/g, '$1')
    const normal = (html) => {
      const { body } = new window.DOMParser().parseFromString(html, 'text/html')
      for (const element of body.querySelectorAll('*')) {
        const attributes = [...element.attributes].sort((x, y) => (x.name < y.name ? -1 : 1))
        for (const { name } of attributes) element.removeAttribute(name)
        for (const { name, value } of attributes) element.setAttribute(name, value)
      }
      return body.innerHTML
    }
    assert.equal(clean(normal(lib.pugToHtml(text))), clean(normal(realPug.render(text))), text)
  }
})

test('pug never runs anything, and says where it stops', () => {
  const pane = open('<p>one</p><p>two</p>', lib.pug)
  const { doc } = pane.editor.state
  for (const [line, kind] of [
    ['- alert(1)', 'script'],
    ['p= alert(1)', 'script'],
    ['p!= alert(1)', 'script'],
    ['p #{alert(1)}', 'script'],
    ['each x in [1]\n  p x', 'script'],
    ['if true\n  p x', 'script'],
    ['include /etc/passwd', 'script'],
    ['+mixin(1)', 'script'],
    ['p(title=alert(1))', 'script'],
    ['p(title="a" + alert(1))', 'script'],
    ['p(title=`${alert(1)}`)', 'script'],
    ['p&attributes({a:1})', 'script'],
    ['p(title="a', 'unfinished'],
    ['p #[b x', 'unfinished'],
    ['div\n    p a\n  p b', 'indent'],
    ['| <b>x', 'unclosed'],
    ['p?', 'line']
  ]) {
    const result = pane.code.apply(`${pane.text}\n${line}`, pane.editor.state)
    assert.equal(result.state, 'problem', line)
    assert.equal(result.problem.kind, kind, line)
    assert.ok(result.problem.offset >= pane.text.length, line)
  }
  assert.ok(doc.eq(pane.editor.state.doc))
})

const BLOCKS = {
  html: ['<p>new</p>', '<h3>head</h3>', '<ul>\n  <li><p>x</p></li>\n</ul>', '<hr>'],
  markdown: ['new\n', '### head\n', '- x\n- y\n', '---\n', '```\n1\n\n  2\n```\n'],
  pug: ['p new', 'h3 head', 'ul\n  li: p x', 'hr', 'code(language="css").\n  1\n\n    2']
}
for (const [name, language] of Object.entries(LANGUAGES)) {
  test(`${name}: random changes on both sides never lose step`, () => {
    let seed = 11
    const random = (limit) => (seed = (seed * 48271) % 2147483647) % limit
    const pane = open('<p>a</p><p>b</p><ul><li><p>c</p></li></ul><p>d</p>', language)
    const { editor } = pane
    const blocks = BLOCKS[name]
    for (let step = 0; step < 200; step++) {
      const { doc } = editor.state
      const choice = random(4)
      if (choice === 0 && doc.childCount > 2) {
        const at = random(doc.childCount)
        let pos = 0
        for (let i = 0; i < at; i++) pos += doc.child(i).nodeSize
        editor.view.dispatch(editor.state.tr.delete(pos, pos + doc.child(at).nodeSize))
        pane.follow()
      } else if (choice === 1) {
        editor.commands.insertContentAt(random(2) ? 0 : doc.content.size, BLOCKS.html[random(4)])
        pane.follow()
      } else if (choice === 2) {
        pane.type(pane.text.replace(/\b(new|x|head|w\d+)\b/, `w${step}`))
      } else {
        pane.type(`${blocks[random(blocks.length)]}\n${pane.text}`)
      }
      assert.equal(pane.code.text, pane.text, `step ${step}, choice ${choice}`)
      assert.equal(pane.code.apply(pane.text, editor.state).state, 'same', `step ${step}`)
    }
  })
}

test('a line finds its block in every language', () => {
  for (const language of Object.values(LANGUAGES)) {
    const pane = open('<p>one</p><ul><li><p>a1</p></li><li><p>b1</p></li></ul><p>end</p>', language)
    const line = pane.text.split('\n').findIndex((text) => text.includes('b1'))
    const pos = pane.code.blockAt(line)
    assert.equal(pane.editor.state.doc.nodeAt(pos).textContent, 'b1')
    assert.equal(pane.code.lineAt(pos + 1), line)
  }
})
