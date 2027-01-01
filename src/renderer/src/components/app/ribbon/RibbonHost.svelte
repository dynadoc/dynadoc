<!-- The ribbon of the active tab. One is enough: it follows the editor that has the focus. -->
<script lang="ts">
  import { _$_documentEditorsList } from '../../../stores/editor.store'
  import { _$_ribbonAutoHidden } from '../../../stores/ribbon.store'
  import { viewport } from '../../../stores/viewport.store'
  import Utils from '../../../utils/Utils'

  const activeEntry = _$_documentEditorsList.getActive()
  const _extension = $derived(($activeEntry?.document?.extension || '').toLowerCase())

  // The tools stay on every page; only what is just looked at (PDF, picture,
  // video, sound) has no use for them.
  $effect(() => {
    if ($activeEntry) {
      _$_ribbonAutoHidden.set(Utils.MEDIA_PREVIEW_EXTENSIONS_LIST.includes(_extension))
    }
  })
</script>

<!-- A phone has its tools at the bottom, see Main.svelte. -->
{#if $activeEntry && !$viewport.isMobile}
  <div class="bg-base-100">
    {#await import('./Ribbon.svelte') then { default: Ribbon }}
      <Ribbon />
    {/await}
  </div>
{/if}
