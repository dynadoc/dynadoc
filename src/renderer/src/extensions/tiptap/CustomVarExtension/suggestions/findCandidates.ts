/**
 * Finds the values that repeat across documents, and could be variables.
 *
 * Exact and reproducible: the same documents always give the same list. No
 * import from the app, so tests/smoke/variable-search.test.mjs runs it alone.
 */
import { toCellVarName } from '../utils/sheetVariables.utils'
import { OBJECT_CHAR, type TextBlock } from './documentText'

export type SuggestionDocument = { id: string; blocks: TextBlock[] }

export type CandidateKind =
  'text' | 'email' | 'iban' | 'date' | 'amount' | 'phone' | 'company' | 'address'

export type CandidateExcerpt = { before: string; after: string }

export type CandidateDocument = {
  id: string
  /** Occurrences that can become chips. */
  count: number
  /** Occurrences whose formatting changes in the middle, left as they are. */
  skipped: number
  /** The first occurrences, in document order, with the text around them. */
  excerpts: CandidateExcerpt[]
}

export type VariableCandidate = {
  text: string
  kind: CandidateKind
  count: number
  skipped: number
  documents: CandidateDocument[]
}

export type FindOptions = {
  minDocuments?: number
  /** Values that variables already hold. */
  existingValues?: string[]
  maxCandidates?: number
}

const MIN_LENGTH = 3
const MAX_LENGTH = 120
const MAX_WORDS = 8
const EXCERPTS = 5
const EXCERPT_LENGTH = 40

const words = (list: string): string[] => list.split(' ')

/** Words that start or end no value, for each language of the interface. */
const STOP_WORDS = new Set([
  ...words(
    'a an the of to in on at by for from with and or as is are was be been this that these those ' +
      'it its our your their his her we you they not no if between under into per company'
  ),
  ...words(
    'le la les l un une des du de d et ou à au aux en dans par pour sur sous avec sans entre est ' +
      'sont ce cet cette ces son sa ses leur leurs notre votre nos vos il elle ils elles nous vous ' +
      'on ne pas que qui dont où se si plus société entreprise'
  ),
  ...words('の に は を が と で も へ や から まで より です ます する した')
])

const STOP_PHRASES = new Set([
  'table of contents',
  'page',
  'date',
  'signature',
  'name',
  'total',
  'introduction',
  'conclusion',
  'sommaire',
  'table des matières',
  'nom',
  'lu et approuvé',
  '目次',
  '日付',
  '署名',
  '以上'
])

const MONTHS =
  'january|february|march|april|may|june|july|august|september|october|november|december|' +
  'janvier|février|mars|avril|mai|juin|juillet|août|septembre|octobre|novembre|décembre'
const STREETS =
  'rue|avenue|av\\.|boulevard|bd|place|chemin|route|allée|quai|impasse|street|road|lane|square'
const CURRENCY = '(?:€|\\$|£|¥|EUR|USD|GBP|CHF|JPY|円)'
const COMPANY_SUFFIX =
  '(?:SARL|SASU|SAS|SA|EURL|SCI|Ltd\\.?|Limited|LLC|LLP|Inc\\.?|Corp\\.?|GmbH|AG|PLC|BV|NV|株式会社)'

/** In this order: a piece of a value already read is not read again as another. */
const TYPED_VALUES: Array<[Exclude<CandidateKind, 'text'>, RegExp]> = [
  ['email', /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/gu],
  [
    'iban',
    /(?<![\p{L}\p{N}])[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){2,7}(?: ?[A-Z0-9]{1,3})?(?![\p{L}\p{N}])/gu
  ],
  [
    'date',
    new RegExp(
      '(?<![\\p{L}\\p{N}./-])(?:\\d{4}-\\d{2}-\\d{2}|\\d{1,2}([./-])\\d{1,2}\\1\\d{4}|' +
        `\\d{1,2}(?:er|st|nd|rd|th)? (?:${MONTHS}) \\d{4}|(?:${MONTHS}) \\d{1,2}, \\d{4})(?![\\p{L}\\p{N}])`,
      'giu'
    )
  ],
  [
    'amount',
    new RegExp(
      `(?<![\\p{L}\\p{N}])(?:${CURRENCY}\\s?\\d+(?:[\\s.,]\\d+)*|\\d+(?:[\\s.,]\\d+)*\\s?${CURRENCY})(?![\\p{L}\\p{N}])`,
      'gu'
    )
  ],
  [
    'phone',
    /(?<![\p{L}\p{N}])(?:\+\d{1,3}|\(?0\d{0,4}\)?)(?:[\s.-]?\(?\d{1,4}\)?){2,6}(?![\p{L}\p{N}])/gu
  ],
  [
    'address',
    new RegExp(
      `(?<![\\p{L}\\p{N}])(?:\\d+(?: ?(?:bis|ter))?,? (?:${STREETS}) [^\\n;:.]{0,50}?|(?:${STREETS}) [^\\n;:.]{0,50}?),? ` +
        '\\d{4,5} \\p{L}[\\p{L}-]*(?![\\p{L}\\p{N}])',
      'giu'
    )
  ],
  [
    'company',
    new RegExp(
      `(?<![\\p{L}\\p{N}])(?:[\\p{Lu}\\d][\\p{L}\\p{N}'’.-]* (?:(?:&|et|and) )?){1,5}${COMPANY_SUFFIX}(?![\\p{L}\\p{N}])`,
      'gu'
    )
  ]
]

