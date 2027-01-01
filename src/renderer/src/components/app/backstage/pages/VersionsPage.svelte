<!-- The versions kept of the open document: look at one, or go back to it. -->
<script lang="ts">
  import { _, locale } from 'svelte-i18n'
  import type { DocumentEditorModel } from '../../../../models/Document'
  import { openConfirmModal } from '../../../../stores/confirmModal.store'
  import { _$_sessionRecovery } from '../../../../stores/sessionRecovery.store'
  import {
    listSnapshots,
    openSnapshotForCompare,
    restoreSnapshot,
    saveSnapshot
  } from '../../../../services/save/savePipeline.service'
  import FileCard from '../FileCard.svelte'
  import { formatBytes, formatDate } from '../kinds'

  let {
    editor,
    run
  }: { editor: DocumentEditorModel | null; run: (action: () => unknown) => void } = $props()

  type Version = Awaited<ReturnType<typeof listSnapshots>>[number]
  let versions = $state.raw<Version[]>([])
  let isReady = $state(false)
  let isKeeping = $state(false)
  let hasFailed = $state(false)

  async function read(of: DocumentEditorModel | null): Promise<void> {
    const found = of ? await listSnapshots(of).catch(() => []) : []
    if (of !== editor) return
    versions = [...found].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    isReady = true
  }

  $effect(() => {
    void read(editor)
  })

  async function keep(): Promise<void> {
    if (!editor || isKeeping) return
    isKeeping = true
    hasFailed = false
    try {
      hasFailed = !(await saveSnapshot(editor, { force: true }))
      await read(editor)
    } catch (error) {
      console.warn('The version was not kept', error)
      hasFailed = true
    } finally {
      isKeeping = false
    }
  }

  function restore(version: Version): void {
    const target = editor
    if (!target) return
    run(async () => {
      const date = formatDate(version.createdAt, $locale || undefined)
      const isSure = await openConfirmModal({
        title: $_('Go back to this version?'),
        message: $_('The document will be as it was on {date}.', { values: { date } }),
        confirmText: $_('Go back'),
        cancelText: $_('Cancel')
      })
      if (!isSure) return
      // What is there now can be found again.
      await saveSnapshot(target, { force: true }).catch(() => null)
      await restoreSnapshot(target, version.path)
    })
  }
</script>

{#if editor}
  <div class="top">
    <button type="button" class="keep" aria-disabled={isKeeping} onclick={keep}>
      <i class="ph-light ph-bookmark-simple" aria-hidden="true"></i>
      {$_(isKeeping ? 'Keeping…' : 'Keep a version now')}
    </button>
    {#if hasFailed}<span role="status">{$_('The version could not be kept.')}</span>{/if}
  </div>
  {#each versions as version, index (version.path)}
    <div class="row">
      <i class="ph-light ph-clock-counter-clockwise" aria-hidden="true"></i>
      <span class="words">
        <span class="date">
          {formatDate(version.createdAt, $locale || undefined)}
          {#if !index}<span class="mark">{$_('Latest')}</span>{/if}
        </span>
        <span class="size">{formatBytes(version.size, $locale || undefined)}</span>
      </span>
      <button
        type="button"
        onclick={() =>
          run(() => openSnapshotForCompare(version.path, editor.document?.parentPath ?? null))}
      >
        {$_('View')}
      </button>
      <button type="button" onclick={() => restore(version)}>{$_('Go back')}</button>
    </div>
  {:else}
    {#if isReady}
      <p class="note">
        {$_('No version yet. Versions are kept while you work, and when you ask for one.')}
      </p>
    {/if}
  {/each}
{/if}

<div class="session">
  <FileCard
    icon="arrow-counter-clockwise"
    title={$_('Restore the previous session')}
    text={$_('Open again the documents of the last time.')}
    onclick={() => run(() => _$_sessionRecovery.open(true))}
  />
</div>

<style>
  .top {
    display: flex;
    align-items: center;
    gap: 12px;
    margin-bottom: 12px;
    color: var(--muted);
    font-size: 12px;
  }
  button {
    flex: none;
    height: 30px;
    padding: 0 12px;
    border: 1px solid var(--line);
    border-radius: 7px;
    color: var(--text);
    font-size: 12.5px;
  }
  button:hover:not(:disabled) {
    border-color: var(--accent);
    background: var(--panel);
  }
  .keep {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    height: 34px;
  }
  .keep[aria-disabled='true'] {
    opacity: 0.6;
  }
  .row {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 8px;
    border-radius: 9px;
  }
  .row:hover {
    background: var(--hover);
  }
  .row > i {
    color: var(--muted);
    font-size: 19px;
  }
  .words {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-width: 0;
  }
  .date {
    color: var(--text);
    font-size: 13px;
  }
  .size,
  .note {
    color: var(--muted);
    font-size: 11.5px;
  }
  .mark {
    margin-left: 4px;
    padding: 1px 7px;
    border-radius: 99px;
    background: var(--accent-soft);
    color: var(--accent-text);
    font-size: 10.5px;
  }
  .session {
    display: grid;
    margin-top: 18px;
    padding-top: 18px;
    border-top: 1px solid var(--line);
  }
</style>
