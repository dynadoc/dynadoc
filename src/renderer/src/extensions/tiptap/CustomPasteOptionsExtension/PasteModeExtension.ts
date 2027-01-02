/**
 * Pastes the way that was asked for, or else the default one, whether it comes
 * from the keys, a button or a menu. A picture becomes a file of the document.
 */
import { Extension } from '@tiptap/core'
import { Plugin } from '@tiptap/pm/state'
import { get } from 'svelte/store'
import {
  isPasteMode,
  isPicture,
  withOwnLooks,
  withoutLooks
} from '../../../services/clipboard/clipboardData'
import { askedPasteMode, pasteInto } from '../../../services/clipboard/editorClipboard'
import { readClipboard } from '../../../services/clipboard/systemClipboard'
import { keepPicture } from '../../../services/clipboard/pictures'
import { _$_pasteMode } from '../../../stores/pasteMode.store'

export const PasteModeExtension = Extension.create({
  name: 'pasteMode',
  // Ahead of what reads the text as Markdown.
  priority: 1000,

  addKeyboardShortcuts() {
    return {
      'Mod-Shift-v': () => {
        // A browser pastes by itself, and the editor takes the text alone.
        if (!window.api?.clipboard?.readHTML) return false
        void readClipboard().then((content) => pasteInto(this.editor, content, 'text'))
        return true
      }
    }
  },

  addProseMirrorPlugins() {
    const { editor } = this
    const mode = (): string => {
      const usual = get(_$_pasteMode)
      return askedPasteMode() ?? (isPasteMode(usual) ? usual : 'source')
    }
    let isPlain = false
    return [
      new Plugin({
        props: {
          transformPastedHTML: (html) => {
            if (mode() === 'match') return withoutLooks(html)
            // What dynadoc copied from itself keeps its structure.
            return html.includes('data-pm-slice') ? html : withOwnLooks(html)
          },
          handlePaste: (view, event) => {
            const data = event.clipboardData
            if (!data || isPlain) return false
            const content = {
              text: data.getData('text/plain'),
              html: data.getData('text/html'),
              files: [...data.files].filter((file) => file.type.startsWith('image/'))
            }
            if (isPicture(content)) {
              void (async () => {
                for (const file of content.files) {
                  const path = await keepPicture(file)
                  if (!editor.isDestroyed) editor.commands.insertFile(path)
                }
              })().catch((error) => console.error('The picture was not pasted', error))
              return true
            }
            if (mode() !== 'text' || !content.text || !content.html) return false
            isPlain = true
            try {
              return view.pasteText(content.text, event)
            } finally {
              isPlain = false
            }
          }
        }
      })
    ]
  }
})
