// Values per language of a variable (`translations`), and which language a
// file name stands for. No imports on purpose, like sheetVariables.utils.ts:
// tests/smoke/variable-format.test.mjs compiles this file on its own.

/** Raw values by BCP 47 tag (`fr`, `fr-CH`), of the same type as `value`. */
export type VariableTranslations = Record<string, string>

// Formulas always read `value`, so only types without a computed value of
// their own take one per language.
const TRANSLATABLE_TYPES = ['text', 'richtext']

export function isTranslatableType(type: unknown): boolean {
  return TRANSLATABLE_TYPES.includes(String(type ?? ''))
}

// What the rich text editor leaves around no text (`<p></p>`). Any other tag,
// a picture or a rule, is content of its own.
const TEXT_TAGS =
  /<\/?(?:p|br|h[1-6]|strong|b|em|i|u|s|span|a|ul|ol|li|blockquote|pre|code)(?:\s[^>]*)?\/?>/gi

function isEmptyValue(value: string, type: unknown): boolean {
  if (type !== 'richtext') return value === ''
  return (
    value
      .replace(TEXT_TAGS, '')
      .replace(/&nbsp;/g, '')
      .trim() === ''
  )
}

/** Only the languages that hold a value; undefined when none does. */
export function normalizeTranslations(
  translations: unknown,
  type?: unknown
): VariableTranslations | undefined {
  if (!translations || typeof translations !== 'object' || Array.isArray(translations)) {
    return undefined
  }
  const entries = Object.entries(translations).filter(
    ([tag, value]) => tag.trim() && typeof value === 'string' && !isEmptyValue(value, type)
  )
  return entries.length ? Object.fromEntries(entries) : undefined
}

type RawVariable = { type?: unknown; value?: unknown; translations?: unknown }

/**
 * The value written for `lang`, and the tag it was found under: the exact tag
 * (`fr-CH`), then its base (`fr`). Never another language: null then, so a
 * missing translation reads as the default value, not as a wrong language.
 */
export function findTranslation(
  raw: RawVariable | null | undefined,
  lang: string | null | undefined
): { tag: string; value: string } | null {
  if (!raw || !lang || !isTranslatableType(raw.type)) return null
  const translations = normalizeTranslations(raw.translations, raw.type)
  if (!translations) return null
  const parts = lang.trim().toLowerCase().split('-')
  while (parts.length) {
    const wanted = parts.join('-')
    const tag = Object.keys(translations).find((key) => key.trim().toLowerCase() === wanted)
    if (tag) return { tag, value: translations[tag] }
    parts.pop()
  }
  return null
}

/** The raw value to show for `lang`: its translation, else the default. */
export function resolveVariableValueForLanguage(
  raw: RawVariable | null | undefined,
  lang: string | null | undefined
): unknown {
  const found = findTranslation(raw, lang)
  return found ? found.value : raw?.value
}

/**
 * A variable as it reads in `lang`, for display only: the store and the
 * editing forms keep the default in `value`. The same object without a
 * translation, so formulas and formats are untouched.
 */
export function variableInLanguage<T extends { value?: unknown; rawValue?: unknown }>(
  variable: T,
  lang: string | null | undefined
): T {
  const raw = variable?.rawValue as RawVariable | undefined
  const found = findTranslation(raw, lang)
  if (!found) return variable
  return {
    ...variable,
    value: found.value,
    rawValue: { ...raw, value: found.value, displayFormula: undefined }
  }
}

// The pattern of DocumentModel.getDocumentTranslations.
const TRANSLATION_FILE = /^(.+)\.([a-zA-Z]{2,3}(?:-[a-zA-Z0-9]{2,8})?)\.json$/

/** `dir/index.fr.json` as `{ base: 'dir/index', locale: 'fr' }`, else null. */
export function parseTranslationPath(path: unknown): { base: string; locale: string } | null {
  if (typeof path !== 'string') return null
  const match = TRANSLATION_FILE.exec(path.replace(/\\/g, '/'))
  return match ? { base: match[1], locale: match[2] } : null
}
