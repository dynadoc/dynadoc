<script lang="ts">
  /** The changes and the comments of the text: to read, answer and settle them in a row. */
  import { tick } from 'svelte'
  import { _ } from 'svelte-i18n'
  import type { Editor } from '@tiptap/core'
  import { _$_documentEditorsList, _$_wysiwygEditorsList } from '../../../../stores/editor.store'
  import { _$_reviewTab } from '../../../../stores/documentView.store'
  import { _$_authorName, currentAuthor, setAuthorName } from '../../../../services/currentAuthor'
  import {
    deleteAllComments,
    goToChange,
    goToComment,
    hideResolved,
    nextChange,
    reviewedEditor,
    setMarkup,
    setTracking,
    settleAll,
    settleChange,
    startComment,
    type MarkupMode
  } from '../../../../services/review'
  import type {
    Change,
    ChangeKind
  } from '../../../../extensions/tiptap/CustomReviewExtension/changes'
  import {
    changeAt,
    changesOf,
    isShown
  } from '../../../../extensions/tiptap/CustomReviewExtension/reviewLook'
  import ChangeText from '../../../../extensions/tiptap/CustomReviewExtension/components/ChangeText.svelte'
  import {
    commentsOf,
    type CommentItem
  } from '../../../../extensions/tiptap/CustomWordCommentExtension/comments'
  import { commentKey } from '../../../../extensions/tiptap/CustomWordCommentExtension/CustomWordCommentExtension'
  import CommentThread from '../../../../extensions/tiptap/CustomWordCommentExtension/components/CommentThread.svelte'
  import { _$_wordCommentFocus } from '../../../../extensions/tiptap/CustomWordCommentExtension/stores/commentFocus.store'
  import PaneHead from './PaneHead.svelte'

  const STEP = 100
  const KINDS: { id: ChangeKind; label: string }[] = [
    { id: 'insert', label: 'Added' },
    { id: 'delete', label: 'Deleted' },
    { id: 'format', label: 'Formatted' }
  ]
  const MARKUPS: { id: MarkupMode; label: string }[] = [
    { id: 'all', label: 'All changes' },
    { id: 'simple', label: 'Final text, with a line in the margin' },
    { id: 'none', label: 'Final text only' },
    { id: 'original', label: 'Text from before' }
  ]

  const _document = _$_documentEditorsList.getActive()
  const _shown = _$_wysiwygEditorsList.getActive()

  let _editor = $state.raw<Editor | null>(null)
  let _changes = $state.raw<Change[]>([])
  let _comments = $state.raw<CommentItem[]>([])
  let _isTracking = $state(false)
  let _current = $state<string | null>(null)
  let _active = $state<string | null>(null)
  let _author = $state('')
  let _kind = $state<ChangeKind | ''>('')
  let _count = $state(STEP)
  let _isNaming = $state(false)
  let _list = $state<HTMLElement>()

  const _settings = $derived($_document?.document?.config?.reviewSettings ?? {})
  const _isHidingResolved = $derived(Boolean(_settings.hideResolvedComments))
  const _authors = $derived([...new Set(_changes.map(({ author }) => author))])
  const _listed = $derived(
    _changes.filter((change) =>
      isShown(change, {
        authors: _author ? [_author] : [],
        kinds: _kind ? [_kind] : []
      })
    )
  )
  const _open = $derived(_comments.filter(({ resolved }) => !resolved).length)
  const _listedComments = $derived(
    _isHidingResolved ? _comments.filter(({ resolved }) => !resolved) : _comments
  )
  const _name = $derived($_$_authorName || currentAuthor())

  function read(editor: Editor): void {
    const { state, storage } = editor
    _changes = changesOf(state.doc)
    _comments = commentsOf(state.doc)
    _isTracking = Boolean(storage.review?.enabled)
    _current = changeAt(state, state.selection.from)?.id ?? null
    _active = commentKey.getState(state)?.active ?? null
  }

  $effect(() => {
    void $_shown
    const editor = reviewedEditor()
    _editor = editor
    if (!editor) return undefined
    // Typing is not slowed by a list beside it.
    let frame = 0
    const refresh = (): void => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => !editor.isDestroyed && read(editor))
    }
    read(editor)
    const { filter } = editor.storage.review ?? {}
    _author = filter?.authors?.[0] ?? ''
    _kind = filter?.kinds?.[0] ?? ''
    editor.on('transaction', refresh)
    return () => {
      cancelAnimationFrame(frame)
      editor.off('transaction', refresh)
    }
  })

  function filter(): void {
    _editor?.commands.setReviewFilter({
      authors: _author ? [_author] : [],
      kinds: _kind ? [_kind] : []
    })
  }

  // The list follows the cursor.
  $effect(() => {
    const id = $_$_reviewTab === 'changes' ? _current : _active
    if (!id) return
    void tick().then(() =>
      _list?.querySelector(`[data-item="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'nearest' })
    )
  })

  function choose(event: KeyboardEvent): void {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    _$_reviewTab.update((tab) => (tab === 'changes' ? 'comments' : 'changes'))
    const tabs = event.currentTarget as HTMLElement
    void tick().then(() => tabs.querySelector<HTMLElement>('[aria-selected="true"]')?.focus())
  }
  const focus = (element: HTMLInputElement): void => {
    element.focus()
    element.select()
  }
</script>

<section class="pane review-pane" aria-label={$_('Review')}>
  <PaneHead title={$_('Review')}>
    {#if $_$_reviewTab === 'changes'}
      <button
        type="button"
        class="pane-icon"
        title={$_('Previous Change')}
        aria-label={$_('Previous Change')}
        disabled={!_listed.length}
        onclick={() => nextChange(-1)}
      >
        <i class="ph-light ph-arrow-up"></i>
      </button>
      <button
        type="button"
        class="pane-icon"
        title={$_('Next Change')}
        aria-label={$_('Next Change')}
        disabled={!_listed.length}
        onclick={() => nextChange(1)}
      >
        <i class="ph-light ph-arrow-down"></i>
      </button>
    {/if}
  </PaneHead>

  {#if !_editor}
    <p class="pane-empty">{$_('Open a text document to review it.')}</p>
  {:else}
    <div class="pane-tabs" role="tablist" tabindex="-1" onkeydown={choose}>
      {#each [{ id: 'changes', label: 'Changes', count: _changes.length }, { id: 'comments', label: 'Comments', count: _open }] as const as tab (tab.id)}
        <button
          type="button"
          role="tab"
          aria-selected={$_$_reviewTab === tab.id}
          tabindex={$_$_reviewTab === tab.id ? 0 : -1}
          onclick={() => _$_reviewTab.set(tab.id)}
        >
          {$_(tab.label)} <span class="pane-count">{tab.count}</span>
        </button>
      {/each}
    </div>

    <div class="pane-body" role="tabpanel" bind:this={_list}>
      {#if $_$_reviewTab === 'changes'}
        <div class="pane-section">
          <label class="pane-check">
            <input
              type="checkbox"
              checked={_isTracking}
              onchange={(event) => setTracking(event.currentTarget.checked)}
            />
            <span>{$_('Track Changes')}</span>
          </label>
          <p class="by-line">
            {#if _isNaming}
              <input
                class="pane-field"
                aria-label={$_('Your name')}
                value={_name}
                maxlength="60"
                use:focus
                onblur={(event) => {
                  setAuthorName(event.currentTarget.value)
                  _isNaming = false
                }}
                onkeydown={(event) => {
                  if (event.key === 'Enter') event.currentTarget.blur()
                }}
              />
            {:else}
              <span>{$_('Signed as {name}', { values: { name: _name } })}</span>
              <button type="button" class="pane-link" onclick={() => (_isNaming = true)}>
                {$_('Change')}
              </button>
            {/if}
          </p>
          <label class="pane-label" for="review-markup">{$_('Show in the text')}</label>
          <select
            id="review-markup"
            class="pane-field"
            value={_settings.markupMode ?? 'all'}
            onchange={(event) => setMarkup(event.currentTarget.value as MarkupMode)}
          >
            {#each MARKUPS as { id, label } (id)}<option value={id}>{$_(label)}</option>{/each}
          </select>
        </div>

        {#if _changes.length}
          <div class="pane-section">
            <div class="pane-row">
              <select
                class="pane-field"
                aria-label={$_('Reviewer')}
                bind:value={_author}
                onchange={filter}
              >
                <option value="">{$_('Everyone')}</option>
                {#each _authors as author (author)}
                  <option value={author}>{author || $_('Unknown')}</option>
                {/each}
              </select>
              <select
                class="pane-field"
                aria-label={$_('Kind of change')}
                bind:value={_kind}
                onchange={filter}
              >
                <option value="">{$_('Every change')}</option>
                {#each KINDS as { id, label } (id)}<option value={id}>{$_(label)}</option>{/each}
              </select>
            </div>
            <ul>
              {#each _listed.slice(0, _count) as change (`${change.kind}:${change.id}`)}
                <li
                  class="review-item"
                  class:is-current={_current === change.id}
                  data-item={change.id}
                >
                  <button type="button" class="go" onclick={() => goToChange(change)}>
                    <ChangeText editor={_editor} {change} />
                  </button>
                  {#if _editor.isEditable}
                    <span class="settle">
                      <button
                        type="button"
                        class="pane-icon"
                        title={$_('Accept')}
                        aria-label={$_('Accept')}
                        onclick={() => settleChange(change.id, true)}
                      >
                        <i class="ph-light ph-check"></i>
                      </button>
                      <button
                        type="button"
                        class="pane-icon"
                        title={$_('Reject')}
                        aria-label={$_('Reject')}
                        onclick={() => settleChange(change.id, false)}
                      >
                        <i class="ph-light ph-x"></i>
                      </button>
                    </span>
                  {/if}
                </li>
              {/each}
            </ul>
            {#if !_listed.length}
              <p class="pane-empty">{$_('No change is like that.')}</p>
            {:else if _listed.length > _count}
              <button type="button" class="pane-button is-wide" onclick={() => (_count += STEP)}>
                {$_('Show more')}
              </button>
            {/if}
          </div>
        {:else}
          <p class="pane-empty">
            <i class="ph-light ph-git-diff"></i>
            {_isTracking
              ? $_('What you change from now on is listed here.')
              : $_('Turn on Track Changes to see what each person changes.')}
          </p>
        {/if}
      {:else}
        <div class="pane-section">
          <button
            type="button"
            class="pane-button is-wide"
            disabled={!_editor.isEditable}
            onmousedown={(event) => event.preventDefault()}
            onclick={startComment}
          >
            <i class="ph-light ph-chat-circle-text"></i>{$_('Comment on the selection')}
          </button>
          {#if _comments.length > _open || _isHidingResolved}
            <label class="pane-check">
              <input
                type="checkbox"
                checked={_isHidingResolved}
                onchange={(event) => hideResolved(event.currentTarget.checked)}
              />
              <span>{$_('Hide the resolved ones')}</span>
            </label>
          {/if}
        </div>
        {#if _listedComments.length}
          <ul>
            {#each _listedComments as comment (comment.id)}
              {@const isOpen = _active === comment.id}
              <li class="review-item is-comment" class:is-current={isOpen} data-item={comment.id}>
                <button type="button" class="go" onclick={() => goToComment(comment)}>
                  <q>{comment.quote || $_('Object')}</q>
                </button>
                <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -- the quote above is the button -->
                <div onclick={() => !isOpen && goToComment(comment)}>
                  <CommentThread
                    editor={_editor}
                    {comment}
                    {isOpen}
                    isReplying={isOpen &&
                      $_$_wordCommentFocus.id === comment.id &&
                      $_$_wordCommentFocus.source === 'reply'}
                  />
                </div>
              </li>
            {/each}
          </ul>
        {:else}
          <p class="pane-empty">
            <i class="ph-light ph-chats"></i>
            {_comments.length
              ? $_('Every comment is resolved.')
              : $_('Select a text, then comment on it. People who open the document can answer.')}
          </p>
        {/if}
        {#if _comments.length && _editor.isEditable}
          <button type="button" class="pane-link" onclick={deleteAllComments}>
            {$_('Delete all comments…')}
          </button>
        {/if}
      {/if}
    </div>

    {#if $_$_reviewTab === 'changes' && _listed.length && _editor.isEditable}
      <div class="all pane-row">
        <button type="button" class="pane-button" onclick={() => settleAll(true)}>
          <i class="ph-light ph-checks"></i>{$_('Accept all')}
        </button>
        <button type="button" class="pane-button" onclick={() => settleAll(false)}>
          <i class="ph-light ph-x"></i>{$_('Reject all')}
        </button>
      </div>
    {/if}
  {/if}
</section>

<style>
  ul {
    display: flex;
    flex-direction: column;
    gap: 4px;
    margin: 8px 0;
    padding: 0;
    list-style: none;
  }
  .review-item {
    display: flex;
    align-items: flex-start;
    gap: 4px;
    padding: 6px 4px 6px 8px;
    border: 1px solid transparent;
    border-radius: 8px;
  }
  .review-item:hover,
  .review-item:focus-within {
    background: var(--hover);
  }
  .review-item.is-current {
    border-color: var(--accent);
    background: var(--accent-soft);
  }
  .go {
    flex: 1;
    min-width: 0;
    padding: 2px 0;
    border: 0;
    background: none;
    color: inherit;
    text-align: start;
    cursor: pointer;
  }
  .settle {
    display: flex;
    flex: none;
  }
  .is-comment {
    flex-direction: column;
    align-items: stretch;
    padding: 8px;
    border-color: var(--line);
    cursor: pointer;
  }
  .is-comment.is-current {
    background: transparent;
    cursor: default;
  }
  .is-comment q {
    display: block;
    overflow: hidden;
    color: var(--inert);
    font-size: 11.5px;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .by-line {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 2px 0 0;
    color: var(--inert);
    font-size: 12px;
  }
  .by-line .pane-link {
    padding: 0;
    font-size: 12px;
  }
  .all {
    flex: none;
    padding: 10px 12px;
    border-top: 1px solid var(--line);
  }
  .all .pane-button {
    flex: 1;
  }
</style>
