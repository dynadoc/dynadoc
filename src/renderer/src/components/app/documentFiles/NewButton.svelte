<!-- The + after the tabs. -->
<script lang="ts">
  import { _ } from 'svelte-i18n'
  import { _$_documentEditorsList } from '../../../stores/editor.store'
  import { goToNewDocumentScreen } from '../../../utils/common.utils'
  import PopMenu from './PopMenu.svelte'
  import { newMenuItems } from './newMenu'

  let at = $state<{ x: number; y: number } | null>(null)

  function open(event: MouseEvent): void {
    // Without a document there is nothing to choose.
    if (!$_$_documentEditorsList?.length) return goToNewDocumentScreen()
    const { left, bottom } = (event.currentTarget as HTMLElement).getBoundingClientRect()
    at = { x: left, y: bottom + 4 }
  }
</script>

<button
  type="button"
  class="new-button"
  class:is-open={at}
  title={$_('New')}
  aria-label={$_('New')}
  aria-haspopup="menu"
  aria-expanded={Boolean(at)}
  onclick={open}
>
  <i aria-hidden="true" class="ph-light ph-plus"></i>
</button>

{#if at}
  <PopMenu title={$_('New')} items={newMenuItems()} {...at} onClose={() => (at = null)} />
{/if}

<style>
  .new-button {
    display: grid;
    flex: none;
    place-items: center;
    width: 28px;
    height: 28px;
    border: 0;
    border-radius: 6px;
    background: none;
    color: var(--color-base-content);
    font-size: 15px;
    cursor: pointer;
    opacity: 0.7;
  }
  .new-button:hover,
  .new-button.is-open {
    background: var(--color-base-300);
    opacity: 1;
  }
</style>
