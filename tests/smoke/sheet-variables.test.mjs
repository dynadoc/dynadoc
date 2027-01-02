/**
 * Gate: variables in spreadsheet cells, and which variables a document sees.
 *
 * sheetVariables.utils.ts decides what a cell shows for `@name` input, so a
 * wrong answer here is a wrong number in somebody's spreadsheet that looks
 * perfectly fine. The cases that are easy to get wrong are asserted directly:
 * a name that is the prefix of another (@tax / @taxe), an e-mail address that
 * contains an `@`, text values inside formulas, and a range that must sum.
 */

/* eslint-disable @typescript-eslint/explicit-function-return-type --
   plain .mjs: there is no type annotation syntax to satisfy this rule here. */

import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(here, '..', '..')

let failures = 0
const ok = (what) => console.log(`[sheet-variables]   ok    ${what}`)
const fail = (what, detail) => {
  failures++
  console.error(`[sheet-variables]   FAIL  ${what}\n                      ${detail}`)
}
const check = (what, got, expected) => {
  if (JSON.stringify(got) === JSON.stringify(expected)) ok(what)
  else fail(what, `expected ${JSON.stringify(expected)}, got ${JSON.stringify(got)}`)
}

// The module has no imports on purpose, so esbuild can compile it alone.
const outDir = mkdtempSync(path.join(tmpdir(), 'sheet-variables-'))
const compiled = path.join(outDir, 'sheetVariables.utils.mjs')
const esbuild = path.join(repoRoot, 'node_modules', '.bin', 'esbuild')
const build = spawnSync(
  esbuild,
  [
    path.join(
      repoRoot,
      'src/renderer/src/extensions/tiptap/CustomVarExtension/utils/sheetVariables.utils.ts'
    ),
    '--format=esm',
    `--outfile=${compiled}`
  ],
  { encoding: 'utf-8' }
)
if (build.status !== 0) {
  console.error(`[sheet-variables] FAIL: could not compile\n${build.stdout}${build.stderr}`)
  rmSync(outDir, { recursive: true, force: true })
  process.exit(1)
}

const {
  findCellVarTokens,
  hasCellVarTokens,
  evaluateCellVarInput,
  reduceRefValues,
  isSingleCellRef,
  selectVisibleGlobals,
  layerGlobals,
  organizationSaveDecision,
  isGlobalVisibility,
  isOrganizationVisibility,
  toPlainNumber,
  isCellVarName,
  CELL_VAR_TRIGGER,
  findVarTrigger,
  plainTextValue,
  displayVariableValue,
  SHEET_REF_LOADING,
  queryReplaceRange,
  cellVarNameError,
  toCellVarName
} = await import(`file://${compiled}`)

const vars = { client: 'ACME SARL', taux: 0.2, tax: 5, taxe: 7, qty: '3', quote: 'say "hi"' }
const resolve = (name) => (name in vars ? { found: true, value: vars[name] } : { found: false })

// --- token detection -------------------------------------------------------
check('a lone token', findCellVarTokens('@client'), ['client'])
check('a token after an operator', findCellVarTokens('=B2*@taux'), ['taux'])
check('@taxe is not @tax', findCellVarTokens('=@taxe+1'), ['taxe'])
check('both prefixes, once each', findCellVarTokens('=@tax+@taxe+@tax'), ['tax', 'taxe'])
check('an e-mail address is not a variable', findCellVarTokens('a@b.com'), [])
check('an e-mail in text next to a token', findCellVarTokens('mail a@b.com @client'), ['client'])
check('a token inside a formula string stays text', findCellVarTokens('="@client"&@qty'), ['qty'])
check('no @ at all', hasCellVarTokens('=SUM(A1:A3)'), false)
check('not a string', hasCellVarTokens(42), false)
check('a bare @ is nothing', hasCellVarTokens('@'), false)
check('unicode names', findCellVarTokens('=@prix_ttc*@remise2'), ['prix_ttc', 'remise2'])

// --- evaluation --------------------------------------------------------------
check('plain text value', evaluateCellVarInput('@client', resolve), {
  kind: 'value',
  value: 'ACME SARL'
})
check('a number stays a number', evaluateCellVarInput('@taux', resolve), {
  kind: 'value',
  value: 0.2
})
check('a numeric string becomes a number', evaluateCellVarInput(' @qty ', resolve), {
  kind: 'value',
  value: 3
})
check('text around a token', evaluateCellVarInput('Dear @client,', resolve), {
  kind: 'value',
  value: 'Dear ACME SARL,'
})
check('formula with a number', evaluateCellVarInput('=B2*@taux', resolve), {
  kind: 'formula',
  formula: '=B2*0.2'
})
check('formula with prefix names', evaluateCellVarInput('=@tax+@taxe', resolve), {
  kind: 'formula',
  formula: '=5+7'
})
check('formula with text is quoted', evaluateCellVarInput('=CONCAT("Client: ",@client)', resolve), {
  kind: 'formula',
  formula: '=CONCAT("Client: ","ACME SARL")'
})
check('quotes inside a text value are doubled', evaluateCellVarInput('=@quote', resolve), {
  kind: 'formula',
  formula: '="say ""hi"""'
})
check('formula string literal left alone', evaluateCellVarInput('="@client "&@client', resolve), {
  kind: 'formula',
  formula: '="@client "&"ACME SARL"'
})
check('unknown variable', evaluateCellVarInput('=B2*@nope', resolve), {
  kind: 'error',
  value: '#VAR?',
  missing: ['nope']
})
check('unknown prefix-like variable', evaluateCellVarInput('@taxes', resolve).kind, 'error')
check('e-mail cell is left as text', evaluateCellVarInput('a@b.com', resolve), {
  kind: 'value',
  value: 'a@b.com'
})

