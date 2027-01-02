/** A shape of the text becomes a shape of Word at the same place, with its text. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { build } from 'esbuild'

const { outputFiles } = await build({
  entryPoints: ['src/renderer/src/services/export/docxShapes.ts'],
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'node',
  external: ['jszip']
})
const code = Buffer.from(outputFiles[0].contents).toString('base64')
const { drawMarks } = await import(`data:text/javascript;base64,${code}`)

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
