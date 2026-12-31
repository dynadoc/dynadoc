/**
 * Gate: what a variable chip shows for its value and Excel format.
 *
 * variableFormat.utils.ts formats the value of a variable in a text document.
 * A zip code or a phone number typed as "01234" must not lose its zero under
 * the "General" format: the stored value is right and the spreadsheet already
 * shows 01234, so a chip showing 1234 is a wrong value that looks fine. The
 * rule is the sheet's (toPlainNumber): only a plain decimal is a number.
 *
 * variableLanguage.utils.ts picks the value to show in a language: a missing
 * translation must read as the default value, never as another language, and
 * a variable without translations must come out untouched (dynadoc#145).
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
const ok = (what) => console.log(`[variable-format]   ok    ${what}`)
const fail = (what, detail) => {
  failures++
  console.error(`[variable-format]   FAIL  ${what}\n                      ${detail}`)
}
const check = (what, got, expected) => {
  if (JSON.stringify(got) === JSON.stringify(expected)) ok(what)
  else fail(what, `expected ${JSON.stringify(expected)}, got ${JSON.stringify(got)}`)
}

// The module imports only `ssf` and the pure sheet helpers: bundled alone.
const outDir = mkdtempSync(path.join(tmpdir(), 'variable-format-'))
const compiled = path.join(outDir, 'variableFormat.utils.mjs')
const esbuild = path.join(repoRoot, 'node_modules', '.bin', 'esbuild')
const build = spawnSync(
  esbuild,
  [
    path.join(
      repoRoot,
      'src/renderer/src/extensions/tiptap/CustomVarExtension/utils/variableFormat.utils.ts'
    ),
    '--bundle',
    '--platform=node',
    '--format=esm',
    '--log-level=warning',
    `--outfile=${compiled}`
  ],
  { encoding: 'utf-8' }
)
if (build.status !== 0) {
  console.error(`[variable-format] FAIL: could not compile\n${build.stdout}${build.stderr}`)
  rmSync(outDir, { recursive: true, force: true })
  process.exit(1)
}

const {
  formatVariableValue: format,
  formatDateTimeVariableValue: formatDateTime,
  formatTextVariable
} = await import(`file://${compiled}`)

// --- leading zeros and other codes keep what was typed -------------------
check('a zip code keeps its zero', format('01234', 'General'), '01234')
check('a phone number keeps its zero', format('0612345678', 'General'), '0612345678')
check(
  'exponent, hex and zero-led half decimals stay text',
  ['1e3', '0x1F', '01.', '00.5'].map((v) => format(v, 'General')),
  ['1e3', '0x1F', '01.', '00.5']
)
check(
  'a decimal without a digit on one side is a number',
  [format('.5', '0.00'), format('-.25', '0.00'), format('1.', '0.00'), format('0.', '0.0')],
  ['0.50', '-0.25', '1.00', '0.0']
)
// --- a text variable: the engine's value (second) is not what was typed ----
const text = (value, engineValue, code = 'General') =>
  formatTextVariable({ type: 'text', value, format: code }, engineValue)
check('a typed code keeps its zero, whatever the engine reads', text('01234', 1234), '01234')
check('a typed zero is a value', text('0', 0), '0')
check('a typed amount takes its format', text('1234.5', 1234.5, '#,##0.00'), '1,234.50')
check('a formula shows its result', text('=1200+34.5', 1234.5, '#,##0.00'), '1,234.50')
check('a formula with no result shows nothing', text('=A1', null), null)
check('a code keeps its zero under a number format', format('007', '0.00'), '007')

// --- plain decimals are numbers -----------------------------------------
check(
  'plain decimals are formatted as numbers',
  ['1234', '-12', '0.25', ' 42 ', '0'].map((v) => format(v, 'General')),
  ['1234', '-12', '0.25', '42', '0']
)
check('a number format applies to a plain decimal', format('1234.5', '#,##0.00'), '1,234.50')
check('a number value', format(1234.5, '0.0'), '1234.5')
check('a percentage', format('0.25', '0%'), '25%')

// --- left as is ------------------------------------------------------------
check('no format', format('01234', ''), '01234')
check('empty value', format('', 'General'), '')
check('an error value', format('#REF!', 'General'), '#REF!')
check('plain text', format('ACME Corp', 'General'), 'ACME Corp')

// --- text that JavaScript's Date parser would read as a date ---------------
// new Date('Lyon 69000') is the year 69000 and new Date('Rue 12') is
// 2001-12-01: under General (what a variable made from the @ menu gets) the
// chip showed nothing or a wrong date instead of the address.
const addresses = ['Lyon 69000', 'Rue 12', 'ليون (Lyon) 69000', 'ACME SARL', '12 rue de la Paix']
check(
  'text that a Date parser accepts stays as typed under General',
  addresses.map((v) => format(v, 'General')),
  addresses
)
check(
  'and under a number format',
  addresses.map((v) => format(v, '#,##0.00')),
  addresses
)
check(
  'and even under a date format, unless it is an ISO date',
  addresses.map((v) => format(v, 'yyyy-mm-dd')),
  addresses
)
check('an ISO date under General stays as typed', format('2026-03-05', 'General'), '2026-03-05')
check(
  'numbers keep their rule',
  ['0.2', '0612345678'].map((v) => format(v, 'General')),
  ['0.2', '0612345678']
)
check('a spaced thousand stays as typed', format('1 000', 'General'), '1 000')

// --- dates ---------------------------------------------------------------
check('a date string', format('2026-03-05T12:00:00', 'yyyy-mm-dd'), '2026-03-05')
check(
  'what the date picker writes, under a date format',
  [
    format('2026-03-05T14:30', 'm/d/yy'),
    format('2026-03-05T14:30', 'mmmm d, yyyy'),
    format('2026-03-05T14:30:15', 'h:mm AM/PM')
  ],
  ['3/5/26', 'March 5, 2026', '2:30 PM']
)
check(
  'a date alone is that day where the user is, not UTC midnight',
  format('2026-03-05', 'yyyy-mm-dd'),
  '2026-03-05'
)
check('an impossible ISO date stays as typed', format('2026-02-31', 'yyyy-mm-dd'), '2026-02-31')
check('a format ID for a date', format('2026-03-05T12:00', 14), '3/5/26')
check(
  'a date-time variable is a date under General (its default format)',
  formatDateTime('2026-03-05T14:30', 'General'),
  '3/5/26'
)
check(
  'text in a date-time variable still stays as typed',
  addresses.map((v) => formatDateTime(v, 'General')),
  addresses
)
check(
  'auto-update shows the current time, not the stored one',
  format('ACME', 'yyyy-mm-dd', true, () => new Date(2030, 0, 2)),
  '2030-01-02'
)

// --- values per language -----------------------------------------------------
const languageModule = path.join(outDir, 'variableLanguage.utils.mjs')
const languageBuild = spawnSync(
  esbuild,
  [
    path.join(
      repoRoot,
      'src/renderer/src/extensions/tiptap/CustomVarExtension/utils/variableLanguage.utils.ts'
    ),
    '--platform=node',
    '--format=esm',
    '--log-level=warning',
    `--outfile=${languageModule}`
  ],
  { encoding: 'utf-8' }
)
if (languageBuild.status !== 0) {
  console.error(`[variable-format] FAIL: could not compile\n${languageBuild.stderr}`)
  rmSync(outDir, { recursive: true, force: true })
  process.exit(1)
}
const {
  findTranslation,
  normalizeTranslations,
  parseTranslationPath,
  resolveVariableValueForLanguage: inLanguage,
  variableInLanguage
} = await import(`file://${languageModule}`)

const client = {
  type: 'text',
  value: 'Acme Ltd.',
  translations: { fr: 'Acme SA', 'fr-CH': 'Acme Suisse SA' }
}
check(
  'the exact tag, then its base, then the default',
  ['fr-CH', 'fr-CA', 'fr', 'en', 'de-AT'].map((lang) => inLanguage(client, lang)),
  ['Acme Suisse SA', 'Acme SA', 'Acme SA', 'Acme Ltd.', 'Acme Ltd.']
)
check('the case of a tag does not matter', inLanguage(client, 'FR-ch'), 'Acme Suisse SA')
check(
  'a base tag does not borrow a regional value',
  inLanguage({ ...client, translations: { 'fr-CH': 'Acme Suisse SA' } }, 'fr'),
  'Acme Ltd.'
)
check(
  'no language gives the default',
  ['', null, undefined].map((lang) => inLanguage(client, lang)),
  ['Acme Ltd.', 'Acme Ltd.', 'Acme Ltd.']
)
check(
  'no translations, or an empty one, gives the default',
  [undefined, {}, { fr: '' }].map((translations) => inLanguage({ ...client, translations }, 'fr')),
  ['Acme Ltd.', 'Acme Ltd.', 'Acme Ltd.']
)
check(
  'types other than text and rich text ignore translations',
  ['ai', 'file', 'datetime', 'richtext'].map((type) => inLanguage({ ...client, type }, 'fr')),
  ['Acme Ltd.', 'Acme Ltd.', 'Acme Ltd.', 'Acme SA']
)
check('the tag the value was found under', findTranslation(client, 'fr-CA')?.tag, 'fr')

const variable = { value: 'Acme Ltd.', rawValue: { ...client, format: 'General' } }
const inFrench = variableInLanguage(variable, 'fr')
check(
  'a translated variable keeps its other fields',
  [inFrench.value, inFrench.rawValue.value, inFrench.rawValue.format],
  ['Acme SA', 'Acme SA', 'General']
)
check('the stored variable is not changed', variable.rawValue.value, 'Acme Ltd.')
check(
  'without a translation it is the same object',
  variableInLanguage(variable, 'en') === variable,
  true
)

check(
  'translations survive a save and reload',
  normalizeTranslations(JSON.parse(JSON.stringify(normalizeTranslations(client.translations)))),
  client.translations
)
check(
  'only languages with a value are stored',
  [normalizeTranslations({ fr: 'Acme SA', en: '', de: null }), normalizeTranslations({ fr: '' })],
  [{ fr: 'Acme SA' }, undefined]
)
const richText = (fr) =>
  inLanguage({ type: 'richtext', value: '<p>Hello</p>', translations: { fr } }, 'fr')
check(
  'a rich text value without content gives the default',
  [
    '',
    '<p></p>',
    '<p><br></p><p>&nbsp;</p>',
    '<ul><li><p></p></li></ul>',
    '<h1><strong> </strong></h1>'
  ].map(richText),
  Array(5).fill('<p>Hello</p>')
)
check(
  'a rich text value with content is kept as written',
  ['<p>Bonjour</p>', '<hr>', '<p><img src="a.png"></p>'].map(richText),
  ['<p>Bonjour</p>', '<hr>', '<p><img src="a.png"></p>']
)
check(
  'a rich text value without content is not stored',
  [
    normalizeTranslations({ fr: '<p></p>', en: '<p>Hi</p>' }, 'richtext'),
    normalizeTranslations({ fr: '<p></p>' }, 'richtext'),
    normalizeTranslations({ fr: '<p></p>' }, 'text')
  ],
  [{ en: '<p>Hi</p>' }, undefined, { fr: '<p></p>' }]
)
check(
  'a translation file gives its locale, any other file none',
  [
    'home/doc/index.fr-FR.json',
    'C:\\docs\\note.fr.json',
    'home/doc/index.html',
    'a/index.json'
  ].map(parseTranslationPath),
  [{ base: 'home/doc/index', locale: 'fr-FR' }, { base: 'C:/docs/note', locale: 'fr' }, null, null]
)

// --- dates in every time zone -----------------------------------------------
// In 1899 the offset of these zones had seconds, which SSF loses. West of
// Greenwich a date showed as the day before, and 14:30:00 as 14:29:52; in Seoul
// it showed as 14:30:52. CI runs in UTC, where it never happens.
for (const zone of ['Africa/Lome', 'Europe/Madrid', 'America/Sao_Paulo', 'Asia/Seoul']) {
  process.env.TZ = zone
  // SSF reads the zone when it loads: the query gives each zone its own copy.
  const { formatDateTimeVariableValue: inZone } = await import(`file://${compiled}?zone=${zone}`)
  check(
    `the day and the time as typed in ${zone}`,
    [
      inZone('2026-03-05', 'yyyy-mm-dd'),
      inZone('2026-03-05T14:30', 'hh:mm:ss'),
      inZone('2026-03-05', 'General')
    ],
    ['2026-03-05', '14:30:00', '3/5/26']
  )
}

rmSync(outDir, { recursive: true, force: true })

if (failures > 0) {
  console.error(`\n[variable-format] FAILED — ${failures} check(s) did not hold.`)
  process.exit(1)
}
console.log('\n[variable-format] OK — variable values keep their zeros and their language')
