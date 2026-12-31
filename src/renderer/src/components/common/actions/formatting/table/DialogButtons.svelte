<script lang="ts">
  import type { Snippet } from 'svelte'
  import { _ } from 'svelte-i18n'

  let {
    onApply,
    onClose,
    children = undefined
  }: { onApply: () => void; onClose: () => void; children?: Snippet } = $props()
</script>

<footer>
  {@render children?.()}
  <span></span>
  <button type="button" class="ld-button is-main" onclick={onApply}>{$_('OK')}</button>
  <button type="button" class="ld-button" onclick={onClose}>{$_('Cancel')}</button>
</footer>
