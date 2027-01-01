<!-- The dialogs about the files of a document; loaded the first time one is opened. -->
<script lang="ts">
  import {
    _$_documentFileDialog,
    _$_documentFilesDialog
  } from '../../../stores/documentFiles.store'
  import DocumentFileDialog from './DocumentFileDialog.svelte'
  import DocumentFilesDialog from './DocumentFilesDialog.svelte'
</script>

{#if $_$_documentFilesDialog}<DocumentFilesDialog {...$_$_documentFilesDialog} />{/if}
{#if $_$_documentFileDialog}
  {#key $_$_documentFileDialog}<DocumentFileDialog request={$_$_documentFileDialog} />{/key}
{/if}
