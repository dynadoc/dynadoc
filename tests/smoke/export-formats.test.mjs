// What a document becomes as Markdown and CSV, and the HTML given to Word's converter.
import assert from 'node:assert/strict'
import test from 'node:test'
import { build } from 'esbuild'
import { Window } from 'happy-dom'
import JSZip from 'jszip'

const window = new Window()
globalThis.window = window
globalThis.document = window.document
globalThis.DOMParser = window.DOMParser

const load = async (file) => {
  const { outputFiles } = await build({
    entryPoints: [file],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'browser'
  })
  return import(
    `data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`
  )
}
const { closeVoidTags } = await load('src/renderer/src/services/export/voidTags.ts')
const { htmlToMarkdown, tableToCsv } = await load('src/renderer/src/services/export/markdown.ts')

test('a table keeps its group of columns', () => {
  const html = '<table><colgroup><col style="width: 50%"><col></colgroup><tbody></tbody></table>'
  assert.equal(
    closeVoidTags(html),
    '<table><colgroup><col style="width: 50%"/><col/></colgroup><tbody></tbody></table>'
  )
})

test('tags that are closed, or with a sign in their text, stay right', () => {
  assert.equal(closeVoidTags('<br/><hr /><br>'), '<br/><hr /><br/>')
  assert.equal(closeVoidTags('<img alt="a > b" src=\'x\'>'), '<img alt="a > b" src=\'x\'/>')
  assert.equal(closeVoidTags('<embedded></embedded>'), '<embedded></embedded>')
})

test('Markdown keeps the structure of the text', () => {
  const html =
    '<h2>Plan</h2><p>Hello <strong>big</strong> <em>new</em> <s>old</s> <a href="https://a.b">world</a></p>' +
    '<ul><li><p>one</p></li><li><p>two</p></li></ul><p>end</p>'
  const text = htmlToMarkdown(html)
  assert.match(
    text,
    /^## Plan\n\nHello \*\*big\*\* \*new\* ~~old~~ \[world\]\(https:\/\/a\.b\)\n\n/
  )
  assert.match(text, /- +one/)
  assert.match(text, /- +two/)
  assert.ok(text.endsWith('\n\nend\n'))
})

test('the text around a table is kept with it', () => {
  const html =
    '<p>before</p><table><tbody><tr><td><p>a|b</p></td><td><p>1</p></td></tr>' +
    '<tr><td colspan="2"><p>wide</p></td></tr></tbody></table><p>after</p>'
  assert.equal(
    htmlToMarkdown(html),
    'before\n\n| a\\|b | 1 |\n| --- | --- |\n| wide |  |\n\nafter\n'
  )
})

test('pictures of the document are named, the ones of the web are linked', () => {
  assert.equal(htmlToMarkdown('<p><img src="assets/a.png" alt="Logo"></p>'), '*[Logo]*\n')
  assert.equal(
    htmlToMarkdown('<p><img src="https://a.b/c.png" alt="Logo"></p>'),
    '![Logo](https://a.b/c.png)\n'
  )
  assert.equal(htmlToMarkdown(''), '')
})

test('the look that is in a style is kept, as the editor writes it', () => {
  const span = (style, text) => `<span style="${style}">${text}</span>`
  const html = `<p>a ${span('font-weight: bold;', 'b ')}${span('font-style: italic; font-weight: 700', 'c')} ${span('text-decoration: line-through;', 'd')} ${span('font-weight: 400', 'e')}</p>`
  assert.equal(htmlToMarkdown(html), 'a **b** ***c*** ~~d~~ e\n')
  assert.equal(htmlToMarkdown(`<h1>${span('font-weight: bold', 'T')}</h1>`), '# T\n')
})

test('a list of tasks', () => {
  const item = (done, text) =>
    `<li data-checked="${done}" data-type="taskItem"><label><input type="checkbox"><span></span></label><div><p>${text}</p></div></li>`
  assert.equal(
    htmlToMarkdown(`<ul data-type="taskList">${item(true, 'one')}${item(false, 'two')}</ul>`),
    '- [x] one\n- [ ] two\n'
  )
})

