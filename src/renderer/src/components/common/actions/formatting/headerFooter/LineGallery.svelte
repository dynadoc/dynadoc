<script lang="ts">
  /** The line between a header or footer and the text. */
  import { _ } from 'svelte-i18n'
  import { drawLine } from '../../../../../extensions/tiptap/CustomPaginationExtension/edgeDrawing'
  import type { EdgeLine } from '../../../../../extensions/tiptap/CustomPaginationExtension/headersFooters'
  import { changePart, edgeContext, foundPart } from './headerFooterActions'

  let { __closeContextMenu = () => {} }: { __closeContextMenu?: () => void } = $props()

  const LINES: [string, EdgeLine][] = [
    ['Thin line', { style: 'solid', width: 1 }],
    ['Medium line', { style: 'solid', width: 2 }],
    ['Thick line', { style: 'solid', width: 4 }],
    ['Dotted line', { style: 'dotted', width: 1.5 }],
    ['Dashed line', { style: 'dashed', width: 1 }],
    ['Double line', { style: 'double', width: 1 }],
    ['Thick and thin line', { style: 'thick-thin', width: 1.5 }],
    ['Thin and thick line', { style: 'thin-thick', width: 1.5 }]
  ]
  const context = edgeContext()
  const now = context && foundPart(context).part?.line
  const isNow = (line: EdgeLine): boolean => now?.style === line.style && now.width === line.width

  function pick(line: EdgeLine | undefined): void {
    __closeContextMenu()
    changePart({ line: line && { ...line, color: now?.color } })
  }
  const sample = (node: HTMLElement, line: EdgeLine): void => node.replaceChildren(drawLine(line))
</script>

<div class="menu-panel gallery" data-role="edge-line-gallery" role="listbox" tabindex="-1">
  <button type="button" role="option" aria-selected={!now} onclick={() => pick(undefined)}>
    {$_('No line')}
  </button>
  {#each LINES as [name, line] (name)}
    <button
      type="button"
      role="option"
      aria-selected={isNow(line)}
      title={$_(name)}
      aria-label={$_(name)}
      onclick={() => pick(line)}
    >
      <span use:sample={line}></span>
    </button>
  {/each}
  <label>
    {$_('Color')}
    <input
      type="color"
      disabled={!now}
      value={now?.color ?? '#000000'}
      onchange={(event) => {
        const color = event.currentTarget.value
        __closeContextMenu()
        if (now) changePart({ line: { ...now, color } })
      }}
    />
  </label>
</div>

<style>
  .gallery {
    display: grid;
    gap: 2px;
    width: 180px;
    padding: 4px;
    outline: none;
  }
  button {
    height: 26px;
    margin: 0;
    padding: 0 10px;
    border: 1px solid transparent;
    border-radius: 4px;
    background: none;
    color: inherit;
    font: inherit;
    font-size: 12px;
    text-align: start;
  }
  button:hover,
  button:focus-visible {
    outline: none;
    background: var(--rb-hover);
  }
  button[aria-selected='true'] {
    border-color: var(--color-primary);
    background: var(--rb-press);
  }
  button span {
    display: block;
  }
  label {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 4px 10px;
    border-top: 1px solid var(--rb-line);
    font-size: 12px;
  }
  label:has(:disabled) {
    opacity: 0.5;
  }
  input {
    width: 30px;
    height: 20px;
    padding: 0;
    border: 0;
    background: none;
  }
</style>
