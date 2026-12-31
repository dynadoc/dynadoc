import { Extension } from '@tiptap/core'
import type { Node as DocNode } from '@tiptap/pm/model'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'

/** What the Table style tab sets, and the attribute it is saved as. */
const SAVED_AS = {
  stylePreset: 'data-style-preset',
  headerRow: 'data-header-row',
  totalRow: 'data-total-row',
  firstColumn: 'data-first-column',
  lastColumn: 'data-last-column',
  bandedRows: 'data-banded-rows',
  bandedColumns: 'data-banded-columns',
  borderColor: 'data-border-color',
  borderWidth: 'data-border-width',
  shadingColor: 'data-shading-color'
} as const
type Name = keyof typeof SAVED_AS

const attribute = (name: Name, value: unknown): Record<string, string> =>
  value && value !== 'plain' ? { [SAVED_AS[name]]: String(value) } : {}

/** The attributes the rules in main.css look for. */
function styleOf(attrs: Record<string, unknown>): Record<string, string> {
  const found = Object.assign(
    {},
    ...Object.keys(SAVED_AS).map((name) => attribute(name as Name, attrs[name]))
  )
  // These come from a file too: only what a color or a width can hold is used.
  const css = [
    ['--table-border-color', attrs.borderColor],
    ['--table-border-width', attrs.borderWidth && `${parseFloat(String(attrs.borderWidth))}px`],
    ['--table-shading-color', attrs.shadingColor]
  ].filter(([, value]) => value && !/[;{}<>]/.test(String(value)))
  if (css.length) found.style = css.map(([name, value]) => `${name}:${value}`).join(';')
  return found
}

function styleTables(doc: DocNode): DecorationSet {
  const found: Decoration[] = []
  doc.descendants((node, pos) => {
    if (node.type.name !== 'table') return !node.isTextblock
    const style = styleOf(node.attrs)
    if (Object.keys(style).length) {
      found.push(Decoration.node(pos, pos + node.nodeSize, { ...style, class: 'styled-table' }))
    }
    return false
  })
  return DecorationSet.create(doc, found)
}

/** Keeps the style of a table with it, and shows it on the page. */
export const TableStyleExtension = Extension.create({
  name: 'tableStyle',

  addGlobalAttributes() {
    const names = Object.keys(SAVED_AS) as Name[]
    return [
      {
        types: ['table'],
        attributes: Object.fromEntries(
          names.map((name) => [
            name,
            {
              default: null,
              parseHTML: (element: HTMLElement) => {
                const value = element.getAttribute(SAVED_AS[name])
                return value === 'true' ? true : value
              },
              renderHTML: (attrs: Record<string, unknown>) => attribute(name, attrs[name])
            }
          ])
        )
      }
    ]
  },

  addProseMirrorPlugins() {
    // The table on the page is drawn by a view that leaves these out.
    const key = new PluginKey<DecorationSet>('tableStyle')
    return [
      new Plugin<DecorationSet>({
        key,
        state: {
          init: (_config, state) => styleTables(state.doc),
          apply: (tr, shown) => (tr.docChanged ? styleTables(tr.doc) : shown)
        },
        props: { decorations: (state) => key.getState(state) }
      })
    ]
  }
})
