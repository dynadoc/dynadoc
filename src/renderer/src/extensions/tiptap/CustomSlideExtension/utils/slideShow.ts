import type { Editor } from '@tiptap/core'
import { get } from 'svelte/store'
import { _$_documentEditorsList } from '../../../../stores/editor.store'
import { toAssetUrl } from '../../../../utils/assetUrl'
import { watchDocument } from '../../CustomPresentationExtension/CustomPresentationExtension'
import { startShow } from '../../CustomPresentationExtension/show/controller'
import type { ShowSource } from '../../CustomPresentationExtension/show/pages'
import { _$_currentSlideId, getSlideDeckApi } from '../stores/slide.store'
import { listDeckSlides } from './slideDeckCommands'
import { loadDeckData } from './slideRender'
import { SLIDE_STATIC_CSS, renderSlideHtml } from './slideContent'
import { SLIDE_HEIGHT, SLIDE_WIDTH } from './slideDesign'

/**
 * The slides of a deck as the pages of a show. They are drawn from their data,
 * not copied from the screen: slides out of view have no drawing to copy.
 */
export async function deckPages(editor: Editor, editorId: string): Promise<ShowSource> {
  const nodes = listDeckSlides(editor)
  const slides = await loadDeckData(editor, editorId)
  const drawn = slides.map((slide) => renderSlideHtml(slide, toAssetUrl))
  const size = {
    width: slides[0]?.width || SLIDE_WIDTH,
    height: slides[0]?.height || SLIDE_HEIGHT
  }
  return {
    pages: slides.map((slide, i) => {
      const { transition, transitionDuration, transitionAdvance, transitionAdvanceAfter } =
        nodes[i]?.node.attrs ?? {}
      return {
        ...size,
        notes: slide.notes || '',
        steps: 0,
        transition,
        transitionMs: (Number(transitionDuration) || 0.6) * 1000,
        advanceAfter: transitionAdvance === 'after' ? Number(transitionAdvanceAfter) || null : null
      }
    }),
    render: (index) => {
      const page = document.createElement('div')
      page.className = 'slide-show-deck'
      page.style.cssText = `position:relative;overflow:hidden;width:${size.width}px;height:${size.height}px`
      page.innerHTML = `<style>${SLIDE_STATIC_CSS}</style>${drawn[index]}`
      return page
    }
  }
}

/** Starts the show from the first slide or from the deck's current slide. */
export async function startSlideShow(
  editor: Editor,
  editorId: string,
  from: 'start' | 'current'
): Promise<void> {
  const current = listDeckSlides(editor).findIndex((slide) => slide.id === get(_$_currentSlideId))
  await startShow({
    title: get(_$_documentEditorsList.getActive())?.document?.name || 'Dynadoc',
    load: () => deckPages(editor, editorId),
    index: from === 'start' ? 0 : Math.max(0, current),
    watch: (refresh) => watchDocument(editor, refresh)
  })
}

// The status bar's slideshow button (CustomPresentationExtension) reaches the
// show through the deck API; slideDeckCommands registers it before this loads.
const deckApi = getSlideDeckApi()
if (deckApi) {
  deckApi.startSlideShow = (editor, editorId, from): Promise<void> =>
    startSlideShow(editor as Editor, editorId, from)
}
