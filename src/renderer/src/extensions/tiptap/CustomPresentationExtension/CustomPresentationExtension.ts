import { Extension, type Editor } from '@tiptap/core'
import { get } from 'svelte/store'
import { _$_documentEditorsList } from '../../../stores/editor.store'
import { setPresentationUpdateHandler } from '../../../utils/canvas.utils'
import { getSlideDeckApi } from '../CustomSlideExtension/stores/slide.store'
import { onVariableChange } from '../CustomVarExtension/stores/variableManipulator'
import { startShow } from './show/controller'
import { documentPages } from './show/pages'

export type ShowStart = 'start' | 'current'

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    CustomPresentationExtension: {
      startPresentation: (from?: ShowStart) => ReturnType
    }
  }
}

/** Calls back when what the document shows changes, also inside its drawings. */
export function watchDocument(editor: Editor, refresh: () => void): () => void {
  const previous = setPresentationUpdateHandler(refresh)
  const stopVariables = onVariableChange(refresh)
  editor.on('update', refresh)
  return () => {
    setPresentationUpdateHandler(previous)
    stopVariables()
    editor.off('update', refresh)
  }
}

const titleOfDocument = (): string =>
  get(_$_documentEditorsList.getActive())?.document?.name || 'Dynadoc'

export const CustomPresentationExtension = Extension.create({
  name: 'presentation',

  addCommands() {
    return {
      startPresentation:
        (from = 'start') =>
        ({ editor }) => {
          // A slide deck is shown from its slide data.
          const deckApi = getSlideDeckApi()
          const deck = deckApi?.getActiveDeck()
          if (deckApi?.startSlideShow && deck?.editor === editor) {
            void deckApi.startSlideShow(editor, deck.editorId, from)
            return true
          }
          const { top } = editor.view.coordsAtPos(editor.state.selection.from)
          const load = (): ReturnType<typeof documentPages> => documentPages(editor as Editor)
          void startShow({
            title: titleOfDocument(),
            load,
            index: from === 'current' ? load().indexAt!(top) : 0,
            watch: (refresh) => watchDocument(editor as Editor, refresh)
          })
          return true
        }
    }
  },

  addKeyboardShortcuts() {
    return {
      F5: () => this.editor.commands.startPresentation('start'),
      'Shift-F5': () => this.editor.commands.startPresentation('current')
    }
  }
})
