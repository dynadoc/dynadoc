/**
 * Finds a query in a text. The main process (search and replace across files)
 * and the Search sidebar share it, so both agree on what a match is.
 *
 * No DOM, Node or Electron import: tests/smoke/text-match.test.mjs runs it.
 */

export interface TextMatchOptions {
  isRegex?: boolean
  caseSensitive?: boolean
  wholeWord?: boolean
  ignoreAccents?: boolean
}

/** Offsets in the text that was searched, not in its normalized form. */
export interface TextRange {
  start: number
  end: number
}

/** A stretch of text whose normalized form differs from what is stored. */
interface Edit extends TextRange {
  foldedStart: number
  foldedEnd: number
}

// What can change when normalized, one piece at a time: decomposed Korean
// syllables, a letter with its combining marks, any other non-ASCII character.
const PIECES =
  /[\u1100-\u1112][\u1161-\u1175][\u11a8-\u11c2]?|[\uac00-\ud7a3][\u11a8-\u11c2]|[\0-\x7f]\p{M}+|[^\0-\x7f]\p{M}*/gu

const WORD = '\\p{L}\\p{N}\\p{M}_'

function normalizePiece(piece: string, ignoreAccents: boolean): string {
  if (!ignoreAccents) return piece.normalize('NFC')
  // NFC again at the end: NFD also splits Korean syllables, which are not accents.
  return piece.normalize('NFD').replace(/\p{M}/gu, '').normalize('NFC')
}

function fold(text: string, ignoreAccents: boolean): { folded: string; edits: Edit[] } {
  const edits: Edit[] = []
  if (!ignoreAccents && text === text.normalize('NFC')) return { folded: text, edits }

  let shift = 0
  const folded = text.replace(PIECES, (piece, start: number) => {
    const normalized = normalizePiece(piece, ignoreAccents)
    if (normalized !== piece) {
      const foldedStart = start + shift
      edits.push({
        start,
        end: start + piece.length,
        foldedStart,
        foldedEnd: foldedStart + normalized.length
      })
      shift += normalized.length - piece.length
    }
    return normalized
  })
  return { folded, edits }
}

let bmpWord = ''

/** WORD for a pattern without the `u` flag, which has no `\p{…}`: its ranges, listed. */
function wordWithoutUnicodeFlag(): string {
  if (bmpWord) return bmpWord
  const isWord = new RegExp(`[${WORD}]`, 'u')
  const escape = (code: number): string => `\\u${code.toString(16).padStart(4, '0')}`
  let first = -1
  for (let code = 0; code <= 0x10000; code += 1) {
    const inside = code < 0x10000 && isWord.test(String.fromCharCode(code))
    if (inside && first < 0) first = code
    if (!inside && first >= 0) {
      bmpWord += `${escape(first)}-${escape(code - 1)}`
      first = -1
    }
  }
  return bmpWord
}

function compile(source: string, options: TextMatchOptions): RegExp {
  // `\b` only knows ASCII letters, with or without the `u` flag.
  const wrap = (word: string): string =>
    options.wholeWord ? `(?<![${word}])(?:${source})(?![${word}])` : source
  const flags = options.caseSensitive ? 'g' : 'gi'
  try {
    return new RegExp(wrap(WORD), `${flags}u`)
  } catch {
    // Some patterns are only valid without `u`: a lone `{`, `\-` outside a class.
    return new RegExp(options.wholeWord ? wrap(wordWithoutUnicodeFlag()) : source, flags)
  }
}

/**
 * Prepares a search. The function returned lists the matches of a text, in
 * order and without overlap. A letter and its accents are matched as a whole,
 * however they are stored.
 *
 * Throws on an invalid regular expression.
 */
export function createTextMatcher(
  query: string,
  options: TextMatchOptions = {}
): (text: string) => Generator<TextRange> {
  const ignoreAccents = Boolean(options.ignoreAccents)
  const { folded: needle } = fold(query, ignoreAccents)
  const matcher = compile(
    options.isRegex ? needle : needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
    options
  )

  return function* (text) {
    // A query made only of accents has nothing left to look for.
    if (!needle) return
    const { folded, edits } = fold(text, ignoreAccents)

    // Offsets are asked for in increasing order, so one pass over `edits` is enough.
    let next = 0
    let shift = 0
    const toOriginal = (at: number, side: 'start' | 'end'): number => {
      while (next < edits.length && edits[next].foldedEnd <= at) {
        shift = edits[next].end - edits[next].foldedEnd
        next += 1
      }
      const edit = edits[next]
      return edit && at > edit.foldedStart ? edit[side] : at + shift
    }

    let last = 0
    for (const found of folded.matchAll(matcher)) {
      const start = toOriginal(found.index, 'start')
      const end = toOriginal(found.index + found[0].length, 'end')
      if (start < last) continue
      last = end
      yield { start, end }
    }
  }
}

/** Replaces every match; `replacement` is inserted as it is. */
export function replaceMatches(
  text: string,
  matches: Iterable<TextRange>,
  replacement: string
): { text: string; count: number } {
  let result = ''
  let last = 0
  let count = 0
  for (const { start, end } of matches) {
    result += text.slice(last, start) + replacement
    last = end
    count += 1
  }
  return { text: result + text.slice(last), count }
}