const WORD = /[\p{L}\p{N}\p{M}_]+/gu
const WORD_CHAR = /[\p{L}\p{N}\p{M}_]/u
const isWordBefore = (text: string, at: number): boolean => {
  if (at <= 0) return false
  const low = text.charCodeAt(at - 1)
  return WORD_CHAR.test(low >= 0xdc00 && low <= 0xdfff ? text.slice(at - 2, at) : text[at - 1])
}
const isWordAt = (text: string, at: number): boolean =>
  at < text.length && WORD_CHAR.test(String.fromCodePoint(text.codePointAt(at)!))

/** Where `value` stands as whole words; the editor finds the same places. */
export function findValue(text: string, value: string): number[] {
  const found: number[] = []
  let at = text.indexOf(value)
  while (at !== -1) {
    const whole = !isWordBefore(text, at) && !isWordAt(text, at + value.length)
    if (whole) found.push(at)
    at = text.indexOf(value, whole ? at + value.length : at + 1)
  }
  return found
}

// --- Words -------------------------------------------------------------------

type Word = { start: number; end: number; block: number; run: number; soft: boolean }

const ABBREVIATION = /^(?:ltd|inc|corp|co|mr|mrs|dr|st|av|(?:\p{L}\.)+\p{L})$/iu

/**
 * The words of a block without the punctuation around them. A new run starts
 * where a value cannot continue: the end of a sentence, a colon, a bracket, a
 * chip. A comma does not end one ("Rue 12, 69000 Lyon").
 */
