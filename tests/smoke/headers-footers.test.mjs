/**
 * Gate: each page has the header and the footer it should have.
 *
 * CustomPaginationExtension/headersFooters.ts holds them. Here: the first page,
 * even pages, sections linked to the one before or not, removal, what is read
 * from a file, and the two side texts of older documents.
 *
 * Checked without starting the app.
 */

/* eslint-disable @typescript-eslint/explicit-function-return-type --
   plain .mjs: there is no type annotation syntax to satisfy this rule here. */

import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
let failures = 0
const check = (what, got, expected) => {
  if (JSON.stringify(got) === JSON.stringify(expected)) {
    console.log(`[headers-footers]   ok    ${what}`)
  } else {
    failures++
    console.error(
      `[headers-footers]   FAIL  ${what}\n                 expected ${JSON.stringify(expected)}, got ${JSON.stringify(got)}`
    )
  }
}

const outDir = mkdtempSync(path.join(tmpdir(), 'headers-footers-'))
const load = async (file) => {
  const outfile = path.join(outDir, `${path.basename(file, '.ts')}.mjs`)
  const build = spawnSync(
    path.join(repoRoot, 'node_modules', '.bin', 'esbuild'),
    [
      path.join(repoRoot, 'src/renderer/src', file),
      '--bundle',
      '--platform=node',
      '--format=esm',
      '--log-level=warning',
      "--banner:js=import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);",
      `--outfile=${outfile}`
    ],
    { encoding: 'utf-8' }
  )
  if (build.status !== 0) {
    console.error(build.stderr)
    process.exit(1)
  }
  return import(pathToFileURL(outfile).href)
}

const {
  NO_HEADERS_FOOTERS,
  hasHeadersFooters,
  isEmptyPart,
  partKey,
  partOf,
  readHeadersFooters,
  upgradeSideTexts,
  withLink,
  withPart,
  withoutEdge
} = await load('extensions/tiptap/CustomPaginationExtension/headersFooters.ts')

const pages = ['first', 'first', 'b', 'b', 'b'].map((section) => ({ section }))
const say = (text) => ({
  content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] }
})
const texts = (settings, edge = 'header') =>
  pages.map(
    (_, i) =>
      partOf(settings, edge, i + 1, pages).part?.content?.content?.[0]?.content?.[0]?.text ?? '-'
  )
const put = (settings, page, text) =>
  withPart(settings, partOf(settings, 'header', page, pages).key, say(text))

check('nothing at first', texts(NO_HEADERS_FOOTERS), ['-', '-', '-', '-', '-'])
const one = put(NO_HEADERS_FOOTERS, 2, 'A')
check('one for every page', texts(one), ['A', 'A', 'A', 'A', 'A'])
check('not in the footer', texts(one, 'footer'), ['-', '-', '-', '-', '-'])
check('a linked section changes the one before', texts(put(one, 4, 'B')), ['B', 'B', 'B', 'B', 'B'])

const own = put(withLink(one, 'header', 4, pages, false), 4, 'B')
check('a section with its own', texts(own), ['A', 'A', 'B', 'B', 'B'])
check('it is not linked', partOf(own, 'header', 3, pages).isLinked, false)
check('linked again', texts(withLink(own, 'header', 3, pages, true)), ['A', 'A', 'A', 'A', 'A'])
check('the first section has nothing to link to', withLink(one, 'header', 1, pages, true), one)

const first = { ...one, isFirstDifferent: true }
check('the first page of each section', texts(first), ['-', 'A', '-', 'A', 'A'])
check('is changed alone', texts(put(first, 1, 'F')), ['F', 'A', 'F', 'A', 'A'])
const even = put({ ...one, isEvenDifferent: true }, 2, 'E')
check('even pages', texts(even), ['A', 'E', 'A', 'E', 'A'])
check('turned off, they come back', texts({ ...even, isEvenDifferent: false }), texts(one))

check('no header left', texts(withoutEdge(own, 'header')), ['-', '-', '-', '-', '-'])
check(
  'an empty text is nothing',
  isEmptyPart({ content: { type: 'doc', content: [{ type: 'paragraph' }] } }),
  true
)
check('a line is something', isEmptyPart({ line: { style: 'solid', width: 1 } }), false)
check('has one', [hasHeadersFooters(one), hasHeadersFooters(NO_HEADERS_FOOTERS)], [true, false])

const key = partKey('first', 'footer', 'default')
const object = { id: 'a', x: 1, y: 2, width: 30, height: 40, shape: 'ellipse', fill: '#ff0000' }
const kept = readHeadersFooters({ parts: { [key]: { objects: [object, { x: 1 }, null] } } })
check('an object is read, junk is not', kept.parts[key].objects.length, 1)
check('twice is the same as once', readHeadersFooters(JSON.parse(JSON.stringify(kept))), kept)
const bad = readHeadersFooters({
  headerTop: -5,
  parts: {
    [key]: {
      objects: [
        { ...object, fill: 'url(//x)', picture: 'javascript:alert(1)', x: 1e9, width: NaN }
      ],
      line: { style: 'wave' }
    },
    other: {}
  }
})
check('only known keys', Object.keys(bad.parts), [key])
const [read] = bad.parts[key].objects
check('no address in a color', read.fill, undefined)
check('no script as a picture', read.picture, undefined)
check('no place out of reach', [read.x, read.width, bad.headerTop], [20000, 100, 0])
check('no unknown line', bad.parts[key].line, undefined)
check('not an object', readHeadersFooters('x'), NO_HEADERS_FOOTERS)

