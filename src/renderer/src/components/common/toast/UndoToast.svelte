<script lang="ts">
  import { _ } from 'svelte-i18n'
  import toaster from 'svelte-hot-french-toast'

  let {
    toast,
    message,
    undo
  }: { toast: { id: string }; message: string; undo: () => Promise<void> } = $props()

  async function run(): Promise<void> {
    toaster.dismiss(toast.id)
    try {
      await undo()
    } catch (error) {
      console.error('Undo failed', error)
      toaster.error($_('This could not be undone.'))
    }
  }
</script>

<span class="undo-toast">
  <span>{message}</span>
  <button type="button" onclick={run}>{$_('Undo')}</button>
</span>

<style>
  .undo-toast {
    display: inline-flex;
    gap: 14px;
    align-items: center;
    font-size: 13px;
  }
  .undo-toast > span {
    overflow: hidden;
    max-width: 46vw;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  button {
    min-height: 32px;
    padding: 0 10px;
    border: 0;
    border-radius: 6px;
    background: none;
    color: var(--accent-text);
    font-weight: 600;
    cursor: pointer;
  }
  button:hover {
    background: color-mix(in srgb, currentcolor 10%, transparent);
  }
</style>
