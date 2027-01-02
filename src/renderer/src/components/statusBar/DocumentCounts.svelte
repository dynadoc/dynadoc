<script lang="ts">
  /** The left of the status bar: the page that is shown, and the number of words. */
  import { _ } from 'svelte-i18n'
  import type { Editor } from '@tiptap/core'
  import { _$_documentEditorsList, _$_wysiwygEditorsList } from '../../stores/editor.store'
  import { _$_activeDocKind } from '../../stores/docKind.store'
  import { _$_isWordCount } from '../../stores/documentView.store'
  import { openTextInputModal } from '../../stores/textInputModal.store'
  import { _$_currentSlideId } from '../../extensions/tiptap/CustomSlideExtension/stores/slide.store'
  import { listDeckSlides } from '../../extensions/tiptap/CustomSlideExtension/utils/slideDeckCommands'
  import {
    pageEdges,
    pageFinder
  } from '../../extensions/tiptap/CustomPaginationExtension/pageLayout'
  import { documentText, isTextSelected } from '../../services/view/documentText'
  import { countText } from '../../services/view/wordCount'
  import { openPane } from '../../services/view/documentView'
  import { nodeCounts } from '../../extensions/tiptap/CustomDocumentRestrictionExtension/stores/restriction.store'
  import { worstLimit } from '../../extensions/tiptap/CustomDocumentRestrictionExtension/utils/limitStates'
  import { documentRestrictionRulesLabels } from '../../extensions/tiptap/CustomDocumentRestrictionExtension/utils/restriction.defaults'

  const _entryStore = _$_wysiwygEditorsList.getActive()
  const _documentStore = _$_documentEditorsList.getActive()
  const _translationStore = _$_documentEditorsList.getActiveTranslation()

  /** The limit to watch, when the document has one. */
  const _limit = $derived.by(() => {
    const ids = [
      $_translationStore?.path,
      $_documentStore?.id,
      $_documentStore?.document?.getMainFilePath?.()
    ]
    const id = ids.find((one) => one && $nodeCounts[one])
    const counts = id ? ($nodeCounts[id] as unknown as Record<string, number>) : null
    return counts && worstLimit($_documentStore?.document?.config?.restrictionRules, counts)
  })

  const _editor = $derived.by((): Editor | null => {
    void [$_entryStore, $_documentStore, $_translationStore]
    return (_$_wysiwygEditorsList.getDisplayedEntry()?.editor as Editor) ?? null
  })
  const _isSlides = $derived($_$_activeDocKind === 'slides')
  const _isText = $derived(['writer', 'form', 'meeting'].includes($_$_activeDocKind ?? ''))

  let _page = $state(0)
  let _pages = $state(0)
  let _words = $state<number | null>(null)
  let _selected = $state<number | null>(null)
  let _slides = $state<string[]>([])

  const wordsIn = (editor: Editor, from: number, to: number): number =>
    countText(documentText(editor.state.doc, from, to)).words

  function readPage(editor: Editor): void {
    const { dom } = editor.view
    const shell = dom.closest('.editor-shell')
    const hasPages = dom.matches('.rm-with-pagination:not([rm-pagination-disabled])')
    _pages = hasPages ? pageEdges(dom).length : 0
    if (!_pages || !shell) return
    const { top, height } = shell.getBoundingClientRect()
    _page = pageFinder(dom)(top + height / 2)
  }

  $effect(() => {
    const editor = _editor
    _words = null
    _selected = null
    _pages = 0
    if (!editor || editor.isDestroyed) return undefined
    if (_isSlides) {
      const read = (): void => {
        _slides = listDeckSlides(editor).map(({ id }) => id)
      }
      read()
      editor.on('update', read)
      return () => editor.off('update', read)
    }
    if (!_isText) return undefined

    // Each is asked for once the typing or the scrolling pauses: a long text takes time to read.
    const timers = new Map<() => void, number>()
    const later = (read: () => void, wait: number): void => {
      window.clearTimeout(timers.get(read))
      const run = (): void => {
        if (!editor.isDestroyed) read()
      }
      timers.set(read, window.setTimeout(run, wait))
    }
    const page = (): void => readPage(editor)
    const words = (): void => {
      _words = wordsIn(editor, 0, editor.state.doc.content.size)
    }
    const selected = (): void => {
      const { selection } = editor.state
      _selected = isTextSelected(selection) ? wordsIn(editor, selection.from, selection.to) : null
    }
    const onUpdate = (): void => {
      later(words, 400)
      later(page, 400)
    }
    const onSelection = (): void => later(selected, 150)
    const onScroll = (): void => later(page, 80)
    const shell = editor.view.dom.closest('.editor-shell')
    // The pages are made after the text, and again when its size changes.
    const observer = new ResizeObserver(() => later(page, 200))
    observer.observe(editor.view.dom)
    editor.on('update', onUpdate)
    editor.on('selectionUpdate', onSelection)
    shell?.addEventListener('scroll', onScroll, { passive: true })
    onUpdate()
    onSelection()
    return () => {
      timers.forEach((timer) => window.clearTimeout(timer))
      observer.disconnect()
      editor.off('update', onUpdate)
      editor.off('selectionUpdate', onSelection)
      shell?.removeEventListener('scroll', onScroll)
    }
  })

  async function goToPage(): Promise<void> {
    const editor = _editor
    if (!editor) return
    const answer = await openTextInputModal({
      title: $_('Go to page'),
      message: $_('Page {page} of {pages}', { values: { page: _page, pages: _pages } }),
      placeholder: `1 - ${_pages}`
    })
    const wanted = Math.round(Number(answer))
    if (!answer || !Number.isFinite(wanted)) return
    const edges = pageEdges(editor.view.dom)
    const page = Math.min(edges.length, Math.max(1, wanted))
    edges[page - 1]?.header?.scrollIntoView({ block: 'start' })
  }

  const number = (value: number): string => new Intl.NumberFormat().format(value)
  const _slide = $derived(Math.max(0, _slides.indexOf($_$_currentSlideId ?? '')) + 1)
