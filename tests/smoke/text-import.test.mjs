#!/usr/bin/env node
// Word (.docx) and OpenDocument (.odt) files read without an external converter.
//
// Usage
//   npm run test:smoke:text-import
//   node tests/smoke/text-import.test.mjs --write <folder>   keeps the two files

/* eslint-disable @typescript-eslint/explicit-function-return-type --
   plain .mjs: there is no type annotation syntax to satisfy this rule here. */

import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const source = path.join(repoRoot, 'src/renderer/src/services/conversion/textImport')
const work = fs.mkdtempSync(path.join(tmpdir(), 'ddoc-text-import-'))
let failures = 0
function has(name, html, ...parts) {
  const missing = parts.filter((part) => !html.includes(part))
  if (missing.length === 0) return console.log(`[text-import]   ok    ${name}`)
  failures += 1
  console.error(
    `[text-import]   FAIL  ${name}\n          missing ${missing.join('\n                  ')}`
  )
}
const lacks = (name, html, part) => has(name, html.includes(part) ? '' : 'absent', 'absent')

const entry = path.join(work, 'entry.ts')
fs.writeFileSync(
  entry,
  `export { zipSync, strToU8, unzipSync } from 'fflate'
   export * from ${JSON.stringify(path.join(source, 'odt'))}
   export * from ${JSON.stringify(path.join(source, 'docx'))}`
)
const bundle = path.join(work, 'import.cjs')
const built = spawnSync(
  path.join(repoRoot, 'node_modules/.bin/esbuild'),
  [entry, '--bundle', '--platform=node', '--format=cjs', `--outfile=${bundle}`],
  {
    encoding: 'utf8',
    shell: process.platform === 'win32',
    env: { ...process.env, NODE_PATH: path.join(repoRoot, 'node_modules') }
  }
)
if (built.status !== 0) throw new Error(built.stderr || String(built.error))

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64'
)

const odtStyles = `<office:document-styles><office:font-face-decls><style:font-face style:name="Liberation Serif" svg:font-family="'Liberation Serif'"/></office:font-face-decls>
<office:styles><style:default-style style:family="paragraph"><style:text-properties style:font-name="Liberation Serif" fo:font-size="12pt"/></style:default-style>
<style:style style:name="Standard" style:family="paragraph"/>
<style:style style:name="Heading_20_1" style:family="paragraph" style:parent-style-name="Standard"><style:text-properties fo:font-size="150%" fo:font-weight="bold"/></style:style></office:styles>
<office:automatic-styles><style:page-layout style:name="Mpm1"><style:page-layout-properties fo:page-width="21cm" fo:page-height="29.7cm" fo:margin-top="2cm" fo:margin-bottom="2cm" fo:margin-left="2.54cm" fo:margin-right="2.54cm"/></style:page-layout></office:automatic-styles>
<office:master-styles><style:master-page style:name="Standard" style:page-layout-name="Mpm1"/></office:master-styles></office:document-styles>`
const odtContent = `<?xml version="1.0"?><!-- c --><office:document-content><office:automatic-styles>
<style:style style:name="B" style:family="text"><style:text-properties fo:font-weight="bold" fo:color="#ff0000"/></style:style>
<style:style style:name="I" style:family="text"><style:text-properties fo:font-style="italic" style:text-underline-style="solid"/></style:style>
<style:style style:name="C" style:family="paragraph" style:parent-style-name="Standard"><style:paragraph-properties fo:text-align="center" fo:break-before="page"/></style:style>
<text:list-style style:name="L1"><text:list-level-style-number text:level="1"/><text:list-level-style-bullet text:level="2"/></text:list-style>
</office:automatic-styles><office:body><office:text>
<text:tracked-changes><text:p>Removed words</text:p></text:tracked-changes>
<text:h text:style-name="Heading_20_1" text:outline-level="1">Report title</text:h>
<text:p text:style-name="Standard">Plain <text:span text:style-name="B">bold</text:span> &amp; <text:span text:style-name="I">italic</text:span><text:s text:c="3"/>end &lt;b&gt; caf&#233;<text:line-break/>next<text:note text:note-class="footnote"><text:note-citation>1</text:note-citation><text:note-body><text:p>The note.</text:p></text:note-body></text:note></text:p>
<text:p text:style-name="C">Centered <text:a xlink:href="https://example.com/?a=1&amp;b=2">link</text:a> <text:a xlink:href="javascript:alert(1)">bad link</text:a></text:p>
<text:list text:style-name="L1"><text:list-item><text:p>One</text:p><text:list><text:list-item><text:p>Inside</text:p></text:list-item></text:list></text:list-item><text:list-item><text:p>Two</text:p></text:list-item></text:list>
<table:table><table:table-column/><table:table-header-rows><table:table-row><table:table-cell table:number-columns-spanned="2"><text:p>Head</text:p></table:table-cell><table:covered-table-cell/></table:table-row></table:table-header-rows><table:table-row><table:table-cell><text:p>A2</text:p></table:table-cell><table:table-cell><text:p>B2</text:p></table:table-cell></table:table-row></table:table>
<text:p>Before<draw:frame svg:width="5cm"><draw:image xlink:href="Pictures/a.png"/><svg:title>A photo</svg:title></draw:frame>after</text:p>
<text:p>Last line.</text:p></office:text></office:body></office:document-content>`

