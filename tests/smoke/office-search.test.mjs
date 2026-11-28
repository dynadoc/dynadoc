#!/usr/bin/env node
// Search inside Word (.docx) and Excel (.xlsx) files (#136).
//
// Why this exists
//   The multi-file search skipped .docx and .xlsx files without a word: they
//   were not in the default include pattern, not in the list of text
//   extensions, and a zip has NUL bytes, so the binary check dropped them too.
//
//   This bundles src/main/search/officeText.ts (fflate and htmlparser2, no
//   Electron import) with esbuild, builds synthetic packages with fflate and
//   handwritten XML (no file from anyone's disk), and checks that the text
//   of every part is read, once, with a location, and that what must not be
//   read (deleted text, field codes, the VML copy of a text box, phonetic
//   hints) is not. It then runs the search of the main process over a folder
//   holding both packages, through src/main/search/officeSearch.ts.
//
// Usage
//   npm run test:smoke:office-search

/* eslint-disable @typescript-eslint/explicit-function-return-type --
   plain .mjs: there is no type annotation syntax to satisfy this rule here. */

import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(here, '..', '..')

const log = (...args) => console.log('[office-search]', ...args)
let failures = 0

function check(name, actual, expected) {
  const a = JSON.stringify(actual)
  const e = JSON.stringify(expected)
  if (a === e) {
    log(`  ok    ${name}`)
  } else {
    failures += 1
    console.error(`  FAIL  ${name}\n          expected ${e}\n          got      ${a}`)
  }
}