</script>

{#if _isSlides && _slides.length}
  <span class="status-button is-text" data-count="slide">
    {$_('Slide')}: {_slide}/{_slides.length}
  </span>
{:else if _isText}
  {#if _pages}
    <button
      type="button"
      class="status-button is-text"
      data-count="page"
      title={$_('Go to page')}
      onclick={goToPage}
    >
      {$_('Page')}: {_page}/{_pages}
    </button>
  {/if}
  {#if _words !== null}
    <button
      type="button"
      class="status-button is-text"
      data-count="words"
      title={$_('Word Count')}
      onclick={() => _$_isWordCount.set(true)}
    >
      {$_('Words')}: {_selected === null ? '' : `${number(_selected)}/`}{number(_words)}
    </button>
  {/if}
  {#if _limit}
    <button
      type="button"
      class="status-button is-text limit-chip"
      data-count="limit"
      data-state={_limit.state}
      title={$_('Document limits')}
      onclick={() => openPane('limitationManager')}
    >
      <i class="ph-light {_limit.state === 'ok' ? 'ph-gauge' : 'ph-warning'}"></i>
      {$_(documentRestrictionRulesLabels[_limit.key] ?? _limit.key)}:
      {number(_limit.count)}{_limit.state === 'under' || _limit.max === null
        ? ` (${$_('least')} ${number(_limit.min)})`
        : `/${number(_limit.max)}`}
    </button>
  {/if}
{/if}

<style>
  .limit-chip[data-state='over'] {
    color: light-dark(#b42318, #ff9b90);
    font-weight: 600;
  }
  .limit-chip:is([data-state='near'], [data-state='under']) {
    color: light-dark(#8a5a00, #f2c14e);
  }
</style>
