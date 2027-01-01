import { Node, mergeAttributes, Extension } from '@tiptap/core'
import EditorHelpers from '../../utils/EditorHelpers'
// import PdfRenderer from '../PdfRenderer.svelte'

import PsdRenderer from '../fileRenderers/PsdRenderer.svelte'
import PdfRenderer from '../fileRenderers/PdfRenderer.svelte'

function isInlineTag(tagName: string): boolean {
  return EditorHelpers.allowedCustomInlineTags.includes(tagName)
}

function isSelfClosingTag(tagName: string): boolean {
  return EditorHelpers.allowedCustomSelfClosingTags.includes(tagName)
}
// function isAtomicTag(tagName: string): boolean {
//   return EditorHelpers.allowedCustomSelfClosingTags.includes(tagName)
// }
function isEditableTag(tagName: string): boolean {
  return EditorHelpers.allowedEditableTags.includes(tagName)
}

export function CustomTagExtension(tagName: string): Node {
  const safeName = tagName
  // const safeName = `customTag_${tagName.replace(/[^a-zA-Z0-9]/g, '')}`
  const inline = isInlineTag(tagName)
  const atom = isSelfClosingTag(tagName)
  const editable = isEditableTag(tagName)

  return Node.create({
    name: safeName,

    group: inline ? 'inline' : 'block',

    inline: inline,

    // atom: !editable, // disable true so content is allowed
    // atom: atom , // disable true so content is allowed
    // atom: false, // disable true so content is allowed
    atom: true, //  true so content is disallowed

    isolating: true,

    selectable: true,
    draggable: true,

    content: inline ? 'inline*' : 'block+',

    defining: true, // helps with nesting structure

    addAttributes() {
      return {
        id: { default: null },
        class: { default: null },
        style: { default: null },
        // [EditorHelpers.varTagDataCodeAttributeName]: { default: null },
        // [EditorHelpers.varTagDataValueAttributeName]: { default: null },
        ...Object.fromEntries(
          EditorHelpers.allowedCustomTagAttributes.map((key) => [key, { default: null }])
        ),
        src: { default: null }, // useful for <custom-img>
        alt: { default: null },
        width: { default: null },
        height: { default: null },
        editable: { default: editable }
      }
    },

    parseHTML() {
      return [{ tag: tagName }]
    },

    renderHTML({ HTMLAttributes }) {
      // return [tagName, mergeAttributes(HTMLAttributes), 0] // `0` = placeholder for nested content
      return [tagName, mergeAttributes(HTMLAttributes), 0] // `0` = placeholder for nested content
    },
    addNodeView() {
      return ({ HTMLAttributes, node }) => {
        // const isEditable = HTMLAttributes?.editable
        const isEditable =
          HTMLAttributes?.editable !== false && HTMLAttributes?.editable !== 'false'

        if (!isEditable) {
          // Non-editable: use contentDOM for nested editable content
          const dom = document.createElement(tagName)

          Object.entries(HTMLAttributes).forEach(([key, value]) => {
            if (value != null) dom.setAttribute(key, value)
          })

          // This was `dom.innerHTML`, which re-parsed the document's own text as
          // markup inside the privileged renderer. `allowedEditableTags` holds
          // only 'var', so every other tag took this branch by default: the
          // document did not even have to set an attribute. Text stays text.
          // A tag that genuinely needs rich content must go through the editor
          // schema, not through innerHTML.
          dom.textContent = node.textContent || ''
          let pdfRendererComponent, psdRendererComponent
          // let pdfRendererComponent = {}
          // if (tagName === 'h') {
          if (tagName === EditorHelpers.pdfTagName) {
            // ✅ Mount your Svelte component
            pdfRendererComponent = new PdfRenderer({
              target: dom,
              props: {
                __src: HTMLAttributes.src
                // pass more props as needed
              }
            })
            // pdfRendererComponent = createPDFView(node)
          }
          if (tagName === EditorHelpers.psdTagName) {
            // ✅ Mount your Svelte component
            psdRendererComponent = new PsdRenderer({
              target: dom,
              props: {
                // src: HTMLAttributes.src
                // pass more props as needed
              }
            })
            // pdfRendererComponent = createPDFView(node)
          }
          return {
            dom, // Optional but recommended: clean up the component on destroy
            // ...pdfRendererComponent
            destroy() {
              pdfRendererComponent?.$destroy()
              psdRendererComponent?.$destroy()
            }
          }
        } else {
          // Editable: render direct content inside <tagName>
          const dom = document.createElement(tagName)
          const contentDOM = document.createElement(inline ? 'span' : 'div')

          Object.entries(HTMLAttributes).forEach(([key, value]) => {
            if (value != null) dom.setAttribute(key, value)
          })

          dom.appendChild(contentDOM)
          return { dom, contentDOM }
        }
      }
    }
  })

  /* addNodeView() {
     function addEditableNodeView() {
      return ({ HTMLAttributes, node }) => {
        const dom = document.createElement(tagName)

        // Apply attributes
        Object.entries(HTMLAttributes).forEach(([key, value]) => {
          if (value != null) dom.setAttribute(key, value)
        })

        // Render direct text or HTML content inside tagName
        dom.innerHTML = node.textContent // or use node.attrs.htmlContent if using HTML strings

        // No contentDOM — because we don't want Tiptap to manage nested content
        return { dom }
      }
    }

    function addNonEditableNodeView() {
      return ({ HTMLAttributes }) => {
        const dom = document.createElement(tagName)
        const contentDOM = document.createElement(inline ? 'span' : 'div')

        Object.entries(HTMLAttributes).forEach(([key, value]) => {
          if (value != null) dom.setAttribute(key, value)
        })

        dom.appendChild(contentDOM)

        // return { dom }
        return { dom, contentDOM }
      }
    }

    HTMLAttributes.editable? return addEditableNodeView():addNonEditableNodeView()
  } */
}

