<script lang="ts">
  import { _ } from 'svelte-i18n'
  import { besideRow, hoverDelay, shortcutText } from '../submenu'
  import type { ContextMenuItem } from '../utils/utils'
  import ContextMenuRow from './ContextMenuRow.svelte'

  let { item, onSelection }: { item: ContextMenuItem; onSelection: () => void } = $props()

  let _row = $state<HTMLElement>()
  let _isOpen = $state(false)

  const hover = hoverDelay((isOpen) => (_isOpen = isOpen && !item.disabled))
  // One weight for all: the items were written with both.
  const _icon = $derived(item.icon?.replace('ph-bold', 'ph-light'))
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  bind:this={_row}
  onmouseenter={item.children ? hover.enter : undefined}
  onmouseleave={item.children ? hover.leave : undefined}
>
  <button
    type="button"
    class="menu-row"
    class:is-open={_isOpen}
    class:is-active={item.active}
    disabled={item.disabled}
    title={item.disabled && item.tooltip ? $_(item.tooltip) : undefined}
    onclick={() => {
      if (item.children) {
        _isOpen = !_isOpen
        return
      }
      item.action?.()
      onSelection()
    }}
  >
    <span class="menu-icon">
      <!-- Only icons of the app itself. -->
      <!-- eslint-disable-next-line svelte/no-at-html-tags -->
      {#if item.iconHtml}{@html item.iconHtml}{:else if _icon}<i class={_icon}></i>{/if}
    </span>
    <span class="menu-text">{$_(item.label)}</span>
    {#if item.shortcut}<span class="menu-keys">{shortcutText(item.shortcut)}</span>{/if}
    {#if item.children}<i class="ph-bold ph-caret-right"></i>{/if}
  </button>

  {#if item.children && _isOpen && _row}
    <div class="menu-panel menu-list submenu" use:besideRow={_row}>
      {#each item.children as child}
        <ContextMenuRow item={child} {onSelection} />
      {/each}
    </div>
  {/if}
</div>
