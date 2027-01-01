<script lang="ts">
  /** The shapes that a header or footer can have. */
  import { _ } from 'svelte-i18n'
  import { EDGE_SHAPES } from '../../../../../extensions/tiptap/CustomPaginationExtension/edgeShapes'
  import { addObject } from './headerFooterActions'

  let { __closeContextMenu = () => {} }: { __closeContextMenu?: () => void } = $props()

  function pick(id: string, isOpen?: boolean): void {
    __closeContextMenu()
    addObject({
      shape: id,
      width: isOpen ? 160 : 72,
      height: isOpen ? 12 : 48,
      stroke: '#1f6f68',
      strokeWidth: 1,
      fill: isOpen ? undefined : '#d5f2ee'
    })
  }
</script>

<div class="menu-panel gallery" data-role="edge-shape-gallery">
  <div class="menu-head">{$_('Shapes')}</div>
  <div class="tiles">
    {#each EDGE_SHAPES as { id, name, path, isOpen } (id)}
      <button type="button" title={$_(name)} aria-label={$_(name)} onclick={() => pick(id, isOpen)}>
        <svg width="28" height="20" viewBox="-1 -1 30 22"><path d={path(28, 20)} /></svg>
      </button>
    {/each}
  </div>
</div>

<style>
  .gallery {
    padding: 4px;
  }
  .tiles {
    display: grid;
    grid-template-columns: repeat(4, 42px);
    gap: 2px;
    padding: 2px 4px 4px;
  }
  button {
    display: grid;
    place-items: center;
    height: 34px;
    margin: 0;
    border: 1px solid transparent;
    border-radius: 4px;
    background: none;
    color: inherit;
  }
  button:hover,
  button:focus-visible {
    outline: none;
    background: var(--rb-hover);
  }
  /* The app gives every picture the size of its box. */
  svg {
    width: 28px !important;
    height: 20px !important;
  }
  path {
    fill: none;
    stroke: currentColor;
    stroke-width: 1.2;
    stroke-linejoin: round;
  }
</style>