// --- only plain decimals become numbers ------------------------------------
check(
  'plain decimals',
  ['0', '42', '-3', '+7', '0.25', ' 12.5 '].map(toPlainNumber),
  [0, 42, -3, 7, 0.25, 12.5]
)
check(
  'look-alikes stay text',
  ['01234', '0612345678', '0x1F', '1e3', '1.', '.5', '', '12a', 'Infinity'].map(toPlainNumber),
  [null, null, null, null, null, null, null, null, null]
)
check('a number stays a number', [toPlainNumber(3), toPlainNumber(NaN)], [3, null])
{
  const codes = { zip: '01234', phone: '0612345678', hex: '0x1F', sci: '1e3' }
  const r = (name) => (name in codes ? { found: true, value: codes[name] } : { found: false })
  check('a zip code keeps its zero', evaluateCellVarInput('@zip', r), {
    kind: 'value',
    value: '01234'
  })
  check('a phone number stays text', evaluateCellVarInput('@phone', r), {
    kind: 'value',
    value: '0612345678'
  })
  check('hex and exponent stay text in formulas', evaluateCellVarInput('=@hex&@sci', r), {
    kind: 'formula',
    formula: '="0x1F"&"1e3"'
  })
}

// What a cell and a chip show of a text variable: its text as typed, which
// the formula engine would have read as a number.
check(
  'plain text is shown as typed',
  [
    { type: 'text', value: '01234' },
    { type: 'text', value: 'ACME' }
  ].map(plainTextValue),
  ['01234', 'ACME']
)
check(
  'formulas, {name} references and other types go through the engine',
  [
    { type: 'text', value: '=@a+1' },
    { type: 'text', value: 'Total {price}' },
    { type: 'datetime', value: '2026-01-01' },
    { type: 'text', value: 42 },
    null
  ].map(plainTextValue),
  [null, null, null, null, null]
)

// --- names the cell grammar can read, and the dropdown trigger -------------
check('cell names', ['client', 'taux_2', '_x', 'prixTTC', 'été'].map(isCellVarName), [
  true,
  true,
  true,
  true,
  true
])
check('names a cell cannot read', ['user name', 'a-b', 'a.b', '2x', '', 42].map(isCellVarName), [
  false,
  false,
  false,
  false,
  false,
  false
])
// Creating a variable from a cell: a name the cell cannot read is refused
// before anything is saved, with a name it can read to try instead.
check(
  'names a cell can read are accepted',
  ['client', 'mon_client', 'prixTTC', 'été'].map(cellVarNameError),
  [null, null, null, null]
)
check(
  'a name with a space is refused with a suggestion',
  cellVarNameError('mon client'),
  'Use letters, digits and _ in a cell (no spaces), not starting with a digit. Try "mon_client".'
)
check(
  'the suggestion is a name the cell can read',
  ['mon client', ' a - b ', '2x', 'taux (%)', '***'].map(toCellVarName),
  ['mon_client', 'a_b', '_2x', 'taux', '']
)
check(
  'no suggestion when nothing is left',
  cellVarNameError('***'),
  'Use letters, digits and _ in a cell (no spaces), not starting with a digit.'
)
check(
  'every suggestion passes',
  ['mon client', ' a - b ', '2x', 'taux (%)'].map((n) => isCellVarName(toCellVarName(n))),
  [true, true, true, true]
)
const trigger = (text) => {
  const m = text.match(CELL_VAR_TRIGGER)
  return m ? m[2] : null
}
check('trigger after an operator', ['=B2*@ta', '@', 'x @cl'].map(trigger), ['ta', '', 'cl'])
check(
  'no trigger in e-mails, after a digit start or past a dash',
  ['a@b', '@2x', '@a-b', '@a.b'].map(trigger),
  [null, null, null, null]
)
// The dropdown stays open while the name is typed one key at a time, and the
// query is what follows the `@` (the list is filtered on it).
check(
  'each key of @cli keeps the trigger',
  ['@', '@c', '@cl', '@cli'].map((text) => findVarTrigger(text, true)),
  [
    { query: '', atIndex: 0 },
    { query: 'c', atIndex: 0 },
    { query: 'cl', atIndex: 0 },
    { query: 'cli', atIndex: 0 }
  ]
)
check(
  'the @ index is where the name starts',
  [findVarTrigger('Dear @cl', true), findVarTrigger('=B2*@taux', true)],
  [
    { query: 'cl', atIndex: 5 },
    { query: 'taux', atIndex: 4 }
  ]
)
check(
  'the trigger ends at a space, an e-mail or a name the cell cannot read',
  ['@cli ', 'a@b', '@2', '@a-b', '', null].map((text) => findVarTrigger(text, true)),
  [null, null, null, null, null, null]
)
check(
  'outside a cell a name may hold . and -',
  [findVarTrigger('to @my.var-1', false), findVarTrigger('a@b', false)],
  [{ query: 'my.var-1', atIndex: 3 }, null]
)

