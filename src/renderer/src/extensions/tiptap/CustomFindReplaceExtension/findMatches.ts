/**
 * Finding and replacing text in a ProseMirror document. The find bar and the
 * replace commands share it. No DOM: tests/smoke/find-replace.test.mjs runs it.
 */
import type { Node as PMNode } from 'prosemirror-model'
import type { Transaction } from 'prosemirror-state'
import { CustomFileIncludeExtensionProps } from '../CustomFileIncludeExtension/utils/common.utils'
import { createTextMatcher } from '../../../shared/textMatch'
import { getMonacoContentBySrc } from './monacoContentRegistry'

export interface FindOptions {
  caseSensitive?: boolean
  wholeWord?: boolean
  ignoreAccents?: boolean
}

export interface Match {
  from: number
  to: number
  isAtom?: boolean // true for Monaco block matches (whole-node decoration)
  locked?: boolean // found, but must not be replaced
}

const MONACO_NODE_NAME = 'monacoCodeBlock'

// Stands for an inline node in a block's text, so no match can cross it.
const OBJECT_CHAR = '\uFFFC'

/**
 * The find bar uses the same matcher as search across files: Unicode whole
 * word, composed and decomposed accents, and optional accent folding. Offsets
 * stay in the original text, so highlights cover the stored characters.
 */
function createMatcher(
  query: string,
  options: FindOptions
): ((text: string) => Generator<{ start: number; end: number }>) | null {
  if (!query || query.includes(OBJECT_CHAR)) return null
  return createTextMatcher(query, options)
}

/** Text deleted with tracking belongs to the review until it is settled. */
function hasDeleted(block: PMNode, from: number, to: number): boolean {
  let isFound = false
  block.nodesBetween(from, to, (node) => {
    if (node.marks.some((mark) => mark.type.name === 'deletion')) isFound = true
  })
  return isFound
}

/** The text of an inline container, one character per document position. */
function inlineText(node: PMNode): string {
  let text = ''
  node.forEach((child) => {
    if (child.isText) text += child.text
    else if (child.type.name === 'hardBreak') text += '\n'
    else text += OBJECT_CHAR.repeat(child.nodeSize)
  })
  return text
}

/**
 * Whether the text inside a node is not the document's to change: an atom, or an
 * included file (shown read-only, and read again from its source).
 */
const locksContent = (node: PMNode): boolean =>
  node.isAtom || node.type.name === CustomFileIncludeExtensionProps.name

/**
 * Every match in document order. A match may span several text nodes of the
 * same block, so a formatting change inside it does not hide it.
 */
export function findMatches(doc: PMNode, query: string, options: FindOptions = {}): Match[] {
  const matcher = createMatcher(query, options)
  if (!matcher) return []
  const results: Match[] = []

  const visit = (node: PMNode, start: number, locked: boolean): void => {
    if (node.inlineContent) {
      for (const found of matcher(inlineText(node))) {
        results.push({
          from: start + found.start,
          to: start + found.end,
          locked: locked || hasDeleted(node, found.start, found.end)
        })
      }
    }
    node.forEach((child, offset) => {
      const pos = start + offset
      if (child.type.name === MONACO_NODE_NAME) {
        // Monaco code block: search in registered file content
        const content = getMonacoContentBySrc(child.attrs.src || '')
        if (content && !matcher(content).next().done) {
          results.push({ from: pos, to: pos + child.nodeSize, isAtom: true, locked: true })
        }
      } else if (!child.isLeaf) {
        visit(child, pos + 1, locked || locksContent(child))
      }
    })
  }
  visit(doc, 0, false)

  // A block's own text is searched before the inline nodes nested in it.
  return results.sort((a, b) => a.from - b.from)
}

/** Replaces one match; the new text takes the formatting of its first character. */
export function replaceMatch(tr: Transaction, match: Match, replacement: string): void {
  if (!replacement) {
    // Only text goes away: a match in a table must not raise the warning about
    // deleting embedded content (CustomDeleteWarningExtension).
    tr.delete(match.from, match.to).setMeta('bypassWarning', true)
    return
  }
  const marks = tr.doc.nodeAt(match.from)?.marks
  tr.replaceWith(match.from, match.to, tr.doc.type.schema.text(replacement, marks))
}

/** Replaces every match that can be; returns how many were. */
export function replaceAllMatches(
  tr: Transaction,
  query: string,
  replacement: string,
  options: FindOptions = {}
): number {
  const matches = findMatches(tr.doc, query, options).filter((match) => !match.locked)
  // Last to first, so the positions still to come stay valid.
  for (const match of matches.reverse()) replaceMatch(tr, match, replacement)
  return matches.length
}
