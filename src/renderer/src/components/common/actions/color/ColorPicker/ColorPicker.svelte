<script lang="ts">
  import { _ } from 'svelte-i18n'
  import { HIGHLIGHT_COLORS, STANDARD_COLORS, THEME_BASE, THEME_SHADES } from './colors'
  import MoreColors from './MoreColors.svelte'
  import {
    NO_COLOR,
    colorActions,
    colorStore,
    lastColor,
    type ColorMode
  } from './stores/color.store'

  let {
    __mode = undefined,
    __onSelect = () => {},
    __closeContextMenu = () => {}
  }: {
    /** The button this belongs to. Others only add to the recent colors. */
    __mode?: ColorMode
    /** Called with a color, or `transparent` for none. */
    __onSelect?: (color: string) => void
    __closeContextMenu?: () => void
  } = $props()

  type EyeDropper = { open: () => Promise<{ sRGBHex: string }> }
  const EyeDropper = (window as unknown as { EyeDropper?: new () => EyeDropper }).EyeDropper

  let _isMoreShown = $state(false)

  const _isText = $derived(__mode === 'text')
  const _current = $derived(__mode ? lastColor($colorStore, __mode) : '')
  const _recent = $derived($colorStore.history ?? [])

  function pick(color: string): void {
    __closeContextMenu()
    __onSelect(color)
    colorActions.setColor(__mode, color)
  }

  async function pickFromScreen(): Promise<void> {
    try {
      const { sRGBHex } = await new EyeDropper!().open()
      pick(sRGBHex.toUpperCase())
    } catch {
      // Escape was pressed.
    }
  }
</script>

{#snippet swatches(colors: string[], joined = false)}
  <div class="swatches" class:joined>
    {#each colors as color, i (i)}
      <button
        type="button"
        class:on={color === _current}
        style:background={color}
        title={color}
        aria-label={color}
        onclick={() => pick(color)}
      ></button>
    {/each}
  </div>
{/snippet}

<div class="menu-panel picker" data-role="color-picker">
  {#if _isMoreShown}
    <MoreColors
      color={_current || '#4874CB'}
      hasOpacity={!_isText}
      onPick={pick}
      onCancel={() => (_isMoreShown = false)}
    />
  {:else}
    <button type="button" class="menu-row none" onclick={() => pick(NO_COLOR)}>
      <span class="menu-icon" class:automatic={_isText} class:empty={!_isText}></span>
      <span class="menu-text">{$_(_isText ? 'Automatic' : 'No color')}</span>
    </button>

    {#if __mode === 'highlight'}
      <h3>{$_('Highlight colors')}</h3>
      {@render swatches(HIGHLIGHT_COLORS)}
    {/if}

    <h3>{$_('Theme colors')}</h3>
    {@render swatches(THEME_BASE)}
    <div class="shades">{@render swatches(THEME_SHADES.flat(), true)}</div>

    <h3>{$_('Standard colors')}</h3>
    {@render swatches(STANDARD_COLORS)}

    {#if _recent.length > 0}
      <h3>{$_('Recent colors')}</h3>
      {@render swatches(_recent)}
    {/if}

    <div class="menu-line"></div>
    <button type="button" class="menu-row" onclick={() => (_isMoreShown = true)}>
      <span class="menu-icon"><i class="ph-light ph-palette"></i></span>
      <span class="menu-text">{$_('More colors...')}</span>
    </button>
    {#if EyeDropper}
      <button type="button" class="menu-row" onclick={pickFromScreen}>
        <span class="menu-icon"><i class="ph-light ph-eyedropper"></i></span>
        <span class="menu-text">{$_('Eyedropper')}</span>
      </button>
    {/if}
  {/if}
</div>

<style>
  .picker {
    width: 246px;
    padding: 8px 10px;
  }
  h3 {
    margin: 8px 0 5px;
    font-size: 11.5px;
    font-weight: 400;
    opacity: 0.65;
  }
  .swatches {
    display: grid;
    grid-template-columns: repeat(10, 18px);
    gap: 5px;
    justify-content: space-between;
  }
  .shades {
    margin-top: 6px;
  }
  /* The shades of a color touch each other, as one column. */
  .joined {
    row-gap: 0;
  }
  .swatches button {
    width: 18px;
    height: 18px;
    padding: 0;
    border: 0;
    border-radius: 2px;
    box-shadow: inset 0 0 0 1px rgb(0 0 0 / 0.14);
  }
  .joined button {
    border-radius: 0;
  }
  .swatches button:hover,
  .swatches button:focus-visible,
  .swatches .on {
    position: relative;
    outline: 2px solid var(--color-primary);
    outline-offset: 1px;
  }
  .picker > .menu-row {
    width: calc(100% + 8px);
    margin: 0 -4px;
    padding: 3px 4px;
  }
  .picker > .menu-line {
    margin: 8px 0 4px;
  }
  .none .menu-icon {
    box-sizing: border-box;
    border: 1px solid var(--rb-line);
    border-radius: 2px;
  }
  .automatic {
    background: #000;
  }
  .empty {
    background: linear-gradient(to top right, #fff 46%, #e03131 46% 54%, #fff 54%);
  }
</style>
