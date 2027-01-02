/**
 * Shows the selection while a panel or a menu has the keyboard.
 *
 * As the Selection of Tiptap, except for a click: that one puts the old
 * selection back after every focus, and the first click in the page after
 * using a panel moved nothing.
 */
import { Extension } from '@tiptap/core'
import { NodeSelection, Plugin, PluginKey, type EditorState } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'

const hasText = ({ selection }: EditorState): boolean =>
  !selection.empty && !(selection instanceof NodeSelection)

export const KeptSelection = Extension.create({
  name: 'selection',

  addProseMirrorPlugins() {
    const { editor } = this
    let isClick = false
    return [
      new Plugin({
        key: new PluginKey('selection'),
        props: {
          decorations: (state) =>
            hasText(state) &&
            editor.isEditable &&
            (!editor.isFocused || isClick) &&
            !editor.view.dragging
              ? DecorationSet.create(state.doc, [
                  Decoration.inline(state.selection.from, state.selection.to, {
                    class: 'selection'
                  })
                ])
              : null,
          handleDOMEvents: {
            mousedown: (view, event) => {
              if (editor.isFocused || event.shiftKey || !hasText(view.state)) return false
              // Redrawing the text now would put the selection back before the
              // browser moves the cursor: it is drawn again once that is done.
              isClick = true
              setTimeout(() => {
                isClick = false
                if (!editor.isDestroyed) view.dispatch(view.state.tr)
              }, 50)
              return false
            },
            blur: (view) => {
              if (hasText(view.state) && editor.isEditable) window.getSelection()?.removeAllRanges()
              return false
            },
            focus: (view) => {
              if (isClick || !hasText(view.state) || !editor.isEditable) return false
              requestAnimationFrame(() => {
                if (!editor.isDestroyed && view.hasFocus()) view.focus()
              })
              return false
            }
          }
        }
      })
    ]
  }
})
