<script lang="ts">
  /** One change in words: who, when, and what. */
  import { _ } from 'svelte-i18n'
  import type { Editor } from '@tiptap/core'
  import { reviewerColor } from '../changeMarks'
  import type { Change } from '../changes'
  import { describeLooks } from '../describe'

  let { editor, change }: { editor: Editor; change: Change } = $props()

  const KINDS = {
    insert: { label: 'Added', icon: 'ph-plus' },
    delete: { label: 'Deleted', icon: 'ph-minus' },
    format: { label: 'Formatted', icon: 'ph-paint-brush' }
  }
  const _kind = $derived(KINDS[change.kind])
  const _when = $derived(
    new Date(change.at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
  )
  const _isBreak = $derived(change.parts.every(({ block }) => block) && !change.text.trim())
  const _looks = $derived(change.kind === 'format' ? describeLooks(editor, change) : [])
</script>

<span class="change" style="--review-color: {reviewerColor(change.author)}">
  <span class="what">
    <i class="ph-bold {_kind.icon}" aria-hidden="true"></i>
    <b>{$_(_kind.label)}</b>
    <span class="who">{change.author || $_('Unknown')}</span>
    <time>{_when}</time>
  </span>
  {#if change.kind === 'format'}
    <span class="text">
      {_looks.map(({ label, value }) => $_(label) + (value ? `: ${value}` : '')).join(', ') ||
        $_('Formatting')}
      {#if change.text.trim()}<q>{change.text}</q>{/if}
    </span>
  {:else}
    <span class="text is-{change.kind}">
      {_isBreak ? $_('Paragraph break') : change.text.trim() || $_('Space or object')}
    </span>
  {/if}
</span>

<style>
  .change {
    display: block;
    min-width: 0;
  }
  .change + :global(.change) {
    margin-top: 10px;
  }
  .what {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0 5px;
    min-width: 0;
  }
  .what i {
    color: color-mix(in oklab, var(--review-color), var(--text) 20%);
  }
  .who {
    max-width: 100%;
    overflow: hidden;
    color: var(--inert);
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  time {
    flex: none;
    color: var(--inert);
    font-size: 11px;
  }
  .text {
    display: -webkit-box;
    margin-top: 3px;
    overflow: hidden;
    overflow-wrap: anywhere;
    white-space: normal;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 3;
    line-clamp: 3;
  }
  .text.is-delete {
    text-decoration: line-through;
  }
  q {
    color: var(--inert);
  }
</style>
