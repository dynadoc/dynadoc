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

/** Every chip of the variable `name`, in document order. */
export function findVariableUsages(html: string, name: string): VariableUsage[] {
  const wanted = nameKey(name)
  if (!wanted) return []

  let text = ''
  let hiddenDepth = 0
  const chips: Array<{ start: number; end: number }> = []
  // One entry per open element, so that a closing tag finds its own chip.
  const open: Array<OpenChip | null> = []

  const newLine = (): void => {
    if (text && !text.endsWith('\n')) text += '\n'
  }

  const parser = new Parser({
    onopentag(tag, attributes) {
      if (HIDDEN_ELEMENTS.has(tag)) hiddenDepth += 1
      if (LINE_BREAKS.has(tag)) newLine()
      const legacy = tag === 'var'
      const chipName = attributes['data-variable'] ?? (legacy ? attributes.name : undefined)
      open.push(
        chipName && !hiddenDepth
          ? { name: chipName, legacy, start: text.length, text: '', holdsChip: false }
          : null
      )
    },
    ontext(data) {
      if (hiddenDepth) return
      for (const chip of open) if (chip) chip.text += data
      text += data.replace(/\s+/g, ' ')
    },
    onclosetag(tag) {
      const chip = open.pop()
      if (HIDDEN_ELEMENTS.has(tag)) hiddenDepth -= 1
      // Some saved chips sit in a second span with the same attributes, which
      // can also hold typed text: only the inner one is a chip.
      if (chip && !chip.holdsChip && (chip.legacy || chip.text.trim() === `{${chip.name}}`)) {
        for (const outer of open) if (outer) outer.holdsChip = true
        const label = `@${chip.name}`
        text = text.slice(0, chip.start) + label
        if (nameKey(chip.name) === wanted) {
          chips.push({ start: chip.start, end: chip.start + label.length })
        }
      }
      if (LINE_BREAKS.has(tag)) newLine()
    }
  })
  parser.end(html)

  let line = 1
  let lineStart = 0
  return chips.map(({ start, end }) => {
    for (let next = text.indexOf('\n', lineStart); next !== -1 && next < start;) {
      line += 1
      lineStart = next + 1
      next = text.indexOf('\n', lineStart)
    }
    const lineEnd = text.indexOf('\n', end)
    const lineText = text.slice(lineStart, lineEnd === -1 ? undefined : lineEnd)
    return {
      line,
      column: start - lineStart + 1,
      length: end - start,
      preview: lineText.trim(),
      before: lineText.slice(0, start - lineStart),
      match: text.slice(start, end),
      after: lineText.slice(end - lineStart)
    }
  })
}
