<script lang="ts">
  /** "Insert": how many rows or columns, and where. */
  import { _ } from 'svelte-i18n'
  import {
    insertColumns,
    insertRows
  } from '../../../../../extensions/tiptap/CustomTableExtension/tableCommands'
  import { fluentUIcons } from '../../../icons/Icons'
  import { onTable, openTableDialog } from './tableActions'

  let { __closeContextMenu = () => {} }: { __closeContextMenu?: () => void } = $props()

  const CHOICES = [
    ['Rows Above', fluentUIcons.fluentUIconTableInsertRowBefore, insertRows, 'before'],
    ['Rows Below', fluentUIcons.fluentUIconTableInsertRowAfter, insertRows, 'after'],
    ['Columns Left', fluentUIcons.fluentUIconTableInsertColumnLeft, insertColumns, 'before'],
    ['Columns Right', fluentUIcons.fluentUIconTableInsertColumnRight, insertColumns, 'after']
  ] as const
  let _counts = $state([1, 1, 1, 1])

  function insert(index: number): void {
    const [, , command, side] = CHOICES[index]
    const count = Math.min(50, Math.max(1, Math.round(_counts[index]) || 1))
    __closeContextMenu()
    onTable(command(side, count))
  }
</script>

<div class="menu-panel menu">
  {#each CHOICES as [label, icon], i (label)}
    <div class="line">
      <button type="button" onclick={() => insert(i)}>
        <!-- eslint-disable-next-line svelte/no-at-html-tags -- an icon of the app -->
        <span class="icon">{@html icon}</span>{$_(label)}
      </button>
      <input
        type="number"
        min="1"
        max="50"
        aria-label={`${$_('Number')}: ${$_(label)}`}
        bind:value={_counts[i]}
        onkeydown={(event) => event.key === 'Enter' && insert(i)}
      />
    </div>
  {/each}
  <div class="line">
    <button
      type="button"
      onclick={() => {
        __closeContextMenu()
        openTableDialog('insertCells')
      }}
    >
      <span class="icon"><i class="ph-light ph-selection-plus"></i></span>{$_('Insert Cells...')}
    </button>
  </div>
</div>

<style>
  .menu {
    padding: 4px;
  }
  .line {
    display: flex;
    gap: 6px;
    align-items: center;
    padding-right: 6px;
    border-radius: 4px;
  }
  .line:hover {
    background: var(--rb-hover);
  }
  button {
    display: flex;
    flex: 1;
    gap: 10px;
    align-items: center;
    height: 30px;
    padding: 0 10px 0 8px;
    border: 0;
    background: none;
    color: inherit;
    font: inherit;
    white-space: nowrap;
  }
  .icon {
    display: grid;
    place-items: center;
    width: 18px;
    height: 18px;
    font-size: 16px;
  }
  input {
    box-sizing: border-box;
    width: 48px;
    height: 22px;
    padding: 0 2px 0 6px;
    border: 1px solid var(--rb-line);
    border-radius: 4px;
    background: var(--color-base-100);
    color: inherit;
    font: inherit;
  }
</style>
