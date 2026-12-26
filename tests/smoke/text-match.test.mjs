#!/usr/bin/env node
/**
 * Gate: what the search across files counts as a match (dynadoc#138).
 *
 * Whole word used `\b`, which only knows ASCII letters: "Société" was never
 * found and "soci" was found inside it. Text stored with combining accents was
 * never found by a query typed with composed ones. This checks the matcher the
 * main process and the Search sidebar share, always on the offsets it returns
 * in the original text: a replacement is written at those offsets.
 *
 * Usage
 *   npm run test:smoke:text-match
 */

/* eslint-disable @typescript-eslint/explicit-function-return-type --
   plain .mjs: there is no type annotation syntax to satisfy this rule here. */

import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(here, '..', '..')

let failures = 0
const check = (what, got, expected) => {
  if (JSON.stringify(got) === JSON.stringify(expected)) {
    console.log(`[text-match]   ok    ${what}`)
  } else {
    failures++
    console.error(
      `[text-match]   FAIL  ${what}\n                     expected ${JSON.stringify(expected)}, got ${JSON.stringify(got)}`
    )
  }
}

const outDir = mkdtempSync(path.join(tmpdir(), 'text-match-'))
try {
  const compiled = path.join(outDir, 'textMatch.mjs')
  const build = spawnSync(
    process.execPath,
    [
      path.join(repoRoot, 'node_modules', 'esbuild', 'bin', 'esbuild'),
      path.join(repoRoot, 'src/renderer/src/shared/textMatch.ts'),
      '--bundle',
      '--format=esm',
      '--platform=neutral',
      `--outfile=${compiled}`
    ],
    { encoding: 'utf-8' }
  )
  if (build.status !== 0) {
    console.error(`[text-match] FAIL: could not compile\n${build.stdout}${build.stderr}`)
    process.exit(1)
  }
  const { createTextMatcher, replaceMatches } = await import(pathToFileURL(compiled).href)

  const ranges = (text, query, options) =>
    [...createTextMatcher(query, options)(text)].map(({ start, end }) => [start, end])
  /** The stretches of the original text that match. */
  const found = (text, query, options) =>
    ranges(text, query, options).map(([start, end]) => text.slice(start, end))
  const replace = (text, query, replacement, options) =>
    replaceMatches(text, createTextMatcher(query, options)(text), replacement)

  const NFC = 'Société générale, élan, café crème, Ångström, naïve'.normalize('NFC')
  const NFD = NFC.normalize('NFD')
  const word = { wholeWord: true }
  const plain = { ignoreAccents: true }

  for (const [form, text] of [
    ['composed', NFC],
    ['decomposed', NFD]
  ]) {
    const stored = (value) => value.normalize(form === 'composed' ? 'NFC' : 'NFD')
    for (const query of ['Société', 'générale', 'élan', 'café', 'crème', 'Ångström', 'naïve']) {
      check(`whole word finds ${query} in ${form} text`, found(text, query, word), [stored(query)])
      check(
        `the same with a decomposed query, ${form} text`,
        found(text, query.normalize('NFD'), word),
        [stored(query)]
      )
    }
    for (const query of ['soci', 'g', 'caf', 'lan', 'ngstr']) {
      check(`whole word does not find ${query} in ${form} text`, found(text, query, word), [])
    }
    check(`accents count by default, ${form} text`, found(text, 'societe'), [])
    check(
      `ignoring accents, "societe generale" covers the original letters, ${form} text`,
      found(text, 'societe generale', { ...plain, ...word }),
      [stored('Société générale')]
    )
    check(
      `an accented query finds the same when accents are ignored, ${form} text`,
      found(text, 'sôcïété', plain),
      [stored('Société')]
    )
    check(
      `ignoring accents works in a pattern, ${form} text`,
      found(text, 'cafe|cr[eé]me', { ...plain, isRegex: true }),
      [stored('café'), stored('crème')]
    )
    check(
      `ignoring accents keeps the case option, ${form} text`,
      found(text, 'societe', { ...plain, caseSensitive: true }),
      []
    )
  }
  check('exact offsets in composed text', ranges(NFC, 'elan', plain), [[18, 22]])
  check('exact offsets in decomposed text', ranges(NFD, 'elan', plain), [[22, 27]])

  // 'İ'.toLowerCase() is two code units: lowercasing the text shifted what follows.
  check('offsets after İ are right', ranges('İstanbul İzmir', 'ZMIR'), [[10, 14]])
  check('ignoring accents, İ is an i', ranges('İstanbul İzmir', 'izmir', plain), [[9, 14]])

  // Korean syllables also decompose, into letters that are not accents.
  const korean = '한국어'
  for (const text of [korean, korean.normalize('NFD')]) {
    check('Korean is found, composed or not', found(text, '국', plain), [
      text === korean ? '국' : '국'.normalize('NFD')
    ])
    check('Korean is found without ignoring accents', found(text, korean, word), [text])
  }
  check('ß is not an accent', found('Straße', 'strasse', plain), [])
  check('œ is not an accent', found('œuvre', 'œuvre', { ...plain, ...word }), ['œuvre'])
  check('an accent alone finds nothing when accents are ignored', found(NFC, '\u0301', plain), [])

  check('an underscore or a digit is part of a word', found('été_1 été2 été', 'été', word), ['été'])
  check('whole word works around punctuation', found('a {{nom}} b', '{{nom}}', word), ['{{nom}}'])
  check('a literal query is not a pattern', found('a.b axb', 'a.b'), ['a.b'])
  check('case is ignored by default', found('ÉLAN élan', 'Élan'), ['ÉLAN', 'élan'])
  check('and respected on request', found('ÉLAN élan', 'élan', { caseSensitive: true }), ['élan'])

  // Valid without the `u` flag only.
  const regex = { isRegex: true }
  check('a lone { still runs', found('a{b', 'a{', regex), ['a{'])
  check('\\- outside a class still runs', found('x-y', 'x\\-y', regex), ['x-y'])
  check(
    'such a pattern still follows whole word, on accented letters too',
    found('é-à, é-àb', 'é\\-à', { ...regex, ...word }),
    ['é-à']
  )
  check('alternatives are one whole word', found('ab abc é', 'a|ab|é', { ...regex, ...word }), [
    'ab',
    'é'
  ])
  let error = ''
  try {
    createTextMatcher('(', regex)
  } catch (thrown) {
    error = thrown.name
  }
  check('an invalid pattern throws', error, 'SyntaxError')
  check('an empty match ends', ranges('ab', 'x*', regex).length, 3)

  check(
    'replacing changes the matches and nothing else, accents included',
    replace(`${NFD} SOCIETE`, 'societe', '$& Cie', plain),
    { text: `$& Cie${NFD.slice('Société'.normalize('NFD').length)} $& Cie`, count: 2 }
  )
  check('no match leaves the text as it is', replace(NFD, 'absent', 'x'), { text: NFD, count: 0 })
} finally {
  rmSync(outDir, { recursive: true, force: true })
}

if (failures) {
  console.error(`[text-match] ${failures} check(s) failed`)
  process.exit(1)
}
console.log('[text-match] all checks passed')