const old = upgradeSideTexts({
  headerLeft: '<p><b>Title</b> &amp; more</p><p>two</p>',
  headerRight: 'R',
  footerLeft: ''
})
const lines = old.headersFooters.parts[partKey('first', 'header', 'default')].content.content
check(
  'older texts become lines',
  lines.map((l) => [l.content[0].text, l.attrs?.textAlign ?? null]),
  [
    ['Title & more', null],
    ['two', null],
    ['R', 'right']
  ]
)
check('and leave their place', [old.headerLeft, old.headerRight], ['', ''])
const wordsOf = (headerLeft) =>
  Object.values(upgradeSideTexts({ headerLeft }).headersFooters.parts)[0].content.content.map(
    (l) => l.content[0].text
  )
check('what is written like a tag stays text', wordsOf('<p>&lt;b&gt; &amp;lt;<br>5 < 6</p>'), [
  '<b> &lt;',
  '5 < 6'
])
check('no tag is made from the rest of others', wordsOf('<scr<b>ipt>x'), ['ipt>x'])
check('nothing to upgrade', upgradeSideTexts({ headerLeft: '' }), { headerLeft: '' })

// ── Word ──
const { addHeadersFootersToDocx } = await load('services/export/docxHeadersFooters.ts')
const { default: JSZip } = await import('jszip')
const emptyDocx = () => {
  const zip = new JSZip()
  zip.file('[Content_Types].xml', '<Types xmlns="x"></Types>')
  zip.file('word/_rels/document.xml.rels', '<Relationships xmlns="x"></Relationships>')
  zip.file(
    'word/document.xml',
    '<w:document><w:body><w:sectPr><w:pgSz w:w="1"/><w:pgMar w:top="1" w:header="708"/></w:sectPr></w:body></w:document>'
  )
  return zip.generateAsync({ type: 'uint8array' })
}
const words = (text, attrs, marks) => ({
  type: 'doc',
  content: [{ type: 'paragraph', attrs, content: [{ type: 'text', text, marks }] }]
})
const box = { id: 'a', shape: 'ellipse', x: 10, y: 20, width: 100, height: 50, strokeWidth: 1 }
const inWord = async (settings) => {
  const file = await addHeadersFootersToDocx(
    await emptyDocx(),
    { looks: [], starts: [] },
    [{ section: 'first' }, { section: 'first' }],
    { settings, distances: { header: 40, footer: 20 } }
  )
  const zip = await JSZip.loadAsync(file)
  return (name) => zip.file(name)?.async('string') ?? null
}
const word = await inWord({
  isFirstDifferent: true,
  parts: {
    [partKey('first', 'header', 'default')]: {
      content: words('A & B', { textAlign: 'center' }, [
        { type: 'textStyle', attrs: { fontWeight: 'bold', fontSize: '20px', color: '#c00' } }
      ]),
      line: { style: 'double', width: 1 },
      objects: [
        { ...box, fill: '#00ff00', angle: 90, text: words('in it'), isInFront: true },
        { ...box, id: 'b', shape: 'rectangle', picture: 'data:image/png;base64,AAAA' }
      ]
    },
    [partKey('first', 'footer', 'first')]: { content: words('cover') }
  }
})
const body = await word('word/document.xml')
const header = await word('word/header-default.xml')
check(
  'Word: a header for the first page and one for the others',
  [...body.matchAll(/<w:(header|footer)Reference[^>]*w:type="(\w+)"/g)].map((m) => m[1] + m[2]),
  ['headerdefault', 'headerfirst', 'footerdefault', 'footerfirst']
)
check('Word: the title page', /<w:titlePg\/>/.test(body), true)
check(
  'Word: the distances',
  [/w:header="600"/.test(body), /w:footer="300"/.test(body), /708/.test(body)],
  [true, true, false]
)
check(
  'Word: the text and its style',
  ['A &#38; B', 'w:jc w:val="center"', '<w:b/>', 'w:val="CC0000"', 'w:sz w:val="30"'].filter(
    (part) => !header.includes(part)
  ),
  []
)
check('Word: the line', /<w:bottom w:val="double"/.test(header), true)
check(
  'Word: the shape, at its place on the page',
  [
    'prst="ellipse"',
    'rot="5400000"',
    'behindDoc="0"',
    '<wp:posOffset>95250</wp:posOffset>',
    '<wp:posOffset>190500</wp:posOffset>',
    'in it'
  ].filter((part) => !header.includes(part)),
  []
)
check(
  'Word: the picture',
  [
    /r:embed="rId1"/.test(header),
    /media\/edge-1\.png/.test(await word('word/_rels/header-default.xml.rels')),
    /Extension="png"/.test(await word('[Content_Types].xml'))
  ],
  [true, true, true]
)
check(
  'Word: only the first page has that footer',
  [
    /cover/.test(await word('word/footer-first.xml')),
    /cover/.test(await word('word/footer-default.xml'))
  ],
  [true, false]
)

rmSync(outDir, { recursive: true, force: true })
if (failures) {
  console.error(`[headers-footers] ${failures} failed`)
  process.exit(1)
}
console.log('[headers-footers] all passed')
