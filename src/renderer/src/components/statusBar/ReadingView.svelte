<script lang="ts">
  /**
   * The document to read, over the whole window: one page, or two side by side.
   *
   * A page is a window on a copy of the text, which is moved to where the page
   * starts. So the pages are exactly those of the editor, whatever is on them,
   * and there are never more copies than pages on the screen.
   */
  import { onMount, tick, untrack } from 'svelte'
  import { _ } from 'svelte-i18n'
  import type { Editor } from '@tiptap/core'
  import { _$_wysiwygEditorsList } from '../../stores/editor.store'
  import { _$_activeDocKind } from '../../stores/docKind.store'
  import { _$_readingView } from '../../stores/documentView.store'
  import {
    pageEdges,
    pageFinder
  } from '../../extensions/tiptap/CustomPaginationExtension/pageLayout'
  import { asReadersSee } from '../../extensions/tiptap/coveredText/coveredText'
  import SlideStatic from '../../extensions/tiptap/CustomSlideExtension/components/deck/SlideStatic.svelte'
  import { _$_currentSlideId } from '../../extensions/tiptap/CustomSlideExtension/stores/slide.store'
  import {
    listDeckSlides,
    selectSlide
  } from '../../extensions/tiptap/CustomSlideExtension/utils/slideDeckCommands'

  const GAP = 24
  const entry = _$_wysiwygEditorsList.getDisplayedEntry()
  const editor = entry?.editor as Editor | undefined
  const slides = $_$_activeDocKind === 'slides' && editor ? listDeckSlides(editor) : []

  interface Sheet {
    top: number
    height: number
  }
  let _sheets = $state.raw<Sheet[]>([])
  let _pageWidth = $state(794)
  let _pageHeight = $state(0)
  /** The first page on the screen, from 0. */
  let _at = $state(0)
  let _room = $state({ width: 0, height: 0 })
  let _view = $state<HTMLElement>()

  const _shown = $derived($_$_readingView?.pages ?? 1)
  const _total = $derived(slides.length || _sheets.length)
  const _isBook = $derived(_shown === 2 && _total > 1)
  const _scale = $derived(
    Math.min(
      (_room.width - GAP * 2 - (_isBook ? GAP : 0)) / (_pageWidth * (_isBook ? 2 : 1)),
      (_room.height - GAP * 2) / (_pageHeight || 1),
      2
    )
  )
  const _indexes = $derived((_isBook ? [_at, _at + 1] : [_at]).filter((index) => index < _total))

  function measure(): void {
    if (!editor) return
    if (slides.length) {
      _pageWidth = 1280
      _pageHeight = 720
      _at = Math.max(
        0,
        slides.findIndex(({ id }) => id === $_$_currentSlideId)
      )
      return
    }
    const { dom } = editor.view
    const box = dom.getBoundingClientRect()
    _pageWidth = dom.offsetWidth
    // The editor may be zoomed: its copy is not.
    const scale = box.width / dom.offsetWidth || 1
    const isPaginated = dom.matches('.rm-with-pagination:not([rm-pagination-disabled])')
    const edges = isPaginated ? pageEdges(dom) : []
    if (!edges.length) return
    const at = (y: number): number => (y - box.top) / scale
    _pageHeight = parseFloat(getComputedStyle(dom).getPropertyValue('--rm-page-height')) || 1123
    _sheets = edges.map(({ header }, index) => {
      const top = index && header ? at(header.getBoundingClientRect().top) : 0
      return { top, height: _pageHeight }
    })
    const shell = dom.closest('.editor-shell')?.getBoundingClientRect()
    if (shell) _at = pageFinder(dom)(shell.top + shell.height / 2) - 1
  }

  /** A copy to look at: nothing in it can be changed, or found by its id. */
  function copyOf(dom: HTMLElement): HTMLElement {
    const copy = dom.cloneNode(true) as HTMLElement
    copy.contentEditable = 'false'
    copy
      .querySelectorAll('[contenteditable]')
      .forEach((part) => part.removeAttribute('contenteditable'))
    copy.querySelectorAll('[id]').forEach((part) => part.removeAttribute('id'))
    copy.querySelectorAll('.ProseMirror-gapcursor, .ProseMirror-selectednode').forEach((part) => {
      part.classList.remove('ProseMirror-gapcursor', 'ProseMirror-selectednode')
    })
    asReadersSee(copy)
    copy.querySelectorAll('.table-controls, .doc-shape-controls').forEach((part) => part.remove())
    // A drawing is not copied with its element.
    const drawings = copy.querySelectorAll('canvas')
    dom.querySelectorAll('canvas').forEach((canvas, index) => {
      if (canvas.width && canvas.height) drawings[index]?.getContext('2d')?.drawImage(canvas, 0, 0)
    })
    return copy
  }

  /** What the text takes from the elements around it. */
  const INHERITED = ['font-family', 'font-size', 'line-height', 'letter-spacing', 'color'] as const

  function text(holder: HTMLElement): void {
    if (!editor) return
    const dom = editor.view.dom as HTMLElement
    // The styles of the text ask for the elements the editor is in.
    const around = [
      ...(dom.closest('.editor-content')?.classList ?? []),
      ...(dom.closest('.editor-shell')?.classList ?? [])
    ].filter((name) => name === 'editor-content' || /^(svelte|review)-/.test(name))
    holder.classList.add(...around)
    const looks = getComputedStyle(dom.parentElement ?? dom)
    for (const name of INHERITED) holder.style.setProperty(name, looks.getPropertyValue(name))
    holder.append(copyOf(dom))
  }

  const close = (): void => _$_readingView.set(null)

  async function leave(): Promise<void> {
    const page = _at
    const before = _sheets.length
    close()
    await tick()
    // The editor goes on where the reading stopped.
    if (slides.length && entry) {
      const slide = slides[page]
      selectSlide(String(entry.id), slide.id)
      ;(editor?.view.nodeDOM(slide.pos) as HTMLElement | null)?.scrollIntoView({ block: 'start' })
    } else if (before && editor && !editor.isDestroyed) {
      pageEdges(editor.view.dom)[page]?.header?.scrollIntoView({ block: 'start' })
    }
  }

  function go(to: number): void {
    const last = Math.max(0, _total - 1)
    const page = Math.min(last, Math.max(0, to))
    // Two pages are always the same two: 1 and 2, 3 and 4.
    _at = _isBook ? page - (page % 2) : page
  }
  const step = $derived(_isBook ? 2 : 1)

  $effect(() => {
    if (_isBook) untrack(() => go(_at))
  })

  function onKeydown(event: KeyboardEvent): void {
    const moves: Record<string, number> = {
      ArrowRight: _at + step,
      ArrowDown: _at + step,
      PageDown: _at + step,
      ' ': _at + step,
      ArrowLeft: _at - step,
      ArrowUp: _at - step,
      PageUp: _at - step,
      Home: 0,
      End: _total - 1
    }
    if (event.key === 'Escape') void leave()
    // A button that has the focus is pressed with Space.
    else if (event.key === ' ' && (event.target as Element).closest('button')) return
    else if (event.key in moves && _total) go(moves[event.key])
    else return
    event.preventDefault()
    event.stopPropagation()
  }

  onMount(() => {
    measure()
    // A text without pages is scrolled with the keys.
    ;(_view?.querySelector<HTMLElement>('.pages.is-flow') ?? _view)?.focus()
  })
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<section
  bind:this={_view}
  class="reading"
  role="dialog"
  aria-modal="true"
  aria-label={$_('Reading View')}
  tabindex="-1"
  onkeydown={onKeydown}