const run = (text, properties = '') =>
  `<w:r><w:rPr>${properties}</w:rPr><w:t xml:space="preserve">${text}</w:t></w:r>`
const item = (text, level, id = 1) =>
  `<w:p><w:pPr><w:numPr><w:ilvl w:val="${level}"/><w:numId w:val="${id}"/></w:numPr></w:pPr>${run(text)}</w:p>`
const cell = (text, properties = '') =>
  `<w:tc><w:tcPr>${properties}</w:tcPr><w:p>${run(text)}</w:p></w:tc>`
const docxDocument = `<w:document><w:body>
<w:p><w:pPr><w:pStyle w:val="Berschrift1"/></w:pPr>${run('Report title')}</w:p>
<w:p>${run('Plain ')}${run('bold', '<w:b/><w:color w:val="FF0000"/>')}${run(' &amp; ')}${run('italic', '<w:i/><w:u w:val="single"/>')}${run(' &lt;b&gt; café 日本')}<w:r><w:footnoteReference w:id="2"/></w:r><w:del><w:r><w:delText>Removed words</w:delText></w:r></w:del><w:ins>${run(' inserted')}</w:ins></w:p>
<w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:hyperlink r:id="rId2">${run('link')}</w:hyperlink><w:hyperlink r:id="rId3">${run('bad link')}</w:hyperlink></w:p>
<w:p><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText> PAGE </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>${run('7')}<w:r><w:fldChar w:fldCharType="end"/></w:r></w:p>
${item('One', 0)}${item('Inside', 1)}${item('Two', 0)}${item('Dot', 0, 2)}
<w:tbl><w:tr>${cell('Tall', '<w:vMerge w:val="restart"/>')}${cell('Wide', '<w:gridSpan w:val="2"/>')}</w:tr><w:tr>${cell('', '<w:vMerge/>')}${cell('B2')}${cell('C2')}</w:tr></w:tbl>
<w:p>${run('Before')}<w:r><w:drawing><wp:inline><wp:extent cx="1905000" cy="952500"/><wp:docPr descr="A photo"/><a:graphic><a:blip r:embed="rId1"/></a:graphic></wp:inline></w:drawing></w:r>${run('after')}</w:p>
<w:p><w:r><w:br w:type="page"/></w:r>${run('Last line.')}</w:p>
<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1800"/></w:sectPr></w:body></w:document>`
const relationship = (id, type, target) =>
  `<Relationship Id="${id}" Type="http://x/${type}" Target="${target}"/>`