export const CustomScriptTag = Node.create({
  name: 'scriptTag',

  group: 'block',

  content: 'text*',

  selectable: false,
  atom: true,

  addAttributes() {
    return {
      type: {
        default: 'text/javascript'
      }
    }
  },

  parseHTML() {
    return [
      {
        tag: 'script'
      }
    ]
  },

  renderHTML({ node }) {
    return ['script', { type: node.attrs.type }, node.textContent]
  }
})

export const CustomStyleTag = Node.create({
  name: 'styleTag',

  group: 'block',

  content: 'text*',

  selectable: false,
  atom: true,

  parseHTML() {
    return [
      {
        tag: 'style'
      }
    ]
  },

  renderHTML({ node }) {
    return ['style', {}, node.textContent]
  }
})

export const CustomNodeManipulationCommand = Extension.create({
  name: 'customNodeManipulation',

  addCommands() {
    return {
      // all custom commands should start with underscore to avoid conflicts with other build-in commands
      _insertNode:
        (options: {
          nodeName: string
          attrs?: Record<string, any>
          text?: string
          deleteCharacters?: number // number of characters to delete before inserting the node
        }) =>
        ({ tr, state, dispatch, commands, chain }) => {
          console.log('insertNode options:', options)
          const { nodeName, attrs = {}, text = '', deleteCharacters } = options

          if (deleteCharacters > 0) {
            const { $from } = state.selection
            const pos = $from.pos

            // Delete the number of character before the cursor (if not at beginning)
            if (pos > 0 && dispatch) {
              dispatch(tr.delete(pos - deleteCharacters, pos))
            }
          }

          // Insert the custom node after eventual deletion
          /* return commands.insertContent({
            type: nodeName,
            attrs: { ...attrs, text },
            content: [
              {
                type: 'text',
                text: text
              }
            ]
          }) */

          return (
            chain()
              .focus()
              // .deleteRange({ from: pos - 1, to: pos }) // delete char before cursor
              .insertContent({
                type: nodeName,
                attrs: { ...attrs, text },
                content: [
                  {
                    type: 'text',
                    text: text
                  }
                  // {
                  //   type: 'text',
                  //   text: ' ' // Add a space to move the cursor out of the var node
                  // }
                ]
              })
              // Add a space to move the cursor out of the var node
              .insertContent(' ', {
                type: 'text'
              })
              .run()
          )
        },

      /* _insertNode2:
        // insertNode:
        (options: { nodeName: string; attrs?: Record<string, any>; text?: string }) =>
          ({ commands }) => {
            console.log('insertNode options:', options)
            const { nodeName, attrs = {}, text = '' } = options

            return commands.insertContent({
              type: nodeName,
              attrs: { ...attrs, text }
            })
          }, */

      deleteNode:
        (nodeName: string) =>
        ({ tr, state, dispatch }) => {
          const { selection } = state
          const { from, to } = selection

          let deleted = false

          state.doc.nodesBetween(from, to, (node, pos) => {
            if (node.type.name === nodeName) {
              if (dispatch) {
                dispatch(tr.delete(pos, pos + node.nodeSize))
              }
              deleted = true
              return false
            }
            return true
          })

          return deleted
        }
    }
  }
})
