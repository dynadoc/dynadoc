/**
 * Reads where the cursor is before a key acts.
 *
 * The browser tells of a moved cursor a little after the click. On a busy page
 * the next key came first: it acted on the old selection, and Enter deleted the
 * text that was selected before the click.
 */
import { Extension } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'

/** Not in the types of ProseMirror: what reads the page's changes and its cursor. */
type WithObserver = EditorView & { domObserver: { flush: () => void } }

export const FreshSelection = Extension.create({
  name: 'freshSelection',

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey('freshSelection'),
        props: {
          handleDOMEvents: {
            keydown: (view, event) => {
              // A word being composed is the browser's until it is finished.
              if (!view.composing && !event.isComposing) (view as WithObserver).domObserver.flush()
              return false
            }
          }
        }
      })
    ]
  }
})
