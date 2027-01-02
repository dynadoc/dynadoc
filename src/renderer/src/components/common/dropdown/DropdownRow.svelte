<script lang="ts">
  import { _ } from 'svelte-i18n'
  import { besideRow, hoverDelay, shortcutText } from '../contextMenu/submenu'
  import DropdownRow from './DropdownRow.svelte'
  import type { DropdownItem } from './types'

  let {
    item,
    hasIcons = true,
    tick = 0,
    onSelection
  }: {
    item: DropdownItem
    /** Leaves room for an icon, so that the names stay in line. */
    hasIcons?: boolean
    /** Changes with the selection: what is possible depends on it. */
    tick?: number
    onSelection?: () => void
  } = $props()

  let _row = $state<HTMLElement>()
  let _isOpen = $state(false)

  const _isDisabled = $derived.by(() => {
    void tick
    return typeof item.__disabled === 'function' ? item.__disabled() : (item.__disabled ?? false)
  })
  const _isActive = $derived.by(() => {
    void tick
    return typeof item.__active === 'function' ? item.__active() : Boolean(item.__active)
  })
  const hover = hoverDelay((isOpen) => (_isOpen = isOpen && !_isDisabled))
  const text = (value?: string): string => (!value ? '' : value.includes('<') ? value : $_(value))
  const _hint = $derived(
    _isDisabled ? $_(item.__tooltip || 'Select text to enable') : text(item.__detail)
  )
</script>

{#if item.__type === 'separator'}
  <div class="menu-line"></div>
{:else if item.__type === 'header'}
  <div class="menu-head">{text(item.__label)}</div>
{:else}
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div
    bind:this={_row}
    onmouseenter={item.__children ? hover.enter : undefined}
    onmouseleave={item.__children ? hover.leave : undefined}
  >
    <button
      type="button"
      class="menu-row"
      class:is-open={_isOpen}
      class:is-active={_isActive}
      disabled={_isDisabled}
      title={_hint}
      onclick={() => {
        if (item.__children) {
          _isOpen = !_isOpen
          return
        }
        // A command that fails must not leave the menu open.
        try {
          item.__onClick?.()
        } finally {
          onSelection?.()
        }
      }}
    >
      {#if hasIcons}<span class="menu-icon">{@html item.__icon ?? ''}</span>{/if}
      <span class="menu-text">
        {@html text(item.__label)}
        {#if item.__description}<small>{text(item.__description)}</small>{/if}
      </span>
      {#if item.__keybinding}
        <span class="menu-keys">{shortcutText(item.__keybinding)}</span>
      {/if}
      {#if item.__children}<i class="ph-bold ph-caret-right"></i>{/if}
    </button>
    {#if item.__children && _isOpen && _row}
      {@const childIcons = item.__children.some((child) => child.__icon)}
      <div class="menu-panel menu-list submenu" use:besideRow={_row}>
        {#each item.__children as child}
          <DropdownRow item={child} hasIcons={childIcons} {tick} {onSelection} />
        {/each}
      </div>
    {/if}
  </div>
{/if}