try {
  const { readDocx, readOdt, strToU8, unzipSync, zipSync } = createRequire(import.meta.url)(bundle)
  const pack = (parts) =>
    zipSync(
      Object.fromEntries(
        Object.entries(parts).map(([name, part]) => [
          name,
          typeof part === 'string' ? strToU8(part) : new Uint8Array(part)
        ])
      )
    )
  const odt = pack({
    mimetype: 'application/vnd.oasis.opendocument.text',
    'content.xml': odtContent,
    'styles.xml': odtStyles,
    'Pictures/a.png': PNG,
    'META-INF/manifest.xml': '<manifest:manifest/>'
  })
  const docx = pack({
    '[Content_Types].xml': '<Types/>',
    '_rels/.rels': `<Relationships>${relationship('rId1', 'officeDocument', 'word/document.xml')}</Relationships>`,
    'word/document.xml': docxDocument,
    'word/_rels/document.xml.rels': `<Relationships>${relationship('rId1', 'image', 'media/a.png')}${relationship('rId2', 'hyperlink', 'https://example.com/?a=1&amp;b=2')}${relationship('rId3', 'hyperlink', 'javascript:alert(1)')}</Relationships>`,
    'word/styles.xml': `<w:styles><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri"/><w:sz w:val="22"/></w:rPr></w:rPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Standard"><w:name w:val="Normal"/></w:style><w:style w:type="paragraph" w:styleId="Berschrift1"><w:name w:val="heading 1"/><w:basedOn w:val="Standard"/><w:rPr><w:sz w:val="32"/></w:rPr></w:style></w:styles>`,
    'word/numbering.xml': `<w:numbering><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:numFmt w:val="decimal"/></w:lvl><w:lvl w:ilvl="1"><w:numFmt w:val="bullet"/></w:lvl></w:abstractNum><w:abstractNum w:abstractNumId="1"><w:lvl w:ilvl="0"><w:numFmt w:val="bullet"/></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num></w:numbering>`,
    'word/footnotes.xml': `<w:footnotes><w:footnote w:id="2"><w:p>${run('The note.')}</w:p></w:footnote></w:footnotes>`,
    'word/media/a.png': PNG
  })
  const keep = process.argv[2] === '--write' && process.argv[3]
  if (keep) {
    fs.writeFileSync(path.join(keep, 'rich.odt'), odt)
    fs.writeFileSync(path.join(keep, 'rich.docx'), docx)
  }

  for (const [type, { html, images, page }] of [
    ['odt', readOdt(unzipSync(odt), '/f/')],
    ['docx', readDocx(unzipSync(docx), '/f/')]
  ]) {
    const text = html.replace(/<span[^>]*>|<\/span>/g, '')
    const isOdt = type === 'odt'
    has(
      `${type}: a heading with its size`,
      html,
      '<h1>',
      isOdt ? 'font-size: 18pt' : 'font-size: 16pt'
    )
    has(`${type}: the font`, html, isOdt ? 'font-family: Liberation Serif' : 'font-family: Calibri')
    has(`${type}: bold, italic, colour`, text, '<strong>bold</strong>', '<em><u>italic</u></em>')
    has(`${type}: the colour`, html.toLowerCase(), 'color: #ff0000')
    has(`${type}: characters of HTML are text`, text, '&lt;b&gt; café')
    has(`${type}: alignment`, html, 'text-align: center')
    has(`${type}: a link`, text, '<a href="https://example.com/?a=1&amp;b=2">link</a>')
    lacks(`${type}: not one that runs a script`, html, 'javascript:')
    lacks(`${type}: removed text stays out`, html, 'Removed words')
    has(
      `${type}: lists in lists`,
      text,
      '<ol><li><p>One</p><ul><li><p>Inside</p></li></ul></li><li><p>Two</p></li></ol>'
    )
    has(
      `${type}: a picture between two paragraphs`,
      text,
      '<p>Before</p><img src="/f/image1.png" alt="A photo"',
      '><p>after</p>'
    )
    has(`${type}: the note`, text, '<sup>1</sup>', '<p>The note.</p>')
    has(`${type}: a page break`, html, 'data-page-break')
    has(
      `${type}: one picture, the page`,
      JSON.stringify([images.length, Math.round(page.pageWidth), Math.round(page.pageHeight)]),
      '[1,794,1123]'
    )
    if (isOdt) has('odt: a table', text, '<th colspan="2"><p>Head</p></th>', '<td><p>B2</p></td>')
    else {
      has(
        'docx: a table',
        text,
        '<td rowspan="2"><p>Tall</p></td><td colspan="2"><p>Wide</p></td></tr><tr><td><p>B2</p>'
      )
      has('docx: another list', text, '</ol><ul><li><p>Dot</p></li></ul>')
      has('docx: a field shows its result', text, '<p>7</p>', ' inserted')
      lacks('docx: not its code', html, 'PAGE')
    }
  }
  let message = ''
  try {
    readOdt(
      unzipSync(
        pack({ 'content.xml': 'x', 'META-INF/manifest.xml': '<manifest:encryption-data/>' })
      ),
      ''
    )
  } catch (error) {
    message = error.message
  }
  has('odt: a password is said', message, 'password')

  if (failures > 0) {
    console.error(`\n[text-import] FAIL: ${failures} check(s) failed\n`)
    process.exitCode = 1
  } else console.log('[text-import] OK')
} finally {
  fs.rmSync(work, { recursive: true, force: true })
}
