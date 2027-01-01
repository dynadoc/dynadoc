<script lang="ts">
  import type { ComponentType, SvelteComponent } from 'svelte'
  import ContextMenu from '../contextMenu/ContextMenu.svelte'
  import GenericDropdown from '../dropdown/GenericDropdown.svelte'
  import {
    colorStore,
    lastColor,
    type ColorMode
  } from '../actions/color/ColorPicker/stores/color.store'
  import type { GenericFormattingProps } from '../actions/formatting'
  import Layout from './layout'
  import { isLong, toolSize } from './toolSize'

  let {
    __label = '',
    __description = '',
    __icon = '',
    __class = '',
    __direction = Layout.DIRECTION.HORIZONTAL,
    __data = [],
    __selectDataProps = {},
    __colorMode = undefined,
    __disabled = false,
    __onClick = undefined
  }: {
    __label?: string
    __description?: string
    __icon?: string
    __class?: string
    __direction?: any
    __data?: GenericFormattingProps[] | ComponentType<SvelteComponent>
    __contextMenudata?: ComponentType<SvelteComponent> | null
    __selectDataProps?: Record<string, any>
    /** Shows the color a click on the icon gives. */
    __colorMode?: ColorMode
    __disabled?: boolean
    __isActive?: boolean
    /** What the icon does. Without it, the icon opens the menu too. */
    __onClick?: (event: MouseEvent) => void
  } = $props()

  const _size = toolSize()
  const _menu = $derived(typeof __data === 'function' ? __data : GenericDropdown)
  const _bar = $derived(__colorMode ? lastColor($colorStore, __colorMode) : null)
  // Without a name there is nothing to put under a large icon.
  const _drawnSize = $derived(_size === 'large' && !__label ? 'small' : _size)
</script>

{#snippet icon()}
  <span class="rb-icon">
    {@html __icon}
    {#if _bar}<span class="rb-bar" style:background={_bar}></span>{/if}
  </span>
{/snippet}

{#snippet more()}
  <button type="button" class="rb-more" title={__description} aria-label={__description}>
    {#if _drawnSize === 'large'}<span class="rb-label" class:is-long={isLong(__label)}>
        {@html __label}
      </span>{/if}
    <i class="ph-bold ph-caret-down"></i>
  </button>
{/snippet}

<div
  class="rb-tool rb-split rb-{_drawnSize} {__class}"
  class:is-disabled={__disabled}
  data-direction={__direction}
>
  {#if __onClick}
    <button type="button" class="rb-main" title={__description} onclick={__onClick}>
      {@render icon()}
      {#if _drawnSize === 'row'}<span class="rb-label">{@html __label}</span>{/if}
    </button>
    <ContextMenu __component={_menu} __props={__selectDataProps}>{@render more()}</ContextMenu>
  {:else}
    <ContextMenu __component={_menu} __props={__selectDataProps}>
      <span class="rb-whole rb-whole-{_drawnSize}">
        <button type="button" class="rb-main" title={__description}>
          {@render icon()}
          {#if _drawnSize === 'row'}<span class="rb-label">{@html __label}</span>{/if}
        </button>
        {@render more()}
      </span>
    </ContextMenu>
  {/if}
</div>

<style>
  .rb-whole {
    display: flex;
  }
  .rb-whole-large {
    flex-direction: column;
  }
</style>
