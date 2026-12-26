/**
 * Gate: "Find Variable Usages" finds the chips of a variable, and only them.
 *
 * Variable mode used to search the text "{{client}}", which no saved document
 * contains, so it never found anything (dynadoc#139). This compiles the
 * main-process module that looks the chips up in the saved HTML.
 */

/* eslint-disable @typescript-eslint/explicit-function-return-type --
   plain .mjs: there is no type annotation syntax to satisfy this rule here. */

import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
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
    entryPoints: ['src/main/search/variableSearch.ts'],
    bundle: true,
    platform: 'node',
    format: 'esm',
    logLevel: 'error',
    outfile
  })
  const { canHoldVariables, findVariableUsages, normalizeVariableQuery } = await import(
    pathToFileURL(outfile).href
  )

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
} finally {
  rmSync(outDir, { recursive: true, force: true })
}

if (failures > 0) {
  console.error(`\n${TAG} FAILED: ${failures} check(s) did not hold.`)
  process.exit(1)
}
console.log(`\n${TAG} OK: a variable search lists the chips of that variable`)
