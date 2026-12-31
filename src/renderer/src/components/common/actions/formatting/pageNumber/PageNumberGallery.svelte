<script lang="ts">
  /** The menu of "Page Number": where the number goes, and the ways to change or remove it. */
  import { _ } from 'svelte-i18n'
  import { _$_pageNumberDialog } from '../../../../../stores/pageNumbers.store'
  import DropdownRow from '../../../dropdown/DropdownRow.svelte'
  import type { DropdownItem } from '../../../dropdown/types'
  import {
    insertPageField,
    lookOf,
    pageNumberContext,
    placePageNumber,
    POSITIONS,
    removePageNumbers
  } from './pageNumberActions'
  import PageThumb from './PageThumb.svelte'

  let { __closeContextMenu = () => {} }: { __closeContextMenu?: () => void } = $props()

  const COLUMNS = 5
  const context = pageNumberContext()
  const looks = {
    header: context && lookOf(context, 'header'),
    footer: context && lookOf(context, 'footer')
  }
  const hasNumbers = !!context?.numbers.looks.length

  const rows: DropdownItem[] = [
    {
      __label: hasNumbers ? 'Format Page Numbers...' : 'Insert Page Number...',
      __icon: '<i class="ph-light ph-hash"></i>',
      __onClick: () =>
        context &&
        _$_pageNumberDialog.set({
          page: context.page,
          edge: looks.footer ? 'footer' : looks.header ? 'header' : null
        })
    },
    {
      __label: 'Current Position',
      __icon: '<i class="ph-light ph-cursor-text"></i>',
      __children: [
        { __label: 'Page Number', __onClick: () => insertPageField('page') },
        { __label: 'Number of Pages', __onClick: () => insertPageField('pages') }
      ]
    },
    {
      __label: 'Remove Page Numbers',
      __icon: '<i class="ph-light ph-trash"></i>',
      __disabled: !hasNumbers,
      __tooltip: 'This document has no page number',
      __onClick: () => context && removePageNumbers(context, 'document')
    }
  ]

  function moveFocus(event: KeyboardEvent): void {
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -COLUMNS, ArrowDown: COLUMNS }[event.key]
    if (!step) return
    const tiles = [...(event.currentTarget as HTMLElement).children] as HTMLElement[]
    const next = tiles[tiles.indexOf(document.activeElement as HTMLElement) + step]
    if (!next) return
    event.preventDefault()
    next.focus()
  }
</script>

<div class="menu-panel gallery" data-role="page-number-gallery">
  <div class="menu-head">{$_('Preset Styles')}</div>
  <!-- svelte-ignore a11y_interactive_supports_focus -->
  <div class="tiles" role="listbox" aria-label={$_('Page Number')} onkeydown={moveFocus}>
    {#each POSITIONS as { edge, align, name } (name)}
      {@const isActive = looks[edge]?.align === align}
      <button
        type="button"
        role="option"
        aria-selected={isActive}
        class:is-active={isActive}
        onclick={() => {
          __closeContextMenu()
          placePageNumber(edge, align)
        }}
      >
        <PageThumb {edge} {align} />
        {$_(name)}
      </button>
    {/each}
  </div>
  <div class="menu-line"></div>
  {#each rows as item (item.__label)}
    <DropdownRow {item} onSelection={__closeContextMenu} />
  {/each}
</div>

<style>
  .gallery {
    padding: 4px;
  }
  .tiles {
    display: grid;
    grid-template-columns: repeat(5, 92px);
    gap: 2px;
    padding: 2px 4px 4px;
  }
  button {
    display: flex;
    flex-direction: column;
    gap: 6px;
    align-items: center;
    margin: 0;
    padding: 8px 2px 6px;
    border: 1px solid transparent;
    border-radius: 4px;
    background: none;
    color: inherit;
    font: inherit;
    font-size: 11.5px;
    line-height: 1.2;
    text-align: center;
    cursor: default;
  }
  button:hover,
  button:focus-visible {
    outline: none;
    background: var(--rb-hover);
  }
  .is-active {
    border-color: var(--color-primary);
    background: var(--rb-press);
  }
</style>
