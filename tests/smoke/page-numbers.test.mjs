/**
 * Gate: page numbers are what was asked for, on the pages it was asked for.
 *
 * CustomPaginationExtension/pageNumbers.ts holds the settings and works out the
 * label of each page. Here: no number until one is added, the formats, "from
 * this page", "this section", removal from some pages, the count that starts
 * again, inside and outside, chapters, and the files of older versions, which
 * all have a "{page}" that nobody asked for.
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
    console.log(`[page-numbers]   ok    ${what}`)
  } else {
    failures++
    console.error(
      `[page-numbers]   FAIL  ${what}\n                 expected ${JSON.stringify(expected)}, got ${JSON.stringify(got)}`
    )
  }
}

const outDir = mkdtempSync(path.join(tmpdir(), 'page-numbers-'))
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

const m = await load('extensions/tiptap/CustomPaginationExtension/pageNumbers.ts')
const { addHeadersFootersToDocx } = await load('services/export/docxHeadersFooters.ts')

const pagesOf = (count, sections = {}) => {
  let section = m.FIRST_SECTION
  return Array.from({ length: count }, (_value, i) => ({
    section: (section = sections[i + 1] ?? section)
  }))
}
const shown = (numbers, pages, edge = 'footer') =>
  m.labelPages(numbers, pages).map((label) => label[edge]?.text ?? '')
const plain = { align: 'center', format: 'decimal' }
const everywhere = m.withLook(m.NO_PAGE_NUMBERS, m.WHOLE_DOCUMENT, 'footer', plain)

// ── Formats ──
check('no number until one is added', shown(m.NO_PAGE_NUMBERS, pagesOf(2)), ['', ''])
const written = (format, values) =>
  values.map((value) => m.pageNumberText({ align: 'left', format }, value, 12))
for (const [format, values, texts] of [
  ['decimal', [1, 12], ['1', '12']],
  ['dash', [3], ['- 3 -']],
  ['long-dash', [3], ['— 3 —']],
  ['upper-roman', [4, 1999], ['IV', 'MCMXCIX']],
  ['lower-roman', [9], ['ix']],
  ['page', [2], ['Page 2']],
  ['page-of', [2], ['Page 2 of 12']],
  ['slash', [2], ['2 / 12']],
  ['full-width', [10], ['１０']],
  ['circled', [1, 20, 51], ['①', '⑳', '51']],
  ['ideographic', [21], ['二十一']],
  ['upper-alpha', [1, 27], ['A', 'AA']],
  ['lower-alpha', [26], ['z']],
  ['stems', [1, 10, 11], ['甲', '癸', '11']],
  ['branches', [12], ['亥']],
  ['legal', [13], ['拾参']],
  ['aiueo', [1, 46], ['ア', 'ン']],
  ['iroha', [1, 47], ['イ', 'ス']],
  [
    'ordinal',
    [1, 2, 3, 4, 11, 12, 13, 21, 112],
    ['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '112th']
  ],
  ['words', [1, 40, 121], ['One', 'Forty', 'One hundred twenty-one']],
  [
    'ordinal-words',
    [1, 12, 20, 33, 100],
    ['First', 'Twelfth', 'Twentieth', 'Thirty-third', 'One hundredth']
  ]
]) {
  check(`format ${format}`, written(format, values), texts)
}
check('an unknown format is 1, 2, 3', written('nonsense', [5]), ['5'])
check('0 is written in digits', written('upper-roman', [0]), ['0'])
check(
  'the list of formats shows examples',
  ['decimal', 'dash', 'page-of', 'slash', 'words'].map((id) =>
    m.formatExample(m.formatOf(id), m.formatOf(id).text)
  ),
  ['1, 2, 3 ...', '- 1 -, - 2 -, - 3 - ...', 'Page 1 of x', '1 / x', 'One, Two, Three ...']
)

// ── Which pages ──
const roman = { align: 'right', format: 'lower-roman' }
const fromThree = m.withLook(everywhere, { page: 3 }, 'footer', roman)
check('from page 3: the pages before keep theirs', shown(fromThree, pagesOf(5)), [
  '1',
  '2',
  'iii',
  'iv',
  'v'
])
check(
  'for the whole document again: one setting',
  m.withLook(fromThree, m.WHOLE_DOCUMENT, 'footer', plain).looks.length,
  1
)
check(
  'the top and the bottom are apart',
  [
    shown(m.withLook(everywhere, m.WHOLE_DOCUMENT, 'header', roman), pagesOf(2), 'header'),
    shown(m.withLook(everywhere, m.WHOLE_DOCUMENT, 'header', roman), pagesOf(2))
  ],
  [
    ['i', 'ii'],
    ['1', '2']
  ]
)
const sections = pagesOf(5, { 3: 'b', 5: 'c' })
check('one section', shown(m.withLook(everywhere, { section: 'b' }, 'footer', roman), sections), [
  '1',
  '2',
  'iii',
  'iv',
  '5'
])
check(
  'only from page 3',
  shown(m.withLook(m.NO_PAGE_NUMBERS, { page: 3 }, 'footer', plain), pagesOf(4)),
  ['', '', '3', '4']
)

check('not on this page', shown(m.withoutNumbers(everywhere, { page: 1, to: 1 }), pagesOf(3)), [
  '',
  '2',
  '3'
])
check('not up to page 2', shown(m.withoutNumbers(everywhere, { page: 1, to: 2 }), pagesOf(3)), [
  '',
  '',
  '3'
])
check('not from page 2', shown(m.withoutNumbers(everywhere, { page: 2 }), pagesOf(3)), [
  '1',
  '',
  ''
])
check('not in a section', shown(m.withoutNumbers(everywhere, { section: 'b' }), sections), [
  '1',
  '2',
  '',
  '',
  '5'
])
check('none at all leaves nothing behind', m.withoutNumbers(fromThree, m.WHOLE_DOCUMENT).looks, [])

// ── The count ──
const pages = pagesOf(5)
const restarted = m.withStart(everywhere, { page: 3 }, 1, pages)
check('starts again on page 3', shown(restarted, pages), ['1', '2', '1', '2', '3'])
check('starts at 5', shown(m.withStart(everywhere, m.WHOLE_DOCUMENT, 5, pages), pages), [
  '5',
  '6',
  '7',
  '8',
  '9'
])
check('starts at 0', shown(m.withStart(everywhere, m.WHOLE_DOCUMENT, 0, pages), pages)[0], '0')
check('goes on again', shown(m.withStart(restarted, { page: 3 }, null, pages), pages), [
  '1',
  '2',
  '3',
  '4',
  '5'
])
check(
  'a section starts again wherever it is',
  [sections, pagesOf(4, { 2: 'b' })].map((at) =>
    shown(m.withStart(everywhere, { section: 'b' }, 1, sections), at)
  ),
  [
    ['1', '2', '1', '2', '3'],
    ['1', '1', '2', '3']
  ]
)
check(
  'a page that is hidden counts',
  shown(m.withoutNumbers(restarted, { page: 3, to: 3 }), pages),
  ['1', '2', '', '2', '3']
)
check(
  'what page 3 starts with',
  [m.startAt(restarted, 3, pages), m.startAt(restarted, 2, pages)],
  [1, undefined].map((v) => v ?? null)
)

// ── Places and chapters ──
check(
  'inside and outside',
  [1, 2].map((page) => [
    m.sideOf('inside', page),
    m.sideOf('outside', page),
    m.sideOf('center', page)
  ]),
  [
    ['left', 'right', 'center'],
    ['right', 'left', 'center']
  ]
)
const chaptered = m.withLook(m.NO_PAGE_NUMBERS, m.WHOLE_DOCUMENT, 'footer', {
  ...plain,
  chapter: { level: 1, separator: '-' }
})
check(
  'with the chapter, once there is one',
  shown(
    chaptered,
    [0, 1, 2].map((n) => ({ section: 'first', chapters: { 1: n } }))
  ),
  ['1', '1-2', '2-3']
)

// ── Files ──
check(
  'what is written is read again',
  m.readPageNumbers(JSON.parse(JSON.stringify(restarted))),
  restarted
)
check(
  'what is not understood is left out',
  m.readPageNumbers({ looks: [{ edge: 'side' }, null, 4], starts: 'x' }),
  m.NO_PAGE_NUMBERS
)
check(
  'a style cannot hold more than its value',
  m.readPageNumbers({
    looks: [
      {
        scope: { page: 1 },
        edge: 'footer',
        look: { align: 'x', format: 'y', color: 'red;position:fixed', size: 1e9 }
      }
    ]
  }).looks[0].look,
  plain
)
const old = m.upgradePageSettings({ headerRight: '{page}', headerLeft: 'Title', marginTop: 9 })
check(
  'the number of older files goes, the rest stays',
  [old.headerRight, old.headerLeft, old.marginTop, old.pageNumbers],
  ['', 'Title', 9, m.NO_PAGE_NUMBERS]
)
const asked = m.upgradePageSettings({ footerRight: 'Page {page}' })
check(
  'one added from the old menu stays',
  [asked.footerRight, shown(asked.pageNumbers, pagesOf(2))],
  ['', ['Page 1', 'Page 2']]
)
check('twice is the same as once', m.upgradePageSettings(asked), asked)

// ── Word ──
const { default: JSZip } = await import('jszip')
const docx = async () => {
  const zip = new JSZip()
  zip.file(
    '[Content_Types].xml',
    '<Types xmlns="x"><Override PartName="/word/document.xml" ContentType="y"/></Types>'
  )
  zip.file('word/_rels/document.xml.rels', '<Relationships xmlns="x"></Relationships>')
  zip.file(
    'word/document.xml',
    '<w:document><w:body><w:p/><w:sectPr><w:pgSz w:w="1"/><w:pgMar w:top="1"/><w:cols/></w:sectPr></w:body></w:document>'
  )
  return zip.generateAsync({ type: 'uint8array' })
}
const inWord = async (numbers, layout) => {
  const zip = await JSZip.loadAsync(await addHeadersFootersToDocx(await docx(), numbers, layout))
  const read = (name) => zip.file(name)?.async('string') ?? null
  return {
    read,
    names: Object.keys(zip.files).filter((name) => /header|footer/.test(name)),
    body: await read('word/document.xml')
  }
}
const word = await inWord(
  m.withStart(
    m.withLook(m.NO_PAGE_NUMBERS, m.WHOLE_DOCUMENT, 'footer', {
      align: 'right',
      format: 'page-of',
      size: 9,
      bold: true,
      color: '#ff0000'
    }),
    m.WHOLE_DOCUMENT,
    5,
    pages
  ),
  pages
)
const footer = await word.read(word.names[0])
check(
  'Word: one footer, with fields',
  [
    word.names.length,
    /instr=" PAGE "/.test(footer),
    /instr=" NUMPAGES "/.test(footer),
    /w:jc w:val="right"/.test(footer),
    /w:sz w:val="18"/.test(footer),
    /w:color w:val="FF0000"/.test(footer)
  ],
  [1, true, true, true, true, true]
)
check(
  'Word: the section points to it, in the order of the schema',
  /<w:sectPr><w:footerReference [^>]*w:type="default"[^>]*\/><w:pgSz [^>]*\/><w:pgMar [^>]*\/><w:pgNumType w:start="5"\/><w:cols\/><\/w:sectPr>/.test(
    word.body
  ),
  true
)
const cover = await inWord(m.withoutNumbers(everywhere, { page: 1, to: 1 }), pages)
check(
  'Word: not on the first page',
  [/<w:titlePg\/>/.test(cover.body), /w:type="first"/.test(cover.body)],
  [true, true]
)
const mirrored = await inWord(
  m.withLook(m.NO_PAGE_NUMBERS, m.WHOLE_DOCUMENT, 'header', {
    align: 'outside',
    format: 'upper-roman'
  }),
  pages
)
check(
  'Word: outside is odd and even',
  [
    /w:type="even"/.test(mirrored.body),
    /w:fmt="upperRoman"/.test(mirrored.body),
    /evenAndOddHeaders/.test(await mirrored.read('word/settings.xml'))
  ],
  [true, true, true]
)
const none = await docx()
check(
  'Word: nothing to add, the same file',
  (await addHeadersFootersToDocx(none, m.NO_PAGE_NUMBERS, pages)) === none,
  true
)

rmSync(outDir, { recursive: true, force: true })
if (failures) {
  console.error(`[page-numbers] ${failures} failed`)
  process.exit(1)
}
console.log('[page-numbers] all passed')
