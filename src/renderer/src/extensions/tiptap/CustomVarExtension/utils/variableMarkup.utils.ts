import { mergeAttributes } from '@tiptap/core'
import type { DOMOutputSpec, TagParseRule } from 'prosemirror-model'
import { CustomVarExtensionProps } from './common.utils'

/**
 * The saved form of a variable chip, and how it is read back.
 *
 * Kept apart from the extension (which mounts Svelte components) so the round
 * trip can be checked without a browser.
 */

const {
  tagName,
  tagAttributeName,
  tagAttributeValue,
  tagAttributeClass,
  tagAttributeDataVariable
} = CustomVarExtensionProps

// Read as written: Tiptap's default turns "01234" into 1234 and "true" into a
// boolean, for names as well as for values.
export const variableAttributes = {
  [tagAttributeName]: {
    default: '',
    parseHTML: (element: HTMLElement) =>
      element.getAttribute(tagAttributeDataVariable) ?? element.getAttribute(tagAttributeName)
  },
  [tagAttributeValue]: {
    default: '',
    parseHTML: (element: HTMLElement) => element.getAttribute(tagAttributeValue)
  }
}

export const variableParseRules: TagParseRule[] = [
  // What renderVariable writes. Above the default priority (50): the generic
  // span rules would otherwise read the chip as a styled span around "{name}".
  {
    tag: `span[${tagAttributeDataVariable}]`,
    priority: 100,
    // Only a chip and nothing else. Documents reopened before this rule existed
    // carry the same attributes on a span around the chip, and text typed next
    // to the chip can be inside it: a match there would drop that text, even
    // when it is only a space.
    getAttrs: (element) =>
      element.textContent === `{${element.getAttribute(tagAttributeDataVariable)}}` ? null : false
  },
  // Older documents.
  { tag: tagName }
]

export function renderVariable(
  attrs: Record<string, unknown>,
  HTMLAttributes: Record<string, unknown>
): DOMOutputSpec {
  return [
    'span',
    mergeAttributes(HTMLAttributes, {
      class: tagAttributeClass,
      [tagAttributeDataVariable]: attrs[tagAttributeName]
    }),
    `{${attrs[tagAttributeName]}}` // text content of the span
  ]
}
