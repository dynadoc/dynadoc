<script lang="ts">
  import type { Snippet } from 'svelte'
  import { _ } from 'svelte-i18n'
  import { fade, fly } from 'svelte/transition'

  let { title, onClose, children }: { title: string; onClose: () => void; children: Snippet } =
    $props()
</script>

<svelte:window onkeydown={(event) => event.key === 'Escape' && onClose()} />

<div
  class="ms-back"
  role="presentation"
  transition:fade={{ duration: 120 }}
  onclick={onClose}
></div>
<div
  class="ms-sheet"
  role="dialog"
  aria-modal="true"
  aria-label={title}
  transition:fly={{ y: 240, duration: 180 }}
>
  <header>
    <span>{title}</span>
    <button type="button" aria-label={$_('Close')} onclick={onClose}>
      <i class="ph-bold ph-x"></i>
    </button>
  </header>
  <div class="ms-body">{@render children()}</div>
</div>

<style>
  .ms-back {
    position: fixed;
    inset: 0;
    z-index: 400;
    background: rgb(0 0 0 / 0.4);
  }
  .ms-sheet {
    position: fixed;
    right: 0;
    bottom: calc(100% - var(--app-height, 100%) - var(--app-top, 0px));
    left: 0;
    z-index: 401;
    display: flex;
    flex-direction: column;
    max-width: 560px;
    max-height: calc(var(--app-height, 100vh) * 0.8);
    margin: 0 auto;
    padding-bottom: env(safe-area-inset-bottom);
    border-radius: 14px 14px 0 0;
    background: var(--color-base-100);
    box-shadow: 0 -8px 28px rgb(0 0 0 / 0.2);
    color: var(--color-base-content);
  }
  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 6px 6px 6px 18px;
    font-size: 15px;
    font-weight: 600;
  }
  header button {
    display: grid;
    place-items: center;
    width: 44px;
    height: 44px;
    border: 0;
    background: none;
    color: inherit;
    font-size: 15px;
  }
  .ms-body {
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: 0 8px 12px;
  }
</style>
