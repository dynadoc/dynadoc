<script lang="ts">
  import { _ } from 'svelte-i18n'
</script>

<div
  class="h-8 bg-base-200 flex items-center p-x-4 border-b border-[var(--line)] flex-shrink-0 text-xs"
>
  <div class="flex items-center space-x-4">
    <div class="flex items-center space-x-1">
      <input
        type="checkbox"
        id="auto-select"
        class="rounded border-[var(--line)] bg-[var(--hover)] focus:ring-primary"
      />
      <label for="auto-select" class="text-[var(--text)]">{$_('Auto-Select')}</label>
    </div>
    <div class="flex items-center space-x-1">
      <input
        type="checkbox"
        id="transform"
        class="rounded border-[var(--line)] bg-[var(--hover)] focus:ring-primary"
      />
      <label for="transform" class="text-[var(--text)]">{$_('Show Transform Controls')}</label>
    </div>
  </div>
</div>

<style>
</style>