test('code keeps its lines and blanks', () => {
  assert.equal(
    htmlToMarkdown(
      '<p>run</p><code language="python">if a:\n    b = "*"\n</code><p>x <code>y</code></p>'
    ),
    'run\n\n```python\nif a:\n    b = "*"\n```\n\nx `y`\n'
  )
})

test('CSV quotes what needs it', () => {
  const box = window.document.createElement('div')
  box.innerHTML =
    '<table><tbody><tr><td><p>1,5</p></td><td><p>say "hi"</p></td></tr></tbody></table>'
  assert.equal(tableToCsv(box.querySelector('table')), '"1,5","say ""hi"""')
})

test('a list item keeps its text on its own line in Word', async () => {
  const { outputFiles } = await build({
    entryPoints: ['src/renderer/src/services/export/officeShapes.ts'],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'browser'
  })
  const shapes = await import(
    `data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`
  )
  const { DOMParser } = new Window()
  const pageOf = (html) => new DOMParser().parseFromString(html, 'text/html')
  const listOf = (html) => {
    const page = pageOf(html)
    shapes.unwrapListItems(page)
    return page.body.innerHTML
  }
  assert.equal(
    listOf('<ul><li><p>one</p><p>more</p><ul><li><p>sub</p></li></ul></li></ul>'),
    '<ul><li>one<p>more</p><ul><li>sub</li></ul></li></ul>'
  )
  assert.equal(
    listOf(
      '<ul><li data-checked="true"><label><input type="checkbox"><span></span></label><div><p>done</p></div></li></ul>'
    ),
    '<ul><li data-checked="true">☑ done</li></ul>'
  )
  const zip = new JSZip()
  zip.file('word/document.xml', '<a descr="data:image/png;base64,AA" id="1"/><a descr="A cat"/>')
  const file = await zip.generateAsync({ type: 'uint8array' })
  const cleaned = await JSZip.loadAsync(await shapes.withoutAddressesAsDescriptions(file))
  assert.equal(
    await cleaned.file('word/document.xml').async('string'),
    '<a id="1"/><a descr="A cat"/>'
  )
  assert.equal(shapes.withReadableSymbols('\uf0b7 one \uf0fc'), '• one ✓')
})

test('a diagram is a diagram in Markdown', () => {
  assert.equal(
    htmlToMarkdown('<p>a</p><mermaid code="graph TD\n  A --&gt; B" title="x"></mermaid><p>b</p>'),
    'a\n\n```mermaid\ngraph TD\n  A --> B\n```\n\nb\n'
  )
})

test('Word gets table lines, sizes, fonts and code the way it reads them', async () => {
  const shapes = await load('src/renderer/src/services/export/officeShapes.ts')
  const { keepCodeLines } = await load('src/renderer/src/services/export/officeDrawings.ts')
  const page = new window.DOMParser().parseFromString(
    '<table border="1"><tbody><tr><td style="width: 50px">a</td></tr></tbody></table>' +
      '<table><tbody><tr><td>none</td></tr></tbody></table>' +
      '<p><img src="a.png" width="1240" height="400"><img src="b.png" width="100"><img src="c.png"></p>' +
      '<p><span style="font-family: Arial, sans-serif">x</span></p>' +
      '<code language="python">def f():\n    return  1\n</code>',
    'text/html'
  )
  shapes.drawTableLines(page)
  shapes.sizePictures(page)
  shapes.firstFonts(page)
  keepCodeLines(page)
  const [lined, bare] = page.querySelectorAll('td')
  for (const part of [
    'width:50px',
    'border-top-width:1px',
    'border-left-style:solid',
    'border-right-color:#000000'
  ]) {
    assert.ok(lined.getAttribute('style').includes(part), part)
  }
  assert.equal(bare.getAttribute('style'), null)
  const [big, small, unknown] = page.querySelectorAll('img')
  assert.deepEqual([big.style.width, big.style.height], ['620px', '200px'])
  assert.equal(small.style.width, '100px')
  assert.equal(unknown.getAttribute('style'), null)
  assert.match(page.querySelector('span').getAttribute('style'), /^font-family: Arial;?$/)
  const code = page.body.lastElementChild
  assert.match(code.getAttribute('style'), /font-family:Consolas/)
  assert.equal(code.innerHTML, 'def f():<br>&nbsp;&nbsp;&nbsp;&nbsp;return&nbsp;&nbsp;1')
})
