<script lang="ts">
  /** A comment with its replies, and what can be done with it. */
  import { untrack } from 'svelte'
  import { _ } from 'svelte-i18n'
  import type { Editor } from '@tiptap/core'
  import { currentAuthor } from '../../../../services/currentAuthor'
  import { sanitizeCommentHtml } from '../../../../utils/commentHtml'
  import { reviewerColor } from '../../CustomReviewExtension/changeMarks'
  import { entryText, type CommentItem } from '../comments'
  import WordCommentEditor from './WordCommentEditor.svelte'

  interface Props {
    editor: Editor
    comment: CommentItem
    isOpen: boolean
    /** Starts with a reply being written. */
    isReplying?: boolean
  }
  let { editor, comment, isOpen, isReplying = false }: Props = $props()

  let _isReplying = $state(untrack(() => isReplying))
  let _edited = $state<string | null>(null)

  $effect(() => {
    if (isReplying) _isReplying = true
  })
  $effect(() => {
    if (isOpen) return
    _isReplying = false
    _edited = null
  })

  const _canEdit = $derived(editor.isEditable)
  const _entries = $derived(
    comment.thread.length
      ? comment.thread
      : [{ id: '', author: comment.author, text: '', createdAt: comment.createdAt }]
  )

  const initials = (name: string): string =>
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((word) => [...word][0].toUpperCase())
      .join('') || '?'
  const when = (at: number): string =>
    at ? new Date(at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : ''
</script>

<div class="thread" class:is-open={isOpen} class:is-resolved={comment.resolved}>
  {#each isOpen ? _entries : _entries.slice(0, 1) as entry, i (entry.id || i)}
    <div class="entry">
      <div class="by">
        <span class="face" style="background: {reviewerColor(entry.author)}" aria-hidden="true">
          {initials(entry.author)}
        </span>
        <span class="name">{entry.author || $_('Unknown')}</span>
        <time>{when(entry.createdAt)}</time>
      </div>
      {#if _edited === entry.id && entry.id}
        <WordCommentEditor
          value={entry.html || entry.text}
          label={$_('Edit the comment')}
          saveLabel={$_('Save')}
          onSave={(next) => {
            editor.commands.updateWordComment(comment.id, entry.id, next)
            _edited = null
          }}
          onCancel={() => (_edited = null)}
        />
      {:else}
        <div class="said" class:is-short={!isOpen}>
          {#if isOpen && entry.html}
            <!-- eslint-disable-next-line svelte/no-at-html-tags -- cleaned -->
            {@html sanitizeCommentHtml(entry.html)}
          {:else}
            {entryText(entry) || $_('Empty comment')}
          {/if}
        </div>
        {#if isOpen && _canEdit && entry.id}
          <div class="links">
            {#if entry.author === currentAuthor()}
              <button type="button" class="pane-link" onclick={() => (_edited = entry.id)}>
                {$_('Edit')}
              </button>
            {/if}
            {#if i > 0}
              <button
                type="button"
                class="pane-link"
                onclick={() => editor.commands.deleteWordCommentReply(comment.id, entry.id)}
              >
                {$_('Delete')}
              </button>
            {/if}
          </div>
        {/if}
      {/if}
    </div>
  {/each}

  {#if !isOpen}
    {#if comment.resolved || _entries.length > 1}
      <div class="more">
        {#if comment.resolved}<i class="ph-light ph-check-circle"></i>{$_('Resolved')}{/if}
        {#if _entries.length > 1}
          <i class="ph-light ph-chats"></i>{$_('{count} replies', {
            values: { count: _entries.length - 1 }
          })}
        {/if}
      </div>
    {/if}
  {:else if _isReplying && _canEdit}
    <WordCommentEditor
      label={$_('Write a reply…')}
      saveLabel={$_('Reply')}
      onSave={(reply) => {
        editor.commands.replyWordComment(comment.id, reply, currentAuthor())
        _isReplying = false
      }}
      onCancel={() => (_isReplying = false)}
    />
  {:else if _canEdit}
    <div class="actions">
      <button type="button" class="pane-button" onclick={() => (_isReplying = true)}>
        <i class="ph-light ph-arrow-bend-up-left"></i>{$_('Reply')}
      </button>
      <button
        type="button"
        class="pane-button"
        onclick={() => editor.commands.resolveWordComment(comment.id, !comment.resolved)}
      >
        <i class="ph-light {comment.resolved ? 'ph-arrow-counter-clockwise' : 'ph-check-circle'}"
        ></i>{comment.resolved ? $_('Reopen') : $_('Resolve')}
      </button>
      <button
        type="button"
        class="pane-icon"
        title={$_('Delete Comment')}
        aria-label={$_('Delete Comment')}
        onclick={() => editor.commands.deleteWordComments([comment.id])}
      >
        <i class="ph-light ph-trash"></i>
      </button>
    </div>
  {/if}
</div>

<style>
  .thread {
    display: flex;
    flex-direction: column;
    gap: 10px;
    min-width: 0;
  }
  .by {
    display: flex;
    align-items: center;
    gap: 7px;
    min-width: 0;
  }
  .face {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    width: 22px;
    height: 22px;
    border-radius: 50%;
    color: #fff;
    font-size: 9.5px;
    font-weight: 600;
  }
  .name {
    overflow: hidden;
    font-weight: 600;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  time {
    flex: none;
    margin-inline-start: auto;
    color: var(--inert);
    font-size: 11px;
  }
  .said {
    margin-top: 4px;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  .said.is-short {
    display: -webkit-box;
    overflow: hidden;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
  }
  .said :global(:is(p, ul, ol)) {
    margin: 0;
  }
  .said :global(ul) {
    padding-inline-start: 18px;
    list-style: disc;
  }
  .said :global(a) {
    color: var(--accent-text);
    text-decoration: underline;
  }
  .links {
    display: flex;
    gap: 12px;
  }
  .links .pane-link {
    font-size: 11.5px;
  }
  .more {
    display: flex;
    align-items: center;
    gap: 5px;
    color: var(--inert);
    font-size: 11.5px;
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .actions .pane-icon {
    margin-inline-start: auto;
  }
  .is-resolved .said {
    color: var(--inert);
  }
</style>