// What a picked variable replaces: the `@query` as last typed, wherever the
// caret went since. `=@cli` with the caret clicked back to 0 must not give
// `=@client@cli`, nor `@clienti` with the caret moved to `@cl|i`.
{
  const pick = (text, triggerIndex, queryEnd, name) => {
    const { start, end } = queryReplaceRange(triggerIndex, queryEnd, text.length)
    return text.slice(0, start) + `@${name}` + text.slice(end)
  }
  check(
    'the typed query is replaced, not the text up to the caret',
    [pick('=@cli', 1, 5, 'client'), pick('Dear @cli, hi', 5, 9, 'client')],
    ['=@client', 'Dear @client, hi']
  )
  check(
    'a range past the end of the text is clamped',
    [queryReplaceRange(1, 9, 4), queryReplaceRange(6, 8, 4)],
    [
      { start: 1, end: 4 },
      { start: 4, end: 4 }
    ]
  )
}

// --- spreadsheet refs: a range sums --------------------------------------
check('single cell', isSingleCellRef('C2'), true)
check('a range is not a single cell', isSingleCellRef('A1:B2'), false)
check('single cell keeps its value', reduceRefValues('A1', [4]), 4)
check('range sums', reduceRefValues('A1:B2', [1, 2, 3, 4]), 10)
check('range ignores non-numbers', reduceRefValues('A1:A3', [1, NaN, 2]), 3)
check('empty range', reduceRefValues('A1:A3', []), null)

// A reference whose sheet is still loading shows "…"; errors stay errors.
check(
  'a loading reference is neutral, an error is an error',
  [SHEET_REF_LOADING, '#REF_ERROR!', 60, '01234'].map(displayVariableValue),
  ['…', '#REF_ERROR!', 60, '01234']
)

// --- which global variables a document sees -------------------------------
check(
  'desktop and cloud are global',
  [isGlobalVisibility('desktop'), isGlobalVisibility('Cloud')],
  [true, true]
)
check(
  'organization is global, and only it is organization',
  [
    isGlobalVisibility('organization'),
    isOrganizationVisibility('Organization'),
    isOrganizationVisibility('desktop'),
    isOrganizationVisibility(undefined)
  ],
  [true, true, false, false]
)
check(
  'a desktop variable wins over an organization one of the same name or alias',
  Object.keys(
    layerGlobals(
      { d1: { name: 'Client' }, d2: { name: 'x', aliases: ['ville'] } },
      { o1: { name: 'client' }, o2: { name: 'VILLE' }, o3: { name: 'taux' }, d1: { name: 'dup' } }
    )
  ),
  ['d1', 'd2', 'o3']
)
{
  const decide = (previousVisibility, nextVisibility, writable, signedIn) =>
    organizationSaveDecision({ previousVisibility, nextVisibility, writable, signedIn })
  check(
    'saving with the Organization scope not writable: what happens',
    [
      decide('organization', 'organization', true, true),
      decide('package', 'desktop', false, false),
      decide('package', 'organization', false, true),
      decide(undefined, 'organization', false, false),
      decide('organization', 'organization', false, true),
      decide('organization', 'organization', false, false)
    ],
    ['store', 'store', 'keep-previous', 'keep-previous', 'queue', 'refuse']
  )
}
check(
  'document and package are not',
  [isGlobalVisibility('document'), isGlobalVisibility('package'), isGlobalVisibility(undefined)],
  [false, false, false]
)
{
  const documentVars = {
    d1: { name: 'client', visibility: 'package' },
    d2: { name: 'local', aliases: ['alias1'], visibility: 'document' },
    g1: { name: 'taux', visibility: 'desktop' } // the document's own copy of g1
  }
  const globals = {
    g1: { name: 'taux', visibility: 'desktop' },
    g2: { name: 'Client', visibility: 'desktop' }, // clashes with d1: document wins
    g3: { name: 'other', aliases: ['ALIAS1'], visibility: 'cloud' }, // clashes by alias
    g4: { name: 'total', visibility: 'desktop' }
  }
  check('document wins on a name clash', Object.keys(selectVisibleGlobals(documentVars, globals)), [
    'g1',
    'g4'
  ])
  check('no document variables', Object.keys(selectVisibleGlobals({}, globals)), [
    'g1',
    'g2',
    'g3',
    'g4'
  ])
}

rmSync(outDir, { recursive: true, force: true })

if (failures > 0) {
  console.error(`\n[sheet-variables] FAILED — ${failures} check(s) did not hold.`)
  process.exit(1)
}
console.log('\n[sheet-variables] OK — cell variables, range sums and visibility behave')
