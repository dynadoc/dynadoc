<script lang="ts">
  import { onMount, onDestroy, tick, untrack } from 'svelte'
  import { get } from 'svelte/store'
  import { _ } from 'svelte-i18n'
  import { isMacOS, type Editor } from '@tiptap/core'
  import { _$_documentEditorsList } from '../../../../stores/editor.store'
  import { _$_isTextDocument } from '../../../../stores/docKind.store'
  import { resolveReviewMode } from '../../EditorModeBar/editorModeBar.utils'
  import { _$_findBar, openReplaceBar } from '../findBar.store'

  let { editor }: { editor: Editor | null } = $props()

  let barEl = $state<HTMLElement | null>(null)
  let inputEl = $state<HTMLInputElement | null>(null)
  let replaceEl = $state<HTMLInputElement | null>(null)
  let query = $state('')
  let caseSensitive = $state(false)
  let wholeWord = $state(false)
  let ignoreAccents = $state(false)
  let currentIdx = $state(0)
  let totalCount = $state(0)
  let lockedCount = $state(0)
  let replacement = $state('')
  // The bar also serves presentations, whose slides it cannot reach: finding
  // only, there.
  const replaceOpen = $derived($_$_isTextDocument && $_$_findBar.replaceOpen)

  // Sync currentIdx/totalCount from plugin back to local state
  const unsub = _$_findBar.subscribe((s) => {
    currentIdx = s.currentIdx
    totalCount = s.totalCount
    lockedCount = s.lockedCount
  })

  // Focus an input whenever the bar opens or is asked for again: the replace
  // field when there is already something to look for.
  const focusRequest = $derived($_$_findBar.focusRequest)
  $effect(() => {
    void focusRequest
    tick().then(() => (replaceEl && inputEl?.value ? replaceEl : inputEl)?.focus())
  })

  // Why the document cannot be replaced into right now, as an i18n key. The
  // mode comes from the same sources as the mode bar's; editor changes are
  // followed through its transactions, document settings through the store.
  const activeDoc = _$_documentEditorsList.getActive()
  let transactions = $state(0)
  const blockedKey = $derived.by(() => {
    void transactions
    if (!editor?.isEditable) return 'Replace is off: the document is read-only.'
    const settings = $activeDoc?.document?.config?.reviewSettings
    const mode = resolveReviewMode({
      editorTrackChanges: (editor.storage as { review?: { enabled?: boolean } }).review?.enabled,
      configTrackChanges: settings?.trackChangesEnabled,
      markupMode: settings?.markupMode
    })
    if (mode === 'suggest') return 'Replace is off in Suggesting mode.'
    if (mode === 'view') return 'Replace is off in Viewing mode.'
    return null
  })
  $effect(() => {
    const current = editor
    const onTransaction = (): void => {
      transactions++
    }
    current?.on('transaction', onTransaction)
    return () => current?.off('transaction', onTransaction)
  })

  // Dispatch query to ProseMirror plugin whenever query/flags change
  $effect(() => {
    const q = query
    const cs = caseSensitive
    const ww = wholeWord
    const ia = ignoreAccents
    const target = editor
    // The command runs every transaction listener: none of what they read must
    // become a reason to send the query again.
    untrack(() =>
      target?.commands.setFindQuery(q, { caseSensitive: cs, wholeWord: ww, ignoreAccents: ia })
    )
  })

  function next() {
    editor?.commands.findNext()
  }
  function prev() {
    editor?.commands.findPrev()
  }

  function toggleReplace(): void {
    if (get(_$_findBar).replaceOpen) _$_findBar.update((s) => ({ ...s, replaceOpen: false }))
    else openReplaceBar()
  }

  function replaceOne(): void {
    if (!blockedKey) editor?.commands.replaceCurrentMatch(replacement)
  }

  function replaceAll(): void {
    if (!blockedKey)
      editor?.commands.replaceMatches(query, replacement, {
        caseSensitive,
        wholeWord,
        ignoreAccents
      })
  }

  function onReplaceKeyDown(e: KeyboardEvent): void {
    if (e.isComposing) return
    if (e.key === 'Escape') {
      e.stopPropagation()
      e.preventDefault()
      close()
      return
    }
    if (e.key === 'Enter') {
      e.preventDefault()
      replaceOne()
    }
  }

  function close() {
    editor?.commands.clearFind()
    query = ''
    _$_findBar.update((s) => ({
      ...s,
      open: false,
      replaceOpen: false,
      query: '',
      totalCount: 0,
      lockedCount: 0,
      currentIdx: 0
    }))
  }

  function onInputKeyDown(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      e.stopPropagation()
      e.preventDefault()
      close()
      return
    }
    if (e.key === 'Enter') {
      e.preventDefault()
      e.shiftKey ? prev() : next()
    }
  }

  function toggleCase() {
    caseSensitive = !caseSensitive
  }
  function toggleWord() {
    wholeWord = !wholeWord
  }
  function toggleAccents() {
    ignoreAccents = !ignoreAccents
  }

  // Capture-phase global listener so Cmd+F refocuses even when input is not active
  function onGlobalKeyDown(e: KeyboardEvent) {
    // Ctrl+H, or Cmd+Alt+F on macOS, where Alt changes `key` but not `code`.
    const isReplace = isMacOS()
      ? e.metaKey && e.altKey && e.code === 'KeyF'
      : e.ctrlKey && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'h'
    // The bar of a document in a background tab stays mounted, but hidden.
    if (isReplace && $_$_isTextDocument && barEl?.offsetParent) {
      e.preventDefault()
      e.stopPropagation()
      openReplaceBar()
      return
    }
    if ((e.metaKey || e.ctrlKey) && e.key === 'f') {
      e.preventDefault()
      e.stopPropagation()
      tick().then(() => {
        inputEl?.focus()
        inputEl?.select()
      })
    }
  }

  onMount(() => {
    document.addEventListener('keydown', onGlobalKeyDown, true)
  })

  onDestroy(() => {
    document.removeEventListener('keydown', onGlobalKeyDown, true)
    unsub()
  })
