<script module lang="ts">
  export type PopMenuItem = {
    icon: string
    color?: string
    label: string
    hint?: string
    isDanger?: boolean
    /** A line above it. */
    isFirst?: boolean
    run: () => unknown
  }
</script>

<!-- A short menu at a point of the screen, or a sheet at the bottom of a phone. -->
<script lang="ts">
  import { onMount } from 'svelte'
  import { viewport } from '../../../stores/viewport.store'
  import MobileSheet from '../mobile/MobileSheet.svelte'

  let {
    title,
    items,
    x,
    y,
    onClose
  }: { title: string; items: PopMenuItem[]; x: number; y: number; onClose: () => void } = $props()

  let menu = $state<HTMLElement>()
  let place = $state({ left: 0, top: 0 })

  onMount(() => {
    if (!menu) return
    const before = document.activeElement as HTMLElement | null
    const { offsetWidth: width, offsetHeight: height } = menu
    place = {
      left: Math.max(8, Math.min(x, window.innerWidth - width - 8)),
      top: y + height + 8 > window.innerHeight ? Math.max(8, y - height) : y
    }
    menu.querySelector('button')?.focus({ preventScroll: true })
    return () => before?.isConnected && !document.querySelector('.fd-card') && before.focus()
  })

  /** Out of a drawer or a dialog, which would cut the menu. */
  function toBody(node: HTMLElement): { destroy: () => void } {
    document.body.append(node)
    return { destroy: () => node.remove() }
  }

  function choose(item: PopMenuItem): void {
    onClose()
    void item.run()
  }

  function onkeydown(event: KeyboardEvent): void {
    const buttons = [...(menu?.querySelectorAll('button') ?? [])]
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement)
    const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: buttons.length - 1 }[event.key]
    if (to !== undefined) buttons.at(to % buttons.length)?.focus()
    else if (event.key === 'Escape' || event.key === 'Tab') onClose()
    else return
    event.preventDefault()
    event.stopPropagation()
  }
</script>

{#snippet rows()}
  {#each items as item (item.label)}
    {#if item.isFirst}<hr />{/if}
    <button
      type="button"
      role="menuitem"
      class:is-danger={item.isDanger}
      onclick={() => choose(item)}
    >
      <i aria-hidden="true" class="ph-light {item.icon}" style:color={item.color}></i>
      <span>{item.label}</span>
      {#if item.hint}<kbd>{item.hint}</kbd>{/if}
    </button>
  {/each}
{/snippet}

<div class="pm-root" use:toBody>
  {#if $viewport.isMobile}
    <MobileSheet {title} {onClose}>
      <div class="pm-sheet" role="menu">{@render rows()}</div>
    </MobileSheet>
  {:else}
    <div
      class="pm-back"
      role="presentation"
      onmousedown={onClose}
      oncontextmenu={(event) => {
        event.preventDefault()
        onClose()
      }}
    ></div>
    <div
      bind:this={menu}
      class="pm-menu"
      role="menu"
      tabindex="-1"
      aria-label={title}
      style:left="{place.left}px"
      style:top="{place.top}px"
      {onkeydown}
    >
      {@render rows()}
    </div>
  {/if}
</div>

<style>
  .pm-back {
    position: fixed;
    inset: 0;
    z-index: 1195;
    -webkit-app-region: no-drag;
  }
  .pm-menu {
    position: fixed;
    z-index: 1196;
    min-width: 232px;
    max-width: 340px;
    max-height: calc(100vh - 16px);
    overflow-y: auto;
    padding: 5px;
    border: 1px solid var(--theme-border-subtle);
    border-radius: 9px;
    background: var(--theme-popover-bg);
    box-shadow: var(--theme-popover-shadow);
    color: var(--theme-text-1);
    -webkit-app-region: no-drag;
  }
  button {
    display: flex;
    gap: 10px;
    align-items: center;
    width: 100%;
    min-height: 32px;
    padding: 0 10px;
    border: 0;
    border-radius: 6px;
    outline: none;
    background: none;
    color: inherit;
    font-size: 13px;
    text-align: left;
    cursor: pointer;
  }
  button:hover,
  button:focus-visible {
    background: color-mix(in srgb, currentcolor 9%, transparent);
  }
  button > i {
    flex: none;
    width: 18px;
    font-size: 17px;
    text-align: center;
  }
  button > span {
    flex: 1;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  kbd {
    flex: none;
    font: inherit;
    font-size: 11px;
    opacity: 0.55;
  }
  .is-danger {
    color: #d13b30;
  }
  hr {
    margin: 5px 6px;
    border: 0;
    border-top: 1px solid var(--theme-border-subtle);
  }
  .pm-sheet button {
    gap: 14px;
    min-height: 48px;
    font-size: 15px;
  }
  .pm-sheet button > i {
    width: 22px;
    font-size: 21px;
  }
  .pm-sheet kbd {
    display: none;
  }
</style>
