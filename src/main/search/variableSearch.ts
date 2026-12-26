import { Parser } from 'htmlparser2'

/**
 * Finds the variable chips of a saved document (#139).
 *
 * A chip is saved as
 * `<span name="client" value="ACME" class="variable-chip" data-variable="client">{client}</span>`,
 * or as `<var name="client">` in older documents. It is found by its name, not
 * by its text: the plain word "client" is not a use of the variable.
 */

export type VariableUsage = {
  line: number
  column: number
  length: number
  preview: string
  before: string
  match: string
  after: string
}

const HTML_DOCUMENT = /\.(html?|sddoc)$/i
const MAY_HOLD_CHIPS = /data-variable|<var\b/i
const HIDDEN_ELEMENTS = new Set(['script', 'style', 'template'])
const LINE_BREAKS = new Set(
  'address article blockquote br div figure h1 h2 h3 h4 h5 h6 hr li ol p pre section table tr ul'.split(
    ' '
  )
)

export function canHoldVariables(filePath: string): boolean {
  return HTML_DOCUMENT.test(filePath)
}

/** `client`, `@client`, `{client}` and `{{client}}` all name the variable `client`. */
export function normalizeVariableQuery(query: string): string {
  return query
    .trim()
    .replace(/^\{+|\}+$/g, '')
    .trim()
    .replace(/^@/, '')
    .trim()
}

// The editor resolves names without regard to case or outer spaces.
const nameKey = (name: string): string => name.trim().toLowerCase()

type OpenChip = { name: string; legacy: boolean; start: number; text: string; holdsChip: boolean }

/**
 * The chips of the variable `name`, in document order, `limit` at most.
 *
 * Runs in the main process on files of several megabytes: every step must cost
 * the size of what it reads, never the size of the text gathered so far.
 */
export function findVariableUsages(html: string, name: string, limit = Infinity): VariableUsage[] {
  const wanted = nameKey(name)
  if (!wanted || !MAY_HOLD_CHIPS.test(html)) return []

  // The visible text, piece by piece. A line break is a piece of its own.
  const pieces: string[] = []
  const found: number[] = []
  let hiddenDepth = 0
  // One entry per open element, so that a closing tag finds its own chip.
  const open: Array<OpenChip | null> = []
  const openChips: OpenChip[] = []

  const newLine = (): void => {
    if (pieces.length > 0 && pieces[pieces.length - 1] !== '\n') pieces.push('\n')
  }

  const parser = new Parser({
    onopentag(tag, attributes) {
      if (HIDDEN_ELEMENTS.has(tag)) hiddenDepth += 1
      if (LINE_BREAKS.has(tag)) newLine()
      const legacy = tag === 'var'
      const chipName = attributes['data-variable'] ?? (legacy ? attributes.name : undefined)
      const chip =
        chipName && !hiddenDepth
          ? { name: chipName, legacy, start: pieces.length, text: '', holdsChip: false }
          : null
      open.push(chip)
      if (chip) openChips.push(chip)
    },
    ontext(data) {
      if (hiddenDepth || !data) return
      if (openChips.length > 0) openChips[openChips.length - 1].text += data
      pieces.push(data.replace(/\s{2,}|[^\S ]/g, ' '))
    },
    onclosetag(tag) {
      const chip = open.pop()
      if (HIDDEN_ELEMENTS.has(tag)) hiddenDepth -= 1
      if (chip) {
        openChips.pop()
        // Some saved chips sit in a second span with the same attributes, which
        // can also hold typed text: only the inner one is a chip.
        const isChip = !chip.holdsChip && (chip.legacy || chip.text.trim() === `{${chip.name}}`)
        if (isChip) {
          pieces.length = chip.start
          pieces.push(`@${chip.name}`)
          if (found.length < limit && nameKey(chip.name) === wanted) found.push(chip.start)
        }
        const outer = openChips[openChips.length - 1]
        if (outer) {
          outer.text += chip.text
          outer.holdsChip ||= isChip || chip.holdsChip
        }
      }
      if (LINE_BREAKS.has(tag)) newLine()
    }
  })
  parser.end(html)

  return describe(pieces, found)
}

/** Each piece of `found` with its line around it. */
function describe(pieces: string[], found: number[]): VariableUsage[] {
  const usages: VariableUsage[] = []
  let line = 1
  let lineStart = 0
  for (let next = 0; next < found.length; line += 1) {
    const lineBreak = pieces.indexOf('\n', lineStart)
    const lineEnd = lineBreak === -1 ? pieces.length : lineBreak
    if (found[next] < lineEnd) {
      const lineText = pieces.slice(lineStart, lineEnd).join('')
      const preview = lineText.trim()
      let column = 0
      for (let index = lineStart; index < lineEnd; index += 1) {
        const { length } = pieces[index]
        if (index === found[next]) {
          usages.push({
            line,
            column: column + 1,
            length,
            preview,
            before: lineText.slice(0, column),
            match: pieces[index],
            after: lineText.slice(column + length)
          })
          next += 1
        }
        column += length
      }
    }
    lineStart = lineEnd + 1
  }
  return usages
}
