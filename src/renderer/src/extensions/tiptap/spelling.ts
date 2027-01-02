/** Underlines the words that the browser does not know, when the Spelling tool is on. */
import { Extension } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { get } from 'svelte/store'
import { _$_isSpelling } from '../../stores/spelling.store'

export const Spelling = Extension.create({
  name: 'spelling',
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey('spelling'),
        props: {
          attributes: () => ({ spellcheck: String(get(_$_isSpelling)) })
        },
        view(view) {
          let isFirst = true
          const stop = _$_isSpelling.subscribe(() => {
            if (isFirst) isFirst = false
            else view.dispatch(view.state.tr)
          })
          return { destroy: stop }
        }
      })
    ]
  }
})
