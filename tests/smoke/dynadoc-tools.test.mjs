/**
 * Gate: what Protect, Visibility, conditions and limits do with a text.
 *
 * Runs the modules without a browser: a password opens what it sealed and
 * nothing else, a reader gets no covered text, and a document is told where it
 * is with its limits.
 */

/* eslint-disable @typescript-eslint/explicit-function-return-type --
   plain .mjs: there is no type annotation syntax to satisfy this rule here. */

import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const TAG = '[dynadoc-tools]'
let failures = 0
const check = (what, got, expected) => {
  if (JSON.stringify(got) === JSON.stringify(expected)) return console.log(`${TAG}   ok    ${what}`)
  failures++
  console.error(
    `${TAG}   FAIL  ${what}\n      expected ${JSON.stringify(expected)}, got ${JSON.stringify(got)}`
  )
}

const outDir = mkdtempSync(path.join(tmpdir(), 'dynadoc-tools-'))
const compiled = path.join(outDir, 'bundle.mjs')
const ext = './src/renderer/src/extensions/tiptap'
const build = spawnSync(
  path.join(repoRoot, 'node_modules', '.bin', 'esbuild'),
  ['--bundle', '--platform=node', '--format=esm', '--log-level=error', `--outfile=${compiled}`],
  {
    encoding: 'utf-8',
    cwd: repoRoot,
    shell: process.platform === 'win32',
    input: [
      `export * from '${ext}/CustomConditionExtension/conditions.ts'`,
      `export * from '${ext}/coveredText/readerContent.ts'`,
      `export { maskOf } from '${ext}/coveredText/coveredText.ts'`,
      `export * from '${ext}/CustomDocumentRestrictionExtension/utils/limitStates.ts'`,
      `export * from '${ext}/CustomSecuredContentExtension/securedCrypto.ts'`,
      `export * as fallback from '${ext}/CustomSecuredContentExtension/securedCryptoFallback.ts'`
    ].join('\n')
  }
)
if (build.status !== 0) {
  console.error(`${TAG} FAIL: could not compile\n${build.stdout}${build.stderr}`)
  rmSync(outDir, { recursive: true, force: true })
  process.exit(1)
}
const m = await import(pathToFileURL(compiled).href)

// Conditions.
const met = (op, value, now) => m.isMet({ variable: 'v', op, value }, now)
check('the same text, whatever its case', met('is', 'Premium ', 'premium'), true)
check('the same number, written in another way', met('is', '1000', '1,000.0'), true)
check('another text', [met('is', 'a', 'b'), met('isNot', 'a', 'b')], [false, true])
check('a part of the text', met('contains', 'corp', 'Acme Corp.'), true)
check('a value or none', [met('filled', '', ' '), met('empty', '', null)], [false, true])
check('rich text is its words', met('is', 'two words', '<p>two&nbsp;<b>words</b></p>'), true)
check(
  'numbers are compared as numbers',
  [met('more', '9', '10'), met('less', '9', '10')],
  [true, false]
)
check('a decimal comma', [met('more', '9', '9,5'), met('less', '1000', '1.250,5')], [true, false])
check('a word is not more than a number', met('more', '1', 'many'), false)

// What a reader gets.
const text = (value, marks) => ({ type: 'text', text: value, ...(marks ? { marks } : {}) })
const p = (...content) => ({ type: 'paragraph', content })
const when = (value) => ({
  type: 'condition',
  attrs: { id: '1', variable: 'plan', op: 'is', value }
})
const bold = { type: 'bold' }
const read = (...content) =>
  m.readerContent({ type: 'doc', content }, (name) => (name === 'plan' ? 'basic' : '')).content
check(
  'a note and a text that is off are not there',
  read(
    p(text('a'), { type: 'visibility', attrs: { value: 'secret' } }, text('b', [when('pro')])),
    p(text('only pro', [when('pro')]))
  ),
  [p(text('a'))]
)
check(
  'a text that is on keeps its look, without the condition',
  read(p(text('c', [bold, when('basic')]))),
  [p(text('c', [bold]))]
)
check(
  'a protected text is a mask, or its label',
  read(
    p({ type: 'shield', attrs: { shieldMethod: 'hidden', value: 'secret' } }),
    p({ type: 'shield', attrs: { shieldMethod: 'lock', label: 'Salary', value: 'secret' } })
  ),
  [p(text('██████')), p(text('[Salary]'))]
)
check(
  'a list without items is not there',
  read(p(text('x')), {
    type: 'bulletList',
    content: [{ type: 'listItem', content: [p(text('y', [when('pro')]))] }]
  }),
  [p(text('x'))]
)
check('a document is never without a paragraph', read(p(text('y', [when('pro')]))), [
  { type: 'paragraph' }
])
check(
  'a mask tells neither the words nor a short length',
  [m.maskOf(1), m.maskOf(9, 'x')],
  ['████', 'xxxxxx xx']
)

// Limits.
const state = (min, max, count) => m.stateOf({ min, max }, count)
check('no limit', state(0, null, 9), 'none')
check(
  'under, inside, near and over',
  [state(5, 100, 4), state(5, 100, 50), state(5, 100, 90), state(5, 100, 101)],
  ['under', 'ok', 'near', 'over']
)
check('a saved rule that is not a limit', m.limitOf({ min: 'x', max: -1 }), { min: 0, max: null })
check(
  'what is passed comes before what is near',
  m.worstLimit({ words: { max: 10 }, pages: { max: 1 }, onlyWarn: true }, { words: 10, pages: 2 })
    ?.key,
  'pages'
)

// Passwords.
const words = ['Salary: 90 000 €', '給与']
const sealed = await m.sealTexts(words, 'blue sky')
check(
  'sealed, without the text',
  sealed.every((one) => m.isSealed(one) && !one.includes('Salary')),
  true
)
check('two texts are never sealed alike', new Set(await m.sealTexts(['a', 'a'], 'b')).size, 2)
check('the password opens them', await m.openTexts(sealed, 'blue sky'), words)
check('another password does not', await m.openTexts(sealed, 'Blue sky'), [null, null])
const cut = sealed[0].slice(0, -6) + 'AAAA=='
check('a text that was changed does not open', await m.openTexts([cut], 'blue sky'), [null])
const old = m.fallback.seal(words, 'blue sky', new Uint8Array(16).fill(7))
check('what was sealed before still opens', await m.openTexts(old, 'blue sky'), words)
check('a page without WebCrypto opens it too', m.fallback.open(old[0], 'blue sky'), words[0])
check(
  'a file cannot ask for endless work',
  await m.openTexts([sealed[0].replace('600000', '99999999999')], 'blue sky'),
  [null]
)

rmSync(outDir, { recursive: true, force: true })
if (failures) {
  console.error(`${TAG} ${failures} failed`)
  process.exit(1)
}
console.log(`${TAG} all passed`)
