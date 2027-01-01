/**
 * Replaces values with variable chips in one document. No DOM:
 * tests/smoke/find-replace.test.mjs runs it.
 */
import type { Node as PMNode } from 'prosemirror-model'
import type { Transaction } from 'prosemirror-state'
import { findMatches, type Match } from '../../CustomFindReplaceExtension/findMatches'
import { CustomVarExtensionProps } from '../utils/common.utils'
import { SHEET_TABLE } from './documentText'

export type ChipReplacement = { text: string; name: string }
export type ChipCounts = { replaced: number; skipped: number }

/**
 * Whether the match can become a chip: not in protected or included content,
 * not in a table that calculates (a total would lose the number), not in code, and with one formatting (a chip has one, the rest would be lost).
 */
function isReplaceable(doc: PMNode, { from, to, locked }: Match): boolean {
  if (locked) return false
  const $from = doc.resolve(from)
  const { parent } = $from
  const chip = doc.type.schema.nodes[CustomVarExtensionProps.name]
  if (parent.type.spec.code) return false
  for (let depth = $from.depth; depth > 0; depth--) {
    if ($from.node(depth).attrs[SHEET_TABLE]) return false
  }
  if (!parent.canReplaceWith($from.index(), doc.resolve(to).indexAfter(), chip)) return false
  const node = doc.nodeAt(from)
  return (
    !!node?.isText &&
    !node.marks.some((mark) => mark.type.spec.code) &&
    // Text of one formatting is one node.
    node.nodeSize - $from.textOffset >= to - from
  )
}

/** The occurrences of `text` that `replaceWithChips` replaces, in order. */
export function findReplaceable(doc: PMNode, text: string): { matches: Match[]; skipped: number } {
  const all = findMatches(doc, text, { caseSensitive: true, wholeWord: true })
  const matches = all.filter((match) => isReplaceable(doc, match))
  return { matches, skipped: all.length - matches.length }
}

/** Fills `tr`, one undo step for the whole document; the result follows `items`. */
export function replaceWithChips(tr: Transaction, items: ChipReplacement[]): ChipCounts[] {
  const chip = tr.doc.type.schema.nodes[CustomVarExtensionProps.name]
  const counts = items.map(() => ({ replaced: 0, skipped: 0 }))
  // Longest first: "Rue 12, 69000 Lyon" before the "Lyon" inside it.
  const order = items.map((_, index) => index)
  order.sort((a, b) => items[b].text.length - items[a].text.length)
  for (const index of order) {
    const { text, name } = items[index]
    const { matches, skipped } = findReplaceable(tr.doc, text)
    // Last to first, so the positions still to come stay valid.
    for (const { from, to } of matches.reverse()) {
      tr.replaceWith(from, to, chip.create({ name, value: text }, null, tr.doc.nodeAt(from)?.marks))
    }
    counts[index] = { replaced: matches.length, skipped }
  }
  // Only text goes away: no warning about deleting embedded content.
  tr.setMeta('bypassWarning', true)
  return counts
}
