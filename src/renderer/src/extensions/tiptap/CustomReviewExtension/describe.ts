/** Says in a few words what a change of the looks is about. */
import type { Editor } from '@tiptap/core'
import { looksOf, readLooks, type Change } from './changes'

const LABELS: Record<string, string> = {
  bold: 'Bold',
  italic: 'Italic',
  underline: 'Underline',
  strike: 'Strikethrough',
  fontWeight: 'Bold',
  fontStyle: 'Italic',
  textDecoration: 'Underline',
  color: 'Text colour',
  backgroundColor: 'Highlight',
  highlight: 'Highlight',
  fontSize: 'Font size',
  fontFamily: 'Font',
  letterSpacing: 'Letter spacing',
  verticalAlign: 'Superscript or subscript',
  superscript: 'Superscript or subscript',
  subscript: 'Superscript or subscript',
  link: 'Link',
  textAlign: 'Alignment',
  lineHeight: 'Line spacing',
  level: 'Heading'
}
/** Their value says more than their name. */
const VALUES = new Set(['fontSize', 'fontFamily'])

type Values = Record<string, unknown>

const flat = (looks: { type: { name: string }; attrs: Values }[]): Values =>
  Object.assign(
    {},
    ...looks.map(({ type, attrs }) => (type.name === 'textStyle' ? attrs : { [type.name]: true }))
  )

/** Keys of translation, with a value for some: "Font size: 14pt". */
export function describeLooks(
  editor: Editor,
  { parts }: Change
): { label: string; value?: string }[] {
  const [{ from, mark, block }] = parts
  const node = editor.state.doc.nodeAt(from)
  if (!node) return []
  if (block?.before && block.before.type !== node.type.name) {
    return [
      node.type.name === 'heading'
        ? { label: 'Heading', value: String(node.attrs.level ?? '') }
        : { label: 'Paragraph' }
    ]
  }
  const was: Values = mark
    ? flat(readLooks(editor.schema, mark.attrs.before, node.marks))
    : (block?.before?.attrs ?? {})
  const is: Values = mark ? flat(looksOf(node.marks)) : node.attrs
  const found = new Map<string, string | undefined>()
  for (const key of new Set([...Object.keys(was), ...Object.keys(is)])) {
    if (!LABELS[key] || JSON.stringify(was[key] ?? null) === JSON.stringify(is[key] ?? null))
      continue
    found.set(LABELS[key], VALUES.has(key) && is[key] ? String(is[key]) : undefined)
  }
  return [...found].map(([label, value]) => ({ label, value }))
}