>
  <div
    class="pages"
    class:is-flow={!_total}
    tabindex="-1"
    bind:clientWidth={_room.width}
    bind:clientHeight={_room.height}
  >
    {#if slides.length}
      {#each _indexes as index (slides[index].id)}
        <div class="reading-page" data-page={index + 1}>
          <SlideStatic
            slideId={slides[index].id}
            src={slides[index].src}
            width={_pageWidth * _scale}
            editorId={entry ? String(entry.id) : null}
          />
        </div>
      {/each}
    {:else if _sheets.length && _room.width}
      {#each _indexes as index, place (place)}
        <div
          class="reading-page"
          data-page={index + 1}
          style:width="{_pageWidth * _scale}px"
          style:height="{_pageHeight * _scale}px"
        >
          <div
            class="text"
            style:width="{_pageWidth}px"
            style:transform="scale({_scale}) translateY({-_sheets[index].top}px)"
            use:text
          ></div>
        </div>
      {/each}
    {:else}
      <div class="text is-flow" style:width="{Math.min(_pageWidth, 900)}px" use:text></div>
    {/if}
  </div>

  <div class="reading-bar" role="toolbar" aria-label={$_('Reading View')}>
    {#if _total}
      <button
        type="button"
        title={$_('Previous')}
        aria-label={$_('Previous')}
        disabled={_at === 0}
        onclick={() => go(_at - step)}
      >
        <i class="ph-bold ph-caret-left"></i>
      </button>
      <output>{_indexes.map((index) => index + 1).join(' - ')} / {_total}</output>
      <button
        type="button"
        title={$_('Next')}
        aria-label={$_('Next')}
        disabled={_at + step >= _total}
        onclick={() => go(_at + step)}
      >
        <i class="ph-bold ph-caret-right"></i>
      </button>
      <span></span>
      <button
        type="button"
        title={$_('One Page')}
        aria-label={$_('One Page')}
        aria-pressed={_shown === 1}
        onclick={() => _$_readingView.set({ pages: 1 })}
      >
        <i class="ph-bold ph-file"></i>
      </button>
      <button
        type="button"
        title={$_('Two-Page Spread')}
        aria-label={$_('Two-Page Spread')}
        aria-pressed={_shown === 2}
        onclick={() => _$_readingView.set({ pages: 2 })}
      >
        <i class="ph-bold ph-book-open"></i>
      </button>
      <span></span>
    {/if}
    <button type="button" class="leave" onclick={leave}>
      <i class="ph-bold ph-x"></i>
      {$_('Close')}
    </button>
  </div>
</section>

<style>
  .reading {
    position: fixed;
    inset: 0;
    /* Over the title bar, the mode bar and its menus. */
    z-index: 1150;
    display: flex;
    flex-direction: column;
    background: var(--color-base-300);
    color: var(--color-base-content);
    outline: none;
  }
  .pages {
    flex: 1;
    min-height: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 24px;
    overflow: hidden;
    outline: none;
  }
  .pages.is-flow {
    display: block;
    overflow-y: auto;
    padding: 32px 16px;
  }
  .reading-page {
    position: relative;
    flex: none;
    overflow: hidden;
    background: #fff;
    box-shadow: 0 2px 16px rgb(0 0 0 / 0.18);
  }
  .text {
    transform-origin: 0 0;
    /* Nothing to press in a copy; its words can still be selected. */
    user-select: text;
  }
  .text :global(:is(button, a, input)) {
    pointer-events: none;
  }
  .text.is-flow {
    max-width: 100%;
    margin: 0 auto;
  }
  .reading-bar {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
    padding: 8px;
    border-top: 1px solid var(--line);
    background: var(--color-base-100);
    font-size: 13px;
  }
  .reading-bar button {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-width: 32px;
    height: 32px;
    padding: 0 8px;
    justify-content: center;
    border-radius: 6px;
  }
  .reading-bar button:hover:not(:disabled) {
    background: var(--hover);
  }
  .reading-bar button[aria-pressed='true'] {
    background: var(--accent-soft);
    color: var(--accent-text);
  }
  .reading-bar button:disabled {
    opacity: 0.35;
  }
  .reading-bar output {
    min-width: 80px;
    text-align: center;
    font-variant-numeric: tabular-nums;
  }
  .reading-bar span {
    width: 1px;
    height: 18px;
    margin: 0 6px;
    background: var(--line);
  }
</style>
