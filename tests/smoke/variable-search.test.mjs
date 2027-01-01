/**
 * Gate: "Find Variable Usages" finds the chips of a variable, and only them.
 *
 * Variable mode used to search the text "{{client}}", which no saved document
 * contains, so it never found anything (dynadoc#139). This compiles the
 * main-process module that looks the chips up in the saved HTML.
 *
 * Also "Suggest variables" (dynadoc#146): the values that repeat across
 * documents, and reading a packed document without unpacking it.
 */

/* eslint-disable @typescript-eslint/explicit-function-return-type --
   plain .mjs: there is no type annotation syntax to satisfy this rule here. */

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { buffer } from 'node:stream/consumers'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import yazl from 'yazl'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const suggestions = 'src/renderer/src/extensions/tiptap/CustomVarExtension/suggestions'
const TAG = '[variable-search]'

let failures = 0
const check = (what, got, expected) => {
  if (JSON.stringify(got) === JSON.stringify(expected)) {
    console.log(`${TAG}   ok    ${what}`)
    return
  }
  failures++
  console.error(
    `${TAG}   FAIL  ${what}\n          expected ${JSON.stringify(expected)}, got ${JSON.stringify(got)}`
  )
}

const outDir = mkdtempSync(path.join(tmpdir(), 'variable-search-'))
try {
  const outfile = path.join(outDir, 'bundle.mjs')
  await build({
    absWorkingDir: repoRoot,
    stdin: {
      resolveDir: repoRoot,
      contents: [
        `export * from './src/main/search/variableSearch.ts'`,
        `export * from './src/main/search/packedDocument.ts'`,
        `export * from './${suggestions}/documentText.ts'`,
        `export * from './${suggestions}/findCandidates.ts'`
      ].join('\n')
    },
    bundle: true,
    platform: 'node',
    format: 'esm',
    // Packages written for require() ask for Node's own modules with it.
    banner: {
      js: `import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);`
    },
    logLevel: 'error',
    outfile
  })
  const {
    canHoldVariables,
    extractTextBlocks,
    findVariableCandidates,
    findVariableUsages,
    normalizeVariableQuery,
    readPackedDocument,
    suggestVariableNames
  } = await import(pathToFileURL(outfile).href)

  const chip = (name, inside = `{${name}}`) =>
    `<span name="${name}" value="ACME" class="variable-chip" data-variable="${name}">${inside}</span>`
  const find = (html, query = 'client') =>
    findVariableUsages(html, normalizeVariableQuery(query)).map((usage) => usage.match)

  const page =
    `<style>.client { color: red }</style><p>Le client ${chip('client')} et ${chip('clients')}</p>` +
    `<p>R&amp;D <strong>pour ${chip('client')}</strong>, client.</p>`

  for (const query of ['client', '@client', '{client}', '{{client}}', ' {{ @Client }} ']) {
    check(`"${query}" finds the two chips`, find(page, query), ['@client', '@client'])
  }
  check('another variable is not a match', find(page, 'clients'), ['@clients'])
  check('part of a name is not a match', find(page, 'clie'), [])
  for (const query of ['', '@', '{}', '{{ }}'])
    check(`"${query}" finds nothing`, find(page, query), [])

  const [first, second] = findVariableUsages(page, 'client')
  check('the first result reads like the document', first, {
    line: 1,
    column: 11,
    length: 7,
    preview: 'Le client @client et @clients',
    before: 'Le client ',
    match: '@client',
    after: ' et @clients'
  })
  check(
    'the second one is on its own line, across formatting',
    [second.line, second.preview],
    [2, 'R&D pour @client, client.']
  )

  check('the older <var> form', find('<p><var name="client" value="A"></var></p>'), ['@client'])
  check(
    'a name with accents and entities',
    find(`<p>${chip('Société R&amp;D')}</p>`, 'société r&d'),
    ['@Société R&D']
  )
  check(
    'a chip inside a second span counts once',
    find(`<p>${chip('client', chip('client'))}</p>`),
    ['@client']
  )
  check(
    'so does one with text typed in that span',
    find(`<p>${chip('client', `${chip('client')} et la suite`)}</p>`),
    ['@client']
  )
  check(
    'the attributes on other text are not a chip',
    find(`<p>${chip('client', 'suite')}</p>`),
    []
  )
  check('nor is markup inside a style or a script', find(`<script>${chip('client')}</script>`), [])
  check('no more than the limit', findVariableUsages(page, 'client', 1), [first])

  // The search runs in the main process: twice the text must take about twice
  // the time, not four times, or a large document freezes the app. The ratio,
  // not the duration, so a slow machine does not fail it.
  const paragraph = `<p>${'lorem ipsum '.repeat(30)}</p>`
  const documents = {
    'text around one chip': (count) => paragraph.repeat(count) + chip('client'),
    'a chip per paragraph': (count) => `<p>x ${chip('client')}</p>`.repeat(count * 3),
    'one long line of chips': (count) => `x ${chip('client')}`.repeat(count * 3)
  }
  for (const [what, make] of Object.entries(documents)) {
    const time = (html) => {
      const runs = [1, 2, 3].map(() => {
        const start = performance.now()
        findVariableUsages(html, 'client', 301)
        return performance.now() - start
      })
      return Math.min(...runs)
    }
    time(make(1000))
    const ratio = time(make(16000)) / time(make(2000))
    check(
      `${what}: 8 times the size, not 25 times the time (${ratio.toFixed(1)})`,
      ratio < 25,
      true
    )
  }

  check(
    'only HTML documents are read',
    ['a/index.html', 'a/b.HTM', 'a/index.sddoc', 'vars.json', 'notes.md'].map(canHoldVariables),
    [true, true, true, false, false]
  )

  const suggest = (pages, options) =>
    findVariableCandidates(
      pages.map((html, index) => ({ id: `doc${index + 1}`, blocks: extractTextBlocks(html) })),
      options
    )
  const brief = (candidates) =>
    candidates.map(({ text, count, documents }) => [text, count, documents.length])
  const value = (candidates, text) => candidates.find((candidate) => candidate.text === text)

  const contracts = [
    `<p>Le contrat de ACME SARL, situé Rue 12, 69000 Lyon.</p><p>Signé par ACME SARL</p>`,
    `<h1>Facture</h1><ul><li>ACME SARL</li><li>Rue 12, 69000 Lyon</li></ul>`,
    `<table><tr><td>Vendu à <b>ACME SARL</b></td><td>Rue 12, 69000 Lyon</td></tr></table>`
  ]
  check('repeats, by documents then occurrences', brief(suggest(contracts)), [
    ['ACME SARL', 4, 3],
    ['Rue 12, 69000 Lyon', 3, 3]
  ])
  check(
    'the words around an occurrence',
    value(suggest(contracts), 'ACME SARL').documents[0].excerpts[0],
    { before: 'Le contrat de ', after: ', situé Rue 12, 69000 Lyon.' }
  )
  check(
    'the kind of a value',
    suggest(contracts).map(({ kind }) => kind),
    ['company', 'address']
  )
  check('a value in one document only is not a repeat', suggest(contracts.slice(0, 1)), [])
  check(
    'the minimum of documents',
    brief(suggest([...contracts, '<p>ACME SARL</p>'], { minDocuments: 4 })),
    [['ACME SARL', 5, 4]]
  )
  check(
    'a run of words is one value, not its parts',
    brief(suggest(['<p>chez Jean Paul Martin hier</p>', '<p>avec Jean Paul Martin demain</p>'])),
    [['Jean Paul Martin', 2, 2]]
  )
  const signed = '<p>Signé par ACME SARL</p>'
  check(
    'a repeated line gives way to the typed value it holds',
    brief(suggest([signed, signed, '<p>Autre page</p>'])),
    [['ACME SARL', 2, 2]]
  )
  check(
    'but is listed too when that value is also found elsewhere',
    brief(
      suggest([`${signed}<p>Contrat avec ACME SARL</p>`, `${signed}<p>Facture pour ACME SARL</p>`])
    ),
    [
      ['ACME SARL', 4, 2],
      ['Signé par ACME SARL', 2, 2]
    ]
  )
  check(
    'a phrase of common words is not a value',
    suggest(['<p>Il est dans le cas de ce qui</p>', '<p>Or dans le cas de ce que</p>']),
    []
  )
  const typed = ['paul@acme.fr', '12/03/2026', '1 500,00 €', 'FR76 3000 6000 0112 3456 7890 189']
  check(
    'typed values',
    typed.map((text) => {
      const pages = [`<p>Voir ${text} ici</p>`, `<p>Noter ${text} puis</p>`]
      return value(suggest(pages), text)?.kind
    }),
    ['email', 'date', 'amount', 'iban']
  )
  const mixed = value(suggest([...contracts, '<p>ACME <b>SARL</b></p>']), 'ACME SARL')
  check(
    'a match across a formatting boundary is reported as skipped',
    [mixed.count, mixed.skipped, mixed.documents.at(-1).skipped],
    [4, 1, 1]
  )
  check(
    'the value of a variable is not suggested',
    brief(suggest(contracts, { existingValues: ['ACME SARL'] })),
    [['Rue 12, 69000 Lyon', 3, 3]]
  )
  check(
    'nor is the text of chips',
    suggest([1, 2].map(() => `<p>Pour ${chip('client', 'ACME SARL')}</p>`)),
    []
  )
  check(
    'nor protected text and code',
    suggest([1, 2].map(() => '<shield>ACME SARL</shield><pre><code>ACME SARL</code></pre>')),
    []
  )
  const row = '<tr><td><p>ACME SARL</p></td></tr>'
  check(
    'nor the cells of a table that calculates',
    suggest([1, 2].map(() => `<table data-excel-table-sheet="Table1">${row}</table>`)),
    []
  )
  check(
    'the cells of any other table are',
    brief(suggest([1, 2].map(() => `<table>${row}</table>`))).length,
    1
  )
  check(
    'free names, all different',
    suggestVariableNames(['Société Été', 'société été'], new Set(['societe_ete'])),
    ['societe_ete_2', 'societe_ete_3']
  )

  const pack = async (name, files) => {
    const zip = new yazl.ZipFile()
    for (const [file, content] of Object.entries(files)) {
      zip.addBuffer(Buffer.from(content), file)
    }
    zip.end()
    const packed = path.join(outDir, name)
    writeFileSync(packed, await buffer(zip.outputStream))
    return readPackedDocument(packed).catch(() => 'refused')
  }
  check(
    'a packed document, whatever else it holds',
    await pack('root.xddoc', { 'assets/x/index.html': 'no', 'index.html': 'é', 'vars.json': '{}' }),
    { html: 'é', vars: '{}' }
  )
  check('packed inside its folder', await pack('folder.xddoc', { 'Doc/index.html': 'a' }), {
    html: 'a',
    vars: ''
  })
  check('without index.html', await pack('none.xddoc', { 'vars.json': '{}' }), 'refused')
  check(
    'too large to scan',
    await pack('large.xddoc', { 'index.html': 'a'.repeat(10 * 1024 * 1024 + 1) }),
    'refused'
  )
} finally {
  rmSync(outDir, { recursive: true, force: true })
}

if (failures > 0) {
  console.error(`\n${TAG} FAILED: ${failures} check(s) did not hold.`)
  process.exit(1)
}
console.log(`\n${TAG} OK: a variable search lists the chips of that variable`)