</script>

<div class="find-bar-anchor">
  <div bind:this={barEl} class="find-bar" role="search">
    <div class="find-input-row">
      {#if $_$_isTextDocument}
        <button
          class="nav-btn"
          title={$_('Show or hide replace')}
          aria-label={$_('Show or hide replace')}
          aria-expanded={replaceOpen}
          onclick={toggleReplace}
        >
          <i class="ph-light {replaceOpen ? 'ph-caret-down' : 'ph-caret-right'}"></i>
        </button>
      {/if}
      <input
        bind:this={inputEl}
        bind:value={query}
        onkeydown={onInputKeyDown}
        type="text"
        placeholder="Find"
        class="find-input"
        autocomplete="off"
        spellcheck="false"
      />

      <button
        class="flag-btn {caseSensitive ? 'active' : ''}"
        title="Match Case"
        onclick={toggleCase}
        tabindex="-1"
      >
        Aa
      </button>

      <button
        class="flag-btn {wholeWord ? 'active' : ''}"
        title="Match Whole Word"
        onclick={toggleWord}
        tabindex="-1"
      >
        W
      </button>

      <button
        class="flag-btn {ignoreAccents ? 'active' : ''}"
        title={$_('Ignore Accents')}
        onclick={toggleAccents}
        tabindex="-1"
      >
        Á
      </button>

      <span class="match-count">
        {#if totalCount === 0}
          No results
        {:else}
          {currentIdx + 1} / {totalCount}
        {/if}
      </span>

      <button class="nav-btn" title="Previous match (Shift+Enter)" onclick={prev} tabindex="-1">
        <i class="ph-light ph-arrow-up"></i>
      </button>
      <button class="nav-btn" title="Next match (Enter)" onclick={next} tabindex="-1">
        <i class="ph-light ph-arrow-down"></i>
      </button>
      <button class="close-btn" title="Close (Escape)" onclick={close} tabindex="-1">
        <i class="ph-light ph-x"></i>
      </button>
    </div>

    {#if replaceOpen}
      <div class="find-input-row replace-row">
        <input
          bind:this={replaceEl}
          bind:value={replacement}
          onkeydown={onReplaceKeyDown}
          disabled={!!blockedKey}
          type="text"
          placeholder={$_('Replace with')}
          aria-label={$_('Replace with')}
          class="find-input"
          autocomplete="off"
          spellcheck="false"
        />
        <button class="replace-btn" disabled={!!blockedKey} onclick={replaceOne}>
          {$_('Replace')}
        </button>
        <button class="replace-btn" disabled={!!blockedKey} onclick={replaceAll}>
          {$_('Replace all')}
        </button>
      </div>
      {#if blockedKey}
        <p class="replace-note" role="status">{$_(blockedKey)}</p>
      {:else if lockedCount > 0}
        <p class="replace-note" role="status">
          {$_('{count} not replaceable', { values: { count: lockedCount } })}
        </p>
      {/if}
    {/if}
  </div>
</div>

<style>
  /* Keeps the bar in view when going to a match scrolls the document. */
  .find-bar-anchor {
    position: sticky;
    top: 0;
    z-index: 50;
    height: 0;
  }

  .find-bar {
    position: absolute;
    top: 12px;
    right: 16px;
    z-index: 50;
    background: var(--color-base-200, #1e1e1e);
    border: 1px solid color-mix(in srgb, currentColor 15%, transparent);
    border-radius: 6px;
    box-shadow: 0 4px 16px rgba(0, 0, 0, 0.3);
    padding: 4px 6px;
    min-width: 280px;
  }

  .find-input-row {
    display: flex;
    align-items: center;
    gap: 2px;
  }

  .find-input {
    flex: 1;
    background: transparent;
    border: none;
    outline: none;
    font-size: 12px;
    color: inherit;
    padding: 2px 4px;
    min-width: 0;
  }

  .flag-btn {
    font-size: 9px;
    padding: 1px 5px;
    border-radius: 3px;
    background: transparent;
    border: none;
    cursor: pointer;
    color: color-mix(in srgb, currentColor 45%, transparent);
    line-height: 1.6;
    flex-shrink: 0;
  }

  .flag-btn:hover {
    background: color-mix(in srgb, currentColor 10%, transparent);
  }
  .flag-btn.active {
    background: var(--color-primary, var(--accent));
    color: white;
  }

  .match-count {
    font-size: 10px;
    color: color-mix(in srgb, currentColor 40%, transparent);
    white-space: nowrap;
    padding: 0 4px;
    flex-shrink: 0;
  }

  .replace-row {
    margin-top: 4px;
    padding-inline-start: 22px;
  }

  .replace-btn {
    font-size: 11px;
    padding: 2px 8px;
    border-radius: 3px;
    background: color-mix(in srgb, currentColor 8%, transparent);
    border: none;
    cursor: pointer;
    color: inherit;
    white-space: nowrap;
    flex-shrink: 0;
  }

  .replace-btn:hover:not(:disabled) {
    background: color-mix(in srgb, currentColor 16%, transparent);
  }
  .replace-btn:disabled,
  .find-input:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }

  .replace-note {
    margin: 4px 0 0;
    padding-inline-start: 26px;
    font-size: 10px;
    color: color-mix(in srgb, currentColor 65%, transparent);
  }

  .nav-btn,
  .close-btn {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 20px;
    height: 20px;
    border-radius: 3px;
    background: transparent;
    border: none;
    cursor: pointer;
    color: color-mix(in srgb, currentColor 55%, transparent);
    flex-shrink: 0;
  }

  .nav-btn:hover,
  .close-btn:hover {
    background: color-mix(in srgb, currentColor 10%, transparent);
    color: inherit;
  }
</style>