function readWords(text: string, block: number, firstRun: number, into: Word[]): number {
  let run = firstRun
  for (const token of text.matchAll(/[^\s\uFFFC]+|\uFFFC/gu)) {
    const raw = token[0]
    if (raw === OBJECT_CHAR) {
      run += 1
      continue
    }
    if (raw === '&' || raw === '/' || raw === '+') {
      into.push({ start: token.index, end: token.index + 1, block, run, soft: true })
      continue
    }
    // "l'ACME", "d'ACME": the value starts after the elision.
    const lead = /^[^\p{L}\p{N}€$£¥+]*(?:(?:[cdjlmnst]|qu)['’](?=\p{L}))?/iu.exec(raw)![0]
    const rest = raw.slice(lead.length)
    let trail = /[^\p{L}\p{N}\p{M}€$£¥%]*$/u.exec(rest)![0]
    const core = rest.slice(0, rest.length - trail.length)
    if (!core) {
      run += 1
      continue
    }
    const abbreviated = trail.startsWith('.') && ABBREVIATION.test(core)
    if (abbreviated) trail = trail.slice(1)
    if (/[([«"“„]/.test(lead)) run += 1
    const start = token.index + lead.length
    into.push({ start, end: start + core.length + (abbreviated ? 1 : 0), block, run, soft: false })
    if (/[.:;!?)\]»"”…。、]/.test(trail)) run += 1
  }
  return run + 1
}

type Gram = {
  count: number
  documents: number
  lastDocument: number
  first: number
  inner: boolean
}

/**
 * Repeated runs of 2 to 8 words that nothing longer explains. A run always
 * followed (or preceded) by the same word belongs to the longer run; one that
 * goes on past 8 words is a passage of a template, not a value.
 */
function repeatedRuns(
  texts: string[],
  documentOf: number[],
  allWords: Word[],
  minDocuments: number
): string[] {
  const found: string[] = []
  const textOf = (first: number, last: number): string =>
    texts[allWords[first].block].slice(allWords[first].start, allWords[last].end)
  const isWeak = (index: number): boolean =>
    allWords[index].soft || STOP_WORDS.has(textOf(index, index).toLowerCase())

  let previous = new Map<string, Gram>()
  let repeated: Uint8Array = new Uint8Array(allWords.length).fill(1)
  for (let size = 1; size <= MAX_WORDS + 1; size += 1) {
    const grams = new Map<string, Gram>()
    const positions: number[] = []
    for (let first = 0; first + size <= allWords.length; first += 1) {
      const last = first + size - 1
      if (allWords[first].run !== allWords[last].run) continue
      // It can only repeat if both of its shorter halves do.
      if (size > 1 && !(repeated[first] && repeated[first + 1])) continue
      positions.push(first)
      const key = textOf(first, last)
      const document = documentOf[allWords[first].block]
      const gram = grams.get(key)
      if (!gram) {
        grams.set(key, { count: 1, documents: 1, lastDocument: document, first, inner: false })
      } else {
        gram.count += 1
        if (gram.lastDocument !== document) gram.documents += 1
        gram.lastDocument = document
      }
    }
    for (const [key, gram] of grams) if (gram.documents < minDocuments) grams.delete(key)

    for (const gram of grams.values()) {
      if (size === 1) break
      for (const [first, last] of [
        [gram.first, gram.first + size - 2],
        [gram.first + 1, gram.first + size - 1]
      ]) {
        const part = previous.get(textOf(first, last))
        if (part?.count === gram.count) part.inner = true
      }
    }
    if (size > 2) {
      for (const gram of previous.values()) {
        if (gram.inner) continue
        let first = gram.first
        let last = gram.first + size - 2
        while (first < last && isWeak(first)) first += 1
        while (last > first && isWeak(last)) last -= 1
        if (last > first) found.push(textOf(first, last))
      }
    }
    if (!grams.size) break
    const next = new Uint8Array(allWords.length)
    for (const first of positions) {
      if (grams.has(textOf(first, first + size - 1))) next[first] = 1
    }
    repeated = next
    previous = grams
  }
  return found
}

// --- Candidates --------------------------------------------------------------

/** The typed values of a block, without the "Société" or "Entre" before a name. */
function typedValues(text: string): Array<[string, CandidateKind]> {
  const found: Array<[string, CandidateKind]> = []
  const taken: Array<[number, number]> = []
  for (const [kind, pattern] of TYPED_VALUES) {
    for (const match of text.matchAll(pattern)) {
      const from = match.index
      const to = from + match[0].length
      if (taken.some(([start, end]) => from < end && to > start)) continue
      let value = match[0].trim()
      if (kind === 'phone') {
        const digits = value.replace(/\D/g, '').length
        if (digits < 8 || digits > 15) continue
      }
      if (kind === 'company') {
        for (;;) {
          const [first] = value.split(' ', 1)
          if (!STOP_WORDS.has(first.toLowerCase())) break
          value = value.slice(first.length + 1)
        }
        if (!value.includes(' ')) continue
      }
      taken.push([from, to])
      found.push([value, kind])
    }
  }
  return found
}

function isUsable(text: string): boolean {
  return (
    text.length >= MIN_LENGTH &&
    text.length <= MAX_LENGTH &&
    // A variable reads these as a formula or a reference.
    !/^=|[{}\uFFFC]/.test(text) &&
    /[\p{L}\p{N}]/u.test(text) &&
    !STOP_PHRASES.has(text.toLowerCase()) &&
    !text
      .toLowerCase()
      .split(/\s+/)
      .every((word) => STOP_WORDS.has(word))
  )
}

/** For each word, the blocks it is in: a value is only looked for in those. */
function indexWords(documents: SuggestionDocument[]): Map<string, Map<number, TextBlock[]>> {
  const index = new Map<string, Map<number, TextBlock[]>>()
  documents.forEach(({ blocks }, document) => {
    for (const block of blocks) {
      for (const word of new Set(block.text.match(WORD))) {
        let places = index.get(word)
        if (!places) index.set(word, (places = new Map()))
        const inDocument = places.get(document)
        if (inDocument) inDocument.push(block)
        else places.set(document, [block])
      }
    }
  })
  return index
}

function countIn(id: string, blocks: TextBlock[], value: string): CandidateDocument | null {
  const result: CandidateDocument = { id, count: 0, skipped: 0, excerpts: [] }
  for (const { text, breaks } of blocks) {
    for (const at of findValue(text, value)) {
      const end = at + value.length
      if (breaks.some((position) => position > at && position < end)) {
        result.skipped += 1
        continue
      }
      result.count += 1
      if (result.excerpts.length < EXCERPTS) {
        const clean = (part: string): string => part.replaceAll(OBJECT_CHAR, ' ')
        result.excerpts.push({
          before: clean(text.slice(Math.max(0, at - EXCERPT_LENGTH), at)),
          after: clean(text.slice(end, end + EXCERPT_LENGTH))
        })
      }
    }
  }
  return result.count || result.skipped ? result : null
}

const byReach = (a: VariableCandidate, b: VariableCandidate): number =>
  b.documents.length - a.documents.length ||
  b.count - a.count ||
  b.text.length - a.text.length ||
  (a.text < b.text ? -1 : 1)

/** The repeated values, those in the most documents first. */
export function findVariableCandidates(
  documents: SuggestionDocument[],
  options: FindOptions = {}
): VariableCandidate[] {
  const minDocuments = Math.max(2, options.minDocuments ?? 2)
  const existing = new Set((options.existingValues ?? []).map((value) => value.trim()))

  const texts: string[] = []
  const documentOf: number[] = []
  const allWords: Word[] = []
  const kinds = new Map<string, CandidateKind>()
  // A value is kept only if it is in several documents: count before looking.
  const seenIn = new Map<string, Set<number>>()
  const see = (value: string, document: number, kind: CandidateKind): void => {
    if (!seenIn.has(value)) seenIn.set(value, new Set())
    seenIn.get(value)!.add(document)
    if (kind !== 'text' || !kinds.has(value)) kinds.set(value, kind)
  }

  let run = 0
  documents.forEach((document, index) => {
    for (const { text } of document.blocks) {
      const block = texts.push(text) - 1
      documentOf.push(index)
      const firstWord = allWords.length
      const firstRun = run
      run = readWords(text, block, run, allWords)
      const count = allWords.length - firstWord
      // A short paragraph or a table cell, whole.
      const single = count > 0 && allWords[firstWord].run === allWords[allWords.length - 1].run
      if (single && count <= MAX_WORDS && allWords[firstWord].run >= firstRun) {
        const whole = text.slice(allWords[firstWord].start, allWords[allWords.length - 1].end)
        see(whole, index, 'text')
      }
      for (const [value, kind] of typedValues(text)) see(value, index, kind)
    }
  })

  const values = new Set(
    [...seenIn].filter(([, where]) => where.size >= minDocuments).map(([value]) => value)
  )
  for (const value of repeatedRuns(texts, documentOf, allWords, minDocuments)) values.add(value)

  const looksLikeValue = (value: string): number =>
    kinds.get(value) && kinds.get(value) !== 'text' ? 2 : /\p{Lu}|\p{N}/u.test(value) ? 1 : 0
  const maxCandidates = options.maxCandidates ?? 200
  const index = indexWords(documents)
  const candidates = [...values]
    .filter((value) => isUsable(value) && !existing.has(value))
    .sort((a, b) => looksLikeValue(b) - looksLikeValue(a) || (a < b ? -1 : 1))
    .slice(0, maxCandidates * 5)
    .map((text): VariableCandidate => {
      // Of its words, the one in the fewest documents.
      const [places] = text
        .match(WORD)!
        .map((word) => index.get(word) ?? new Map<number, TextBlock[]>())
        .sort((a, b) => a.size - b.size)
      const found = [...places].flatMap(
        ([document, blocks]) => countIn(documents[document].id, blocks, text) ?? []
      )
      return {
        text,
        kind: kinds.get(text) ?? 'text',
        count: found.reduce((sum, { count }) => sum + count, 0),
        skipped: found.reduce((sum, { skipped }) => sum + skipped, 0),
        documents: found
      }
    })
    .filter(({ documents: found }) => found.filter(({ count }) => count).length >= minDocuments)

  // The same occurrences under two texts: the typed value, else the longer one.
  const total = (candidate: VariableCandidate): number => candidate.count + candidate.skipped
  const isPartOf = (part: VariableCandidate, whole: VariableCandidate): boolean =>
    part.text.length < whole.text.length &&
    total(part) === total(whole) &&
    findValue(whole.text, part.text).length > 0
  return candidates
    .filter((candidate) =>
      candidate.kind === 'text'
        ? !candidates.some(
            (other) =>
              isPartOf(candidate, other) || (other.kind !== 'text' && isPartOf(other, candidate))
          )
        : !candidates.some((other) => other.kind !== 'text' && isPartOf(candidate, other))
    )
    .sort((a, b) => looksLikeValue(b.text) - looksLikeValue(a.text) || byReach(a, b))
    .slice(0, maxCandidates)
    .sort(byReach)
}

// --- Names -------------------------------------------------------------------

const nameKey = (name: string): string => name.trim().toLowerCase()

/** A readable name for a value, that no variable (nor the value itself) has. */
function suggestVariableName(text: string, taken: ReadonlySet<string>): string {
  const plain = text
    .normalize('NFD')
    .replace(/\p{Mn}/gu, '')
    .normalize('NFC')
    .toLowerCase()
  const base = toCellVarName(plain.slice(0, 40)) || 'variable'
  let name = base
  // A text variable named like its own value would refer to itself.
  for (let n = 2; taken.has(nameKey(name)) || nameKey(name) === nameKey(text); n += 1) {
    name = `${base}_${n}`
  }
  return name
}

/** A name for each value, all different. */
export function suggestVariableNames(texts: string[], taken: ReadonlySet<string>): string[] {
  const used = new Set(taken)
  return texts.map((text) => {
    const name = suggestVariableName(text, used)
    used.add(nameKey(name))
    return name
  })
}

export { nameKey as variableNameKey }
