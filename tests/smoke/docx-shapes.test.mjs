/** A shape of the text becomes a shape of Word at the same place, with its text. */
/* eslint-disable @typescript-eslint/explicit-function-return-type --
   plain .mjs: there is no type annotation syntax to satisfy this rule here. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { build } from 'esbuild'

const services = './src/renderer/src/services'
const { outputFiles } = await build({
  stdin: {
    contents: `import JSZip from 'jszip'
      export { JSZip }
      export * from '${services}/export/docxShapes'
      export * from '${services}/export/docxVml'`,
    resolveDir: process.cwd()
  },
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'browser'
})
const code = Buffer.from(outputFiles[0].contents).toString('base64')
const { JSZip, addShapesToDocx, drawMarks, vmlPath } = await import(
  `data:text/javascript;base64,${code}`
)

const shape = {
  id: 'a',
  preset: 'rightArrow',
  x: 96,
  y: 10,
  width: 200,
  height: 100,
  angle: 90,
  wrap: 'square',
  fill: '#ff0000',
  stroke: '#000000',
  text: {
    type: 'doc',
    content: [{ type: 'paragraph', content: [{ type: 'text', text: 'A & B' }] }]
  }
}
const run = (text) => `<w:r><w:rPr><w:b/></w:rPr><w:t xml:space="preserve">${text}</w:t></w:r>`

test('the mark becomes a drawing, and the words beside it stay', () => {
  const xml = drawMarks(`<w:p>${run('before')}${run('left DDOCSHAPE0X right')}</w:p>`, [shape])
  assert.ok(!xml.includes('DDOCSHAPE'))
  assert.match(xml, /<w:t xml:space="preserve">left <\/w:t><\/w:r><w:r><mc:AlternateContent>/)
  assert.match(
    xml,
    /<\/mc:AlternateContent><\/w:r><w:r><w:rPr><w:b\/><\/w:rPr><w:t xml:space="preserve"> right</
  )
  assert.match(xml, /prst="rightArrow"/)
  assert.match(xml, /rot="5400000"/)
  assert.match(xml, /<wp:posOffset>914400<\/wp:posOffset>/)
  assert.match(xml, /<wp:wrapSquare/)
  assert.match(xml, /A &#38; B/)
  assert.match(xml, /before/)
})

test('a shape in the line is inline, and one behind the text is behind it', () => {
  const inline = drawMarks(run('DDOCSHAPE0X'), [{ ...shape, wrap: 'inline' }])
  assert.match(inline, /<wp:inline/)
  const behind = drawMarks(run('DDOCSHAPE0X'), [{ ...shape, wrap: 'behind' }])
  assert.match(behind, /behindDoc="1"/)
})

// ── The form of older programs ───────────────────────────────────────────────

const count = (text, part) => text.split(part).length - 1

test('a shape is written in both forms, with the same text', async () => {
  const given = [
    { ...shape, isTextBox: true, preset: 'rect', angle: undefined },
    { ...shape, wrap: 'behind', order: 2, flipH: true },
    { ...shape, preset: 'line', text: undefined, wrap: 'inline', end: 'triangle', dash: 'dash' }
  ]
  const zip = new JSZip()
  const marks = given.map((_, i) => run(`DDOCSHAPE${i}X`)).join('')
  zip.file('word/document.xml', `<w:document><w:body><w:p>${marks}</w:p></w:body></w:document>`)
  const file = await addShapesToDocx(await zip.generateAsync({ type: 'uint8array' }), given)
  const body = await (await JSZip.loadAsync(file)).file('word/document.xml').async('string')
  assert.equal(count(body, '<mc:AlternateContent>'), 3)
  assert.equal(count(body, 'xmlns:v='), 1)
  const forms = [...body.matchAll(/<mc:Choice.*?<\/mc:Choice><mc:Fallback>.*?<\/mc:Fallback>/g)]
  assert.equal(forms.length, 3)
  const textIn = (xml) => /<w:txbxContent>.*?<\/w:txbxContent>/.exec(xml)?.[0]
  for (const [form] of forms.slice(0, 2)) {
    const [choice, fallback] = form.split('<mc:Fallback>')
    assert.match(textIn(choice), /A &#38; B/)
    assert.equal(textIn(fallback), textIn(choice))
  }
  const [box, arrow, line] = forms.map(([form]) => form.split('<mc:Fallback>')[1])
  assert.match(box, /<v:rect [^>]*margin-left:72pt;margin-top:7.5pt;width:150pt;height:75pt/)
  assert.match(box, /<w10:wrap type="square"\/>/)
  assert.match(arrow, /<v:shape [^>]*coordsize="20000,10000" path="m/)
  assert.match(arrow, /rotation:90;flip:x;z-index:-\d+;/)
  assert.ok(!line.includes('txbxContent'))
  assert.match(line, /filled="f"/)
  assert.match(line, /<v:stroke dashstyle="dash" endarrow="block"\/>/)
})

test('the curves and the arcs of a path are those of VML', () => {
  assert.equal(vmlPath('M0 0Q3 3 6 0Z'), 'm0,0c200,200,400,200,600,0xe')
  // The upper half of a circle, and a quarter of an ellipse the other way.
  assert.equal(vmlPath('M0 5A5 5 0 0 1 10 5'), 'm0,500wa0,0,1000,1000,0,500,1000,500e')
  assert.equal(vmlPath('M10 0A10 4 0 0 0 0 4'), 'm1000,0at0,0,2000,800,1000,0,0,400e')
})
