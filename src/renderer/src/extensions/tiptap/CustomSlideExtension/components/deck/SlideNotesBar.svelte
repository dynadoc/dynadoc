<script lang="ts">
  // Speaker notes (and comments) of the deck's current slide, under the editor.
  import { _ } from 'svelte-i18n'
  import { onDestroy } from 'svelte'
  import type { Editor } from '@tiptap/core'
  import type * as Y from 'yjs'
  import SlideNotesPanel from '../slides/SlideNotesPanel.svelte'
  import { _$_slideNotes } from '../../../../../stores/documentView.store'
  import { createSlide } from '../../collab/collab'
  import { _$_currentSlideId } from '../../stores/slide.store'
  import { listDeckSlides } from '../../utils/slideDeckCommands'
  import type { CollaborativeCanvas } from '../../../../../utils/canvas.types'

  let { editor }: { editor: Editor } = $props()

  const _open = $derived($_$_slideNotes !== null)
  let _meta: Y.Map<unknown> | null = $state(null)
  let _canvas: CollaborativeCanvas | null = null
  let _loading = 0

  const load = async (id: string | null): Promise<void> => {
    const ticket = ++_loading
    _canvas?.release?.()
    _canvas = null
    _meta = null
    const slide = listDeckSlides(editor).find((s) => s.id === id)
    if (!slide) return
    const canvas = await createSlide(slide.id, slide.src)
    await canvas.load?.()
    if (ticket !== _loading) {
      canvas.release?.()
      return
    }
    _canvas = canvas
    _meta = canvas.meta
  }

  $effect(() => {
    void load($_$_currentSlideId)
  })

  onDestroy(() => {
    _loading++
    _canvas?.release?.()
  })
</script>

<section class="slide-notes-bar" class:open={_open}>
  <button
    class="notes-toggle"
    onclick={() => _$_slideNotes.update((shown) => (shown ? null : 'notes'))}
    aria-expanded={_open}
  >
    <i class="ph-light {_open ? 'ph-caret-down' : 'ph-caret-up'}"></i>
    {$_('Notes')}
  </button>
  {#if _open && _meta}
    {#key _meta}
      <SlideNotesPanel __meta={_meta} />
    {/key}
  {/if}
</section>

<style>
  .slide-notes-bar {
    flex: 0 0 auto;
    max-height: 230px;
    overflow-y: auto;
    /* The status bar is fixed over the bottom 30px of the window. */
    padding: 6px 16px 36px;
    background: var(--chrome);
    color: var(--text);
    border-top: 1px solid var(--line);
  }
  /* A phone has the tools there, and no status bar. */
  :global(html[data-device='phone']) .slide-notes-bar {
    padding-bottom: 6px;
  }
  :global(html[data-device='phone'][data-keyboard]) .slide-notes-bar:not(:focus-within) {
    display: none;
  }
  .notes-toggle {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 12px;
    color: var(--inert);
  }
  .slide-notes-bar :global(.slide-notes-panel) {
    margin-top: 6px;
    padding-top: 6px;
  }
  .slide-notes-bar :global(.notes-input) {
    min-height: 52px;
  }
</style>
