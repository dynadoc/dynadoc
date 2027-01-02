<script lang="ts">
  /** The title of a panel on the right, its tools, and the way to close it. */
  import type { Snippet } from 'svelte'
  import { _ } from 'svelte-i18n'
  import { _$_secondarySidebarVisible } from '../../../../stores/common.store'

  let { title, children }: { title: string; children?: Snippet } = $props()
</script>

<div class="pane-head">
  <h2>{title}</h2>
  {@render children?.()}
  <button
    type="button"
    class="pane-icon"
    title={$_('Close')}
    aria-label={$_('Close')}
    onclick={() => _$_secondarySidebarVisible.set(false)}
  >
    <i class="ph-light ph-x"></i>
  </button>
</div>