const work = mkdtempSync(path.join(tmpdir(), 'ddoc-office-search-'))
try {
  const entry = path.join(work, 'entry.ts')
  writeFileSync(
    entry,
    [
      `export * from ${JSON.stringify(path.join(repoRoot, 'src/main/search/officeText.ts'))}`,
      `export * from ${JSON.stringify(path.join(repoRoot, 'src/main/search/officeSearch.ts'))}`,
      `export * from ${JSON.stringify(path.join(repoRoot, 'src/main/search/officeCache.ts'))}`,
      `export * from ${JSON.stringify(path.join(repoRoot, 'src/main/search/officeWorker.ts'))}`,
      `export { searchInFiles } from ${JSON.stringify(path.join(repoRoot, 'src/main/search/fileSearch.ts'))}`,
      `export { zipSync, strToU8 } from 'fflate'`
    ].join('\n')
  )
  const compiled = path.join(work, 'office.mjs')
  const build = spawnSync(
    path.join(repoRoot, 'node_modules', '.bin', 'esbuild'),
    [
      entry,
      '--bundle',
      '--platform=node',
      '--format=esm',
      `--outfile=${compiled}`,
      `--alias:fflate=${path.join(repoRoot, 'node_modules', 'fflate')}`,
      `--alias:htmlparser2=${path.join(repoRoot, 'node_modules', 'htmlparser2')}`
    ],
    { encoding: 'utf8', cwd: repoRoot }
  )
  if (build.status !== 0) {
    console.error(`[office-search] FAIL: could not compile\n${build.stdout}${build.stderr}`)
    process.exit(1)
  }
  // The worker as the main process runs it: its own bundle, loaded by path.
  const workerFile = path.join(work, 'officeText.worker.cjs')
  const workerBuild = spawnSync(
    path.join(repoRoot, 'node_modules', '.bin', 'esbuild'),
    [
      path.join(repoRoot, 'src/main/workers/officeText.worker.ts'),
      '--bundle',
      '--platform=node',
      '--format=cjs',
      `--outfile=${workerFile}`
    ],
    { encoding: 'utf8', cwd: repoRoot }
  )
  if (workerBuild.status !== 0) {
    console.error(`[office-search] FAIL: could not compile the worker\n${workerBuild.stderr}`)
    process.exit(1)
  }
  const office = await import(`file://${compiled}`)
  const {
    extractOfficeText,
    searchOfficeFile,
    stripHeaderFooterCodes,
    searchInFiles,
    createOfficeWorkerExtractor,
    clearOfficeCache,
    officeCacheStats,
    zipSync,
    strToU8
  } = office

  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'
  const MC = 'xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"'
  const run = (text, bold = false) =>
    `<w:r>${bold ? '<w:rPr><w:b/></w:rPr>' : ''}<w:t xml:space="preserve">${text}</w:t></w:r>`
  const para = (...runs) => `<w:p>${runs.join('')}</w:p>`
  const textBox = (text) =>
    `<w:r><mc:AlternateContent>` +
    `<mc:Choice Requires="wps"><w:drawing><wps:wsp><wps:txbx><w:txbxContent>${para(run(text))}</w:txbxContent></wps:txbx></wps:wsp></w:drawing></mc:Choice>` +
    `<mc:Fallback><w:pict><v:shape><v:textbox><w:txbxContent>${para(run(text))}</w:txbxContent></v:textbox></v:shape></w:pict></mc:Fallback>` +
    `</mc:AlternateContent></w:r>`

  const docx = zipSync({
    '[Content_Types].xml': strToU8('<Types/>'),
    'word/document.xml': strToU8(
      `<?xml version="1.0" encoding="UTF-8"?><w:document ${W} ${MC}><w:body>` +
        para(run('Ac'), run('me Corp', true)) +
        para(run('Avant '), textBox('Boîte texte'), run(' après')) +
        para(run('Gardé '), `<w:del><w:r><w:delText>supprimé</w:delText></w:r></w:del>`) +
        para(
          `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText> PAGE </w:instrText></w:r>`,
          `<w:r><w:fldChar w:fldCharType="separate"/></w:r>`,
          run('3'),
          `<w:r><w:fldChar w:fldCharType="end"/></w:r>`
        ) +
        para(
          run('Ligne un'),
          '<w:r><w:br/></w:r>',
          run('ligne deux'),
          '<w:r><w:tab/></w:r>',
          run('R&amp;D')
        ) +
        `<w:tbl><w:tr><w:tc>${para(run('Cellule tableau'))}</w:tc></w:tr></w:tbl>` +
        `<w:p><w:r><w:pict><v:shape><v:textbox><w:txbxContent>${para(run('Ancienne zone'))}</w:txbxContent></v:textbox></v:shape></w:pict></w:r></w:p>` +
        `</w:body></w:document>`
    ),
    'word/header1.xml': strToU8(`<w:hdr ${W}>${para(run('Confidentiel société'))}</w:hdr>`),
    'word/footer1.xml': strToU8(`<w:ftr ${W}>${para(run('Pied unique'))}</w:ftr>`),
    'word/footnotes.xml': strToU8(
      `<w:footnotes ${W}><w:footnote w:type="separator" w:id="-1">${para('<w:r><w:separator/></w:r>')}</w:footnote>` +
        `<w:footnote w:id="1">${para(run('Note de bas'))}${para(run('Voir '), textBox('Encadr\u00e9 en note'))}</w:footnote></w:footnotes>`
    ),
    'word/endnotes.xml': strToU8(
      `<w:endnotes ${W}><w:endnote w:id="1">${para(run('Note de fin'))}</w:endnote></w:endnotes>`
    ),
    'word/comments.xml': strToU8(
      `<w:comments ${W}><w:comment w:id="0" w:author="A">${para(run('Remarque relecteur'))}</w:comment></w:comments>`
    ),
    'word/styles.xml': strToU8(
      `<w:styles ${W}>${para(run('Acme Corp in a style, not text'))}</w:styles>`
    )
  })

  log('docx')
  const doc = extractOfficeText(docx, 'docx')
  check('a docx is read', doc.ok, true)
  const find = (segments, needle) => segments.filter((s) => s.text.includes(needle))
  const labels = (segments, needle) => find(segments, needle).map((s) => s.label)
  check('a word split across runs is one paragraph', labels(doc.segments, 'Acme Corp'), [
    'body, paragraph 1'
  ])
  check('header', labels(doc.segments, 'Confidentiel société'), ['header 1, paragraph 1'])
  check('footer', labels(doc.segments, 'Pied unique'), ['footer 1, paragraph 1'])
  check('footnote', labels(doc.segments, 'Note de bas'), ['footnote 1, paragraph 1'])
  check('endnote', labels(doc.segments, 'Note de fin'), ['endnote 1, paragraph 1'])
  check('comment', labels(doc.segments, 'Remarque relecteur'), ['comment 0, paragraph 1'])
  check(
    'a text box stored as DrawingML and VML is read once, with its anchor',
    labels(doc.segments, 'Boîte texte'),
    ['text box 1 (body, paragraph 2), paragraph 1']
  )
  check(
    'the paragraph around a text box keeps its own text',
    find(doc.segments, 'Avant').map((s) => s.text),
    ['Avant  après']
  )
  check('a VML-only text box (older files) is read', labels(doc.segments, 'Ancienne zone'), [
    'text box 2 (body, paragraph 7), paragraph 1'
  ])
  check('deleted tracked text is not read', find(doc.segments, 'supprimé').length, 0)
  check(
    'field codes are not read, field results are',
    [find(doc.segments, 'PAGE').length, find(doc.segments, '3').length],
    [0, 1]
  )
  check(
    'breaks, tabs and entities',
    find(doc.segments, 'Ligne un')[0]?.text,
    'Ligne un\nligne deux\tR&D'
  )
  check('table cells are paragraphs of the body', labels(doc.segments, 'Cellule tableau'), [
    'body, paragraph 6'
  ])
  check('styles are not document text', find(doc.segments, 'in a style').length, 0)

  log('xlsx')
  const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"'
  const R = 'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'
  const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
  const xlsx = zipSync({
    '[Content_Types].xml': strToU8('<Types/>'),
    'xl/workbook.xml': strToU8(
      `<workbook ${NS} ${R}><sheets><sheet name="Données" sheetId="1" r:id="rId1"/></sheets>` +
        `<definedNames><definedName name="TauxTVA">Données!$B$1</definedName></definedNames></workbook>`
    ),
    'xl/_rels/workbook.xml.rels': strToU8(
      `<Relationships><Relationship Id="rId1" Type="${REL}/worksheet" Target="worksheets/sheet1.xml"/>` +
        `<Relationship Id="rId2" Type="${REL}/sharedStrings" Target="sharedStrings.xml"/></Relationships>`
    ),
    'xl/sharedStrings.xml': strToU8(
      `<sst ${NS}><si><r><t>Société </t></r><r><rPr><b/></rPr><t>générale</t></r></si>` +
        `<si><t>Tokyo</t><rPh sb="0" eb="1"><t>トウキョウ</t></rPh></si></sst>`
    ),
    'xl/worksheets/sheet1.xml': strToU8(
      `<worksheet ${NS} ${R}><sheetData>` +
        `<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1"><v>0.2</v></c><c r="C1" t="s"><v>1</v></c></row>` +
        `<row r="2"><c r="A2" t="inlineStr"><is><t>Chaîne en ligne</t></is></c><c r="B2" t="b"><v>1</v></c></row>` +
        `<row r="3"><c r="B3"><f>B1*TauxTVA</f><v>0.04</v></c></row>` +
        `<row r="4"><c r="B4"><f t="shared" ref="B4:B5" si="0">SUM(B1:B2)</f><v>1.2</v></c></row>` +
        `<row r="5"><c r="B5"><f t="shared" si="0"/><v>1.2</v></c></row>` +
        `<row r="6"><c r="A6" t="str"><f>"Total "&amp;A1</f><v>Total texte</v></c></row>` +
        `</sheetData><headerFooter><oddHeader>&amp;L&amp;"Arial,Bold"Confidentiel&amp;R&amp;P</oddHeader></headerFooter>` +
        `<drawing r:id="rId2"/></worksheet>`
    ),
    'xl/worksheets/_rels/sheet1.xml.rels': strToU8(
      `<Relationships><Relationship Id="rId1" Type="${REL}/comments" Target="../comments1.xml"/>` +
        `<Relationship Id="rId2" Type="${REL}/drawing" Target="../drawings/drawing1.xml"/>` +
        `<Relationship Id="rId3" Type="http://schemas.microsoft.com/office/2017/10/relationships/threadedComment" Target="../threadedComments/threadedComment1.xml"/></Relationships>`
    ),
    'xl/comments1.xml': strToU8(
      `<comments ${NS}><authors><author>A</author><author>tc={00000000-0000-0000-0000-000000000001}</author></authors><commentList><comment ref="B3" authorId="0"><text><r><t>Vérifier le taux</t></r></text></comment>` +
        `<comment ref="A1" authorId="1"><text><t>[Threaded comment]\n\nYour version of Excel allows you to read this threaded comment.\n\nComment:\n    Discussion fil</t></text></comment></commentList></comments>`
    ),
    'xl/threadedComments/threadedComment1.xml': strToU8(
      `<ThreadedComments><threadedComment ref="A1" id="{1}"><text>Discussion fil</text></threadedComment></ThreadedComments>`
    ),
    'xl/drawings/drawing1.xml': strToU8(
      `<xdr:wsDr xmlns:xdr="x" xmlns:a="a"><xdr:twoCellAnchor><xdr:sp><xdr:txBody><a:p><a:r><a:t>Zone </a:t></a:r><a:r><a:t>de texte</a:t></a:r></a:p></xdr:txBody></xdr:sp></xdr:twoCellAnchor></xdr:wsDr>`
    )
  })
  const book = extractOfficeText(xlsx, 'xlsx')
  check('an xlsx is read', book.ok, true)
  check('sheet name', labels(book.segments, 'Données').slice(0, 1), ['sheet name'])
  check('defined name', labels(book.segments, 'TauxTVA ='), ['defined name TauxTVA'])
  check('rich text split in two runs', labels(book.segments, 'Société générale'), ['Données!A1'])
  check('phonetic hints are not read', find(book.segments, 'トウ').length, 0)
  check('inline string', labels(book.segments, 'Chaîne en ligne'), ['Données!A2'])
  check('numbers as stored', labels(book.segments, '0.2'), ['Données!B1'])
  check(
    'booleans',
    find(book.segments, 'TRUE').map((s) => s.label),
    ['Données!B2']
  )
  check('formula', labels(book.segments, '=B1*TauxTVA'), ['Données!B3 (formula)'])
  check('a shared formula is reported on its master cell only', labels(book.segments, 'SUM('), [
    'Données!B4 (formula)'
  ])
  check('a formula string result', labels(book.segments, 'Total texte'), ['Données!A6'])
  check('comment', labels(book.segments, 'Vérifier le taux'), ['Données!B3 (comment)'])
  check('threaded comment', labels(book.segments, 'Discussion fil'), [
    'Données!A1 (threaded comment)'
  ])
  check(
    'header, codes removed',
    find(book.segments, 'Confidentiel').map((s) => [s.label, s.text]),
    [['Données (odd header)', 'Confidentiel']]
  )
  check('shape text', labels(book.segments, 'Zone de texte'), ['Données, shape 1, paragraph 1'])
  check(
    'header and footer codes',
    stripHeaderFooterCodes('&C&"Arial"&12Page &P of &N && co'),
    'Page of & co'
  )

  check(
    'a text box in a footnote is anchored in the footnote',
    labels(doc.segments, 'Encadr\u00e9 en note'),
    ['text box 1 (footnote 1, paragraph 2), paragraph 1']
  )
  check(
    'a threaded comment and its legacy copy for older Excel match once',
    labels(book.segments, 'Discussion fil'),
    ['Donn\u00e9es!A1 (threaded comment)']
  )

  const X = 'xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main"'
  const prefixed = zipSync({
    '_rels/.rels': strToU8(
      `<Relationships><Relationship Id="rId1" Type="${REL}/officeDocument" Target="book/main.xml"/></Relationships>`
    ),
    'book/main.xml': strToU8(
      `<x:workbook ${X} ${R}><x:sheets><x:sheet name="Pr\u00e9fixe" sheetId="1" r:id="rId1"/></x:sheets></x:workbook>`
    ),
    'book/_rels/main.xml.rels': strToU8(
      `<Relationships><Relationship Id="rId1" Type="${REL}/worksheet" Target="s1.xml"/><Relationship Id="rId2" Type="${REL}/sharedStrings" Target="strings.xml"/></Relationships>`
    ),
    'book/strings.xml': strToU8(
      `<x:sst ${X}><x:si><x:t>Valeur pr\u00e9fix\u00e9e</x:t></x:si></x:sst>`
    ),
    'book/s1.xml': strToU8(
      `<x:worksheet ${X}><x:sheetData><x:row r="1"><x:c r="A1" t="s"><x:v>0</x:v></x:c><x:c r="B1"><x:f>SUM(A1)</x:f></x:c></x:row></x:sheetData></x:worksheet>`
    )
  })
  const prefixedBook = extractOfficeText(prefixed, 'xlsx')
  check(
    'SpreadsheetML written with an x: prefix, workbook found through the package relationships',
    prefixedBook.segments?.map((s) => [s.label, s.text]),
    [
      ['sheet name', 'Pr\u00e9fixe'],
      ['Pr\u00e9fixe!A1', 'Valeur pr\u00e9fix\u00e9e'],
      ['Pr\u00e9fixe!B1 (formula)', '=SUM(A1)']
    ]
  )

  // A sheet name may contain "!": the cells of threaded comments must not be
  // parsed back out of the labels.
  const bang = zipSync({
    'xl/workbook.xml': strToU8(
      `<workbook ${NS} ${R}><sheets><sheet name="Q1!data" sheetId="1" r:id="rId1"/></sheets></workbook>`
    ),
    'xl/_rels/workbook.xml.rels': strToU8(
      `<Relationships><Relationship Id="rId1" Type="${REL}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`
    ),
    'xl/worksheets/sheet1.xml': strToU8(`<worksheet ${NS}><sheetData/></worksheet>`),
    'xl/worksheets/_rels/sheet1.xml.rels': strToU8(
      `<Relationships><Relationship Id="rId1" Type="${REL}/comments" Target="../comments1.xml"/>` +
        `<Relationship Id="rId2" Type="http://schemas.microsoft.com/office/2017/10/relationships/threadedComment" Target="../threadedComments/t1.xml"/></Relationships>`
    ),
    'xl/comments1.xml': strToU8(
      `<comments ${NS}><authors><author>tc={1}</author></authors><commentList><comment ref="A1" authorId="0"><text><t>[Threaded comment] Comment: Fil unique</t></text></comment></commentList></comments>`
    ),
    'xl/threadedComments/t1.xml': strToU8(
      `<ThreadedComments><threadedComment ref="A1" id="{1}"><text>Fil unique</text></threadedComment></ThreadedComments>`
    )
  })
  check(
    'a threaded comment matches once on a sheet whose name contains "!"',
    labels(extractOfficeText(bang, 'xlsx').segments, 'Fil unique'),
    ['Q1!data!A1 (threaded comment)']
  )

  // One sheet of 200 000 cells: past about 130 000, spreading the segments
  // into push() threw RangeError and the workbook was reported "not read".
  const rows = []
  for (let r = 1; r <= 20000; r += 1) {
    let cells = ''
    for (let c = 0; c < 10; c += 1)
      cells += `<c r="${'ABCDEFGHIJ'[c]}${r}"><v>${r * 10 + c}</v></c>`
    rows.push(`<row r="${r}">${cells}</row>`)
  }
  const large = zipSync({
    'xl/workbook.xml': strToU8(
      `<workbook ${NS} ${R}><sheets><sheet name="Large" sheetId="1" r:id="rId1"/></sheets></workbook>`
    ),
    'xl/_rels/workbook.xml.rels': strToU8(
      `<Relationships><Relationship Id="rId1" Type="${REL}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`
    ),
    'xl/worksheets/sheet1.xml': strToU8(
      `<worksheet ${NS}><sheetData>${rows.join('')}</sheetData></worksheet>`
    )
  })
  const largeBook = extractOfficeText(large, 'xlsx')
  check(
    'a sheet of 200 000 cells is read',
    [largeBook.ok, largeBook.segments?.length, labels(largeBook.segments ?? [], '199999')],
    [true, 200001, ['Large!J19999']]
  )

  log('limits and broken files')
  const withMedia = zipSync({
    'word/document.xml': strToU8(
      `<w:document ${W}><w:body>${para(run('Avec image'))}</w:body></w:document>`
    ),
    'word/media/image1.png': new Uint8Array(3 * 1024 * 1024)
  })
  check(
    'media is neither inflated nor counted against the limits',
    extractOfficeText(withMedia, 'docx', {
      maxTotalBytes: 1024 * 1024,
      maxEntryBytes: 1024 * 1024,
      maxEntries: 10
    }).ok,
    true
  )
  const notZip = extractOfficeText(strToU8('not a zip at all'), 'docx')
  check('a file that is not a package is refused, without throwing', notZip.ok, false)
  const bomb = zipSync({ 'word/document.xml': new Uint8Array(3 * 1024 * 1024) })
  check(
    'a package that unpacks past the limits is refused',
    extractOfficeText(bomb, 'docx', {
      maxTotalBytes: 1024 * 1024,
      maxEntryBytes: 1024 * 1024,
      maxEntries: 10
    }).ok,
    false
  )
  const brokenXml = zipSync({
    'word/document.xml': strToU8(
      `<w:document ${W}><w:body>${para(run('Encore lisible'))}<w:p><w:r>`
    )
  })
  check('unclosed XML still yields what it holds', extractOfficeText(brokenXml, 'docx').ok, true)

  log('search over a folder')
  const folder = path.join(work, 'folder')
  mkdirSync(folder)
  writeFileSync(path.join(folder, 'Contrat.docx'), docx)
  writeFileSync(path.join(folder, 'Budget.xlsx'), xlsx)
  const regex = /TauxTVA/gi
  const fromBook = searchOfficeFile(path.join(folder, 'Budget.xlsx'), xlsx, regex, 100)
  check(
    'TauxTVA matches the defined name and the formula',
    fromBook.matches.map((m) => m.location.label),
    ['defined name TauxTVA', 'Données!B3 (formula)']
  )
  const fromDoc = searchOfficeFile(path.join(folder, 'Contrat.docx'), docx, /acme corp/gi, 100)
  check(
    'a match carries its part, its label and its text around',
    [fromDoc.matches[0]?.location, fromDoc.matches[0]?.match, fromDoc.matches[0]?.after],
    [{ part: 'word/document.xml', label: 'body, paragraph 1' }, 'Acme Corp', '']
  )
  check(
    'a broken package reports why',
    searchOfficeFile('x.docx', strToU8('nope'), /a/g, 10).skipped !== undefined,
    true
  )
  check(
    'reaching the per-file cap exactly is not truncation',
    searchOfficeFile('b.xlsx', xlsx, /TauxTVA/g, 2).truncated,
    false
  )
  writeFileSync(path.join(folder, 'Broken.docx'), strToU8('not a package'))
  writeFileSync(path.join(folder, 'notes.md'), 'TauxTVA in a note')

  log('search: worker, cache, cancel')
  clearOfficeCache()
  const worker = createOfficeWorkerExtractor(workerFile)
  let extractions = 0
  const counted = (bytes, kind) => {
    extractions += 1
    return worker.extract(bytes, kind)
  }
  const payload = { rootPath: folder, query: 'TauxTVA', maxMatchesPerFile: 1 }
  const first = await searchInFiles(payload, { extractOffice: counted })
  check(
    'the folder search reads both packages in the worker and the text file',
    [first.ok, first.scannedFiles, first.files.map((f) => f.file).sort(), extractions],
    [true, 3, ['Budget.xlsx', 'notes.md'], 3]
  )
  check(
    'a per-file cap does not end the search: later files are still searched',
    first.files.find((f) => f.file === 'Budget.xlsx')?.items.length,
    1
  )
  check(
    'a broken package is listed as skipped, with its reason',
    first.skippedFiles.map((f) => [path.basename(f.path), f.reason.length > 0]),
    [['Broken.docx', true]]
  )
  const second = await searchInFiles({ ...payload, query: 'Acme Corp' }, { extractOffice: counted })
  check(
    'a new query over unchanged files extracts nothing again',
    [extractions, second.files.map((f) => f.file)],
    [3, ['Contrat.docx']]
  )
  check('the cache holds the three packages', officeCacheStats().files, 3)
  writeFileSync(path.join(folder, 'Contrat.docx'), docx)
  const later = new Date(Date.now() + 5000)
  const { utimesSync } = await import('node:fs')
  utimesSync(path.join(folder, 'Contrat.docx'), later, later)
  await searchInFiles({ ...payload, query: 'Acme Corp' }, { extractOffice: counted })
  check('a file saved again is extracted again', extractions, 4)

  clearOfficeCache()
  const signal = { aborted: false }
  let cancelExtractions = 0
  const cancelling = (bytes, kind) => {
    cancelExtractions += 1
    // A newer search starts while this extraction is in the worker.
    const inFlight = worker.extract(bytes, kind)
    signal.aborted = true
    worker.cancel()
    return inFlight
  }
  const stopped = await searchInFiles(payload, { extractOffice: cancelling, signal })
  check(
    'a cancelled search stops at the next file and says so',
    [stopped.cancelled, cancelExtractions],
    [true, 1]
  )
  check('a cancelled extraction is not cached', officeCacheStats().files, 0)
  const afterCancel = await searchInFiles(payload, { extractOffice: worker.extract })
  check('the worker starts again after a cancel', afterCancel.files.map((f) => f.file).sort(), [
    'Budget.xlsx',
    'notes.md'
  ])
  worker.dispose()

  // A worker file that is missing reports it later, as an error event: the
  // extraction must fall back to the main process, not fail every file.
  clearOfficeCache()
  const missing = createOfficeWorkerExtractor(path.join(work, 'no-such-worker.cjs'))
  const fallback = await searchInFiles(payload, { extractOffice: missing.extract })
  check(
    'without a worker file, packages are extracted in process',
    [fallback.files.map((f) => f.file).sort(), fallback.skippedFiles.map((f) => f.reason)],
    [['Budget.xlsx', 'notes.md'], [fallback.skippedFiles[0]?.reason]]
  )
  check(
    'and only the broken package is not read',
    fallback.skippedFiles.map((f) => path.basename(f.path)),
    ['Broken.docx']
  )
  missing.dispose()
} finally {
  rmSync(work, { recursive: true, force: true })
}

if (failures) {
  console.error(`[office-search] ${failures} check(s) failed`)
  process.exit(1)
}
log('all checks passed')
