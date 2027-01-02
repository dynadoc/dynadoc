/** The text of a document to count, with the text of its shapes, as Word and WPS count it. */
import type { JSONContent } from '@tiptap/core'
import type { Node as PMNode } from '@tiptap/pm/model'
import { NodeSelection, type Selection } from '@tiptap/pm/state'
import { SHAPE_NODE, type DocShape } from '../../extensions/tiptap/CustomShapeExtension/shape.types'

const linesOf = ({ text, content = [] }: JSONContent): string =>
  text ?? content.map(linesOf).join(content.some((child) => child.content) ? '\n' : '')

const leafText = (node: PMNode): string => {
  if (node.type.name !== SHAPE_NODE) return ' '
  const shape = node.attrs.shape as DocShape | null
  return shape?.text ? `\n${linesOf(shape.text)}\n` : ''
}

export const documentText = (doc: PMNode, from = 0, to = doc.content.size): string =>
  doc.textBetween(from, to, '\n', leafText)

/** A shape that is selected to be moved is not a selected text. */
export const isTextSelected = (selection: Selection): boolean =>
  !selection.empty &&
  !(selection instanceof NodeSelection && selection.node.type.name === SHAPE_NODE)
