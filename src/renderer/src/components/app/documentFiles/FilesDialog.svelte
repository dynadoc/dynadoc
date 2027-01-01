<!-- The frame of the dialogs about files: a card, or a sheet at the bottom of a phone. -->
<script lang="ts">
  import type { Snippet } from 'svelte'
  import { _ } from 'svelte-i18n'
  import { fade, scale } from 'svelte/transition'
  import { viewport } from '../../../stores/viewport.store'
  import MobileSheet from '../mobile/MobileSheet.svelte'

  let {
    title,
    subtitle = '',
    width = 520,
    onClose,
    children,
    footer
  }: {
    title: string
    subtitle?: string
    width?: number
    onClose: () => void
    children: Snippet
    footer?: Snippet
  } = $props()

  let card = $state<HTMLElement>()

  function onkeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.stopPropagation()
      onClose()
    } else if (event.key === 'Tab' && card) {
      const stops = card.querySelectorAll<HTMLElement>(
        'button:not(:disabled), input, select, [tabindex="0"]'
      )
      const [first, last] = [stops[0], stops[stops.length - 1]]
      const at = document.activeElement
      if (at !== (event.shiftKey ? first : last)) return
      event.preventDefault()
      ;(event.shiftKey ? last : first)?.focus()
    }
  }

  /** The keyboard goes back to where it was once the dialog is closed. */
  function keepFocus(node: HTMLElement): { destroy: () => void } {
    const before = document.activeElement as HTMLElement | null
    if (!node.contains(before)) node.focus()
    return {
      destroy: () => {
        if (!document.activeElement || document.activeElement === document.body) before?.focus()
      }
    }
  }
</script>

{#if $viewport.isMobile}
  <MobileSheet {title} {onClose}>
    <div class="fd-sheet">
      {@render children()}
      {#if footer}<footer>{@render footer()}</footer>{/if}
    </div>
  </MobileSheet>
{:else}
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div
    class="fd-back"
    transition:fade={{ duration: 110 }}
    onmousedown={(event) => event.target === event.currentTarget && onClose()}
  >
    <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
    <div
      bind:this={card}
      class="fd-card"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      tabindex="-1"
      style:width="{width}px"
      in:scale={{ start: 0.97, duration: 130 }}
      {onkeydown}
      use:keepFocus
    >
      <header>
        <div>
          <h2>{title}</h2>
          {#if subtitle}<p>{subtitle}</p>{/if}
        </div>
        <button type="button" aria-label={$_('Close')} onclick={onClose}>
          <i aria-hidden="true" class="ph-bold ph-x"></i>
        </button>
      </header>
      <div class="fd-body">{@render children()}</div>
      {#if footer}<footer>{@render footer()}</footer>{/if}
    </div>
  </div>
{/if}

<style>
  .fd-back {
    position: fixed;
    inset: 0;
    z-index: 1190;
    display: grid;
    place-items: center;
    padding: 24px;
    background: rgb(0 0 0 / 0.42);
  }
  .fd-card {
    display: flex;
    flex-direction: column;
    max-width: 100%;
    max-height: 100%;
    overflow: hidden;
    border: 1px solid var(--theme-border-subtle);
    border-radius: 12px;
    outline: none;
    background: var(--color-base-100);
    box-shadow: 0 24px 64px rgb(0 0 0 / 0.28);
    color: var(--color-base-content);
  }
  header {
    display: flex;
    gap: 12px;
    align-items: flex-start;
    justify-content: space-between;
    padding: 16px 12px 10px 20px;
  }
  header > div {
    min-width: 0;
  }
  h2 {
    margin: 0;
    font-size: 16px;
    font-weight: 600;
    line-height: 24px;
  }
  p {
    overflow: hidden;
    margin: 0;
    font-size: 12px;
    opacity: 0.65;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  header button {
    display: grid;
    flex: none;
    place-items: center;
    width: 32px;
    height: 32px;
    border: 0;
    border-radius: 6px;
    background: none;
    color: inherit;
    font-size: 13px;
    cursor: pointer;
  }
  header button:hover {
    background: var(--color-base-200);
  }
  .fd-body {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 4px 20px 16px;
  }
  footer {
    display: flex;
    gap: 8px;
    align-items: center;
    justify-content: flex-end;
    padding: 12px 20px;
    border-top: 1px solid var(--theme-border-subtle);
  }
  .fd-sheet {
    padding: 0 10px;
  }
  .fd-sheet footer {
    position: sticky;
    bottom: -12px;
    margin: 12px -10px 0;
    padding: 12px 10px;
    background: var(--color-base-100);
  }
  footer :global(button) {
    min-height: 34px;
    padding: 0 16px;
    border: 1px solid var(--theme-border-subtle);
    border-radius: 7px;
    background: none;
    color: inherit;
    font-size: 13px;
    cursor: pointer;
  }
  footer :global(button:hover) {
    background: var(--color-base-200);
  }
  footer :global(button.is-main) {
    border-color: transparent;
    background: var(--accent);
    color: var(--accent-on);
    font-weight: 600;
  }
  footer :global(button.is-main:hover) {
    filter: brightness(1.08);
  }
  footer :global(button:disabled) {
    cursor: default;
    filter: none;
    opacity: 0.45;
  }
  .fd-sheet footer :global(button) {
    flex: 1;
    min-height: 46px;
    font-size: 15px;
  }
</style>
