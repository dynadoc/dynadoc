/** A page number in the text. PageNumbersExtension writes it, as it knows the pages. */
import { mergeAttributes, Node } from '@tiptap/core'
import { formatOf } from './pageNumbers'

export const PageFieldExtension = Node.create({
  name: 'pageField',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,

  addAttributes() {
    return {
      /** "page", or "pages" for how many there are. */
      field: {
        default: 'page',
        parseHTML: (element) => (element.dataset.pageField === 'pages' ? 'pages' : 'page'),
        renderHTML: ({ field }) => ({ 'data-page-field': field })
      },
      format: {
        default: 'decimal',
        parseHTML: (element) => formatOf(element.dataset.format ?? '').id,
        renderHTML: ({ format }) => ({ 'data-format': format })
      }
    }
  },

  parseHTML: () => [{ tag: 'span[data-page-field]' }],
  renderHTML: ({ HTMLAttributes }) => ['span', mergeAttributes(HTMLAttributes), '#'],
  renderText: () => '#',

  addNodeView() {
    return ({ HTMLAttributes }) => {
      const dom = document.createElement('span')
      for (const [name, value] of Object.entries(HTMLAttributes)) {
        if (value != null) dom.setAttribute(name, String(value))
      }
      return { dom, ignoreMutation: () => true }
    }
  }
})
