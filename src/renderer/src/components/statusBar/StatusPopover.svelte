<script lang="ts">
  /** A button of the status bar that opens a small window over it. */
  import type { Snippet } from 'svelte'

  let {
    label,
    class: className = 'status-button',
    onOpen = undefined,
    button,
    children
  }: {
    label: string
    class?: string
    onOpen?: () => void
    button: Snippet
    children: Snippet<[() => void]>
  } = $props()

  let _place = $state<{ right: number; bottom: number } | null>(null)
  let _button = $state<HTMLElement>()
  let _panel = $state<HTMLElement>()

  const close = (): void => {
    _place = null
  }

  function toggle(): void {
    if (_place) return close()
    const box = _button!.getBoundingClientRect()
    _place = {
      right: Math.max(8, window.innerWidth - box.right),
      bottom: window.innerHeight - box.top + 4
    }
    onOpen?.()
  }

  function onPointerDown({ target }: PointerEvent): void {
    if (!_place || !(target instanceof Node)) return
    if (!_panel?.contains(target) && !_button?.contains(target)) close()
  }

  function onKeydown(event: KeyboardEvent): void {
    if (!_place || event.key !== 'Escape') return
    event.preventDefault()
    close()
    _button?.focus()
  }
</script>

<svelte:window onpointerdowncapture={onPointerDown} onkeydowncapture={onKeydown} onresize={close} />

<button
  bind:this={_button}
  type="button"
  class={className}
  title={label}
  aria-label={label}
  aria-haspopup="dialog"
  aria-expanded={_place !== null}
  onclick={toggle}
>
  {@render button()}
</button>

{#if _place}
  <div
    bind:this={_panel}
    class="panel"
    role="dialog"
    aria-label={label}
    style:right="{_place.right}px"
    style:bottom="{_place.bottom}px"
  >
    {@render children(close)}
  </div>
{/if}

<style>
  .panel {
    position: fixed;
    z-index: 60;
    min-width: 140px;
    max-width: min(340px, calc(100vw - 16px));
    max-height: 50vh;
    overflow-y: auto;
    padding: 4px;
    border: 1px solid var(--line);
    border-radius: 8px;
    background: var(--color-base-100);
    color: var(--color-base-content);
    box-shadow: 0 8px 24px rgb(0 0 0 / 0.18);
    font-size: 12px;
    text-align: left;
  }
</style>
