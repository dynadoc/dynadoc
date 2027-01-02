/**
 * The document as its readers get it, for every export: without the notes, the
 * hidden texts and the conditional texts that are off. A protected text leaves
 * as a mask, also when it is open on this screen.
 */
import type { JSONContent } from '@tiptap/core'
import { isMet, type Condition } from '../CustomConditionExtension/conditions'
import { maskOf } from './coveredText'

/** What is left of these without their text is nothing. */
const EMPTIED = new Set([
  'bulletList',
  'orderedList',
  'taskList',
  'listItem',
  'taskItem',
  'blockquote'
])

const isCondition = (mark: { type: string }): boolean => mark.type === 'condition'

export function readerContent(
  node: JSONContent,
  valueOf: (variable: string) => unknown
): JSONContent | null {
  const condition = node.marks?.find(isCondition)
  if (node.type === 'visibility') return null
  if (condition && !isMet(condition.attrs as Condition, valueOf(condition.attrs?.variable))) {
    return null
  }
  const marks = node.marks?.filter((mark) => !isCondition(mark))
  if (node.type === 'shield') {
    const { shieldMethod, label, originalValueLength, value } = node.attrs ?? {}
    const length = originalValueLength || String(value ?? '').length || 8
    const text = shieldMethod === 'lock' && label ? `[${label}]` : maskOf(length)
    return { type: 'text', text, ...(marks?.length ? { marks } : {}) }
  }
  const next: JSONContent = { ...node, ...(condition ? { marks } : {}) }
  if (!node.content?.length) return next
  next.content = node.content
    .map((child) => readerContent(child, valueOf))
    .filter((child): child is JSONContent => child !== null)
  if (next.content.length) return next
  const isText = node.content.some((child) => child.type === 'text')
  // A paragraph of notes only is an empty line; one that is off is not there.
  if (isText || EMPTIED.has(node.type ?? '')) return null
  return node.content.some((child) => child.type === 'visibility')
    ? { ...next, content: undefined }
    : { ...next, content: [{ type: 'paragraph' }] }
}
