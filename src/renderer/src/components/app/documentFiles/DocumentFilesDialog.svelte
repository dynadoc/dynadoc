<script lang="ts">
  import { _ } from 'svelte-i18n'
  import {
    _$_documentFileDialog,
    _$_documentFilesDialog,
    type DocumentRoot
  } from '../../../stores/documentFiles.store'
  import DocumentFiles from './DocumentFiles.svelte'
  import FilesDialog from './FilesDialog.svelte'

  let { root, name }: DocumentRoot = $props()

  const close = (): void => _$_documentFilesDialog.set(null)
</script>

<FilesDialog title={$_('Files of this document')} subtitle={name} width={560} onClose={close}>
  <div class="files-pane"><DocumentFiles {root} {name} onOpen={close} /></div>
  {#snippet footer()}
    <button type="button" onclick={close}>{$_('Close')}</button>
    <button
      type="button"
      class="is-main"
      onclick={() => _$_documentFileDialog.set({ root, name, mode: 'file' })}
    >
      {$_('New file…')}
    </button>
  {/snippet}
</FilesDialog>

<style>
  .files-pane {
    display: flex;
    height: min(420px, 52vh);
    margin: 0 -8px;
  }
</style>
