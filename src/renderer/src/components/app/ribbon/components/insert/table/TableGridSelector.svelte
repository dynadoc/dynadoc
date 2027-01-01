<script lang="ts">
  /** "Insert Table": a table as large as the squares under the mouse. */
  import { _ } from 'svelte-i18n'
  import {
    activeTable,
    openTableDialog,
    toggleMode
  } from '../../../../../common/actions/formatting/table/tableActions'
  import type { TableDialogView } from '../../../../../../stores/tableDialog.store'

  let {
    __onSelection = () => {},
    __maxRows = 10,
    __maxCols = 10,
    __closeContextMenu = () => {}
  }: {
    __onSelection?: (rows: number, cols: number, hasHeader: boolean) => void
    __maxRows?: number
    __maxCols?: number
    __closeContextMenu?: () => void
  } = $props()

  let _rows = $state(0)
  let _columns = $state(0)
  const isInTable = !!activeTable()

  function insert(): void {
    __closeContextMenu()
    __onSelection(_rows, _columns, false)
  }
  function open(view: TableDialogView): void {
    __closeContextMenu()
    openTableDialog(view)
  }

  /** The arrows go from square to square. */
  function onKeydown(event: KeyboardEvent): void {
    const [dx, dy] =
      { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] }[event.key] ??
      []
    if (dx === undefined) return
    event.preventDefault()
    _columns = Math.min(__maxCols, Math.max(1, _columns + dx))
    _rows = Math.min(__maxRows, Math.max(1, _rows + dy))
    const squares = (event.currentTarget as HTMLElement).children
    ;(squares[(_rows - 1) * __maxCols + _columns - 1] as HTMLElement).focus()
  }
</script>

<div class="menu-panel menu" data-role="table-grid">
  <div class="title">
    {#if _rows}{_columns} × {_rows} {$_('Table')}{:else}{$_('Insert Table')}{/if}
  </div>
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div
    class="squares"
    style:--columns={__maxCols}
    onmouseleave={() => ([_rows, _columns] = [0, 0])}
    onkeydown={onKeydown}
  >
    {#each { length: __maxRows * __maxCols }, i (i)}
      {@const row = Math.floor(i / __maxCols) + 1}
      {@const column = (i % __maxCols) + 1}
      <button
        type="button"
        class:on={row <= _rows && column <= _columns}
        tabindex={i ? -1 : 0}
        aria-label={`${column} × ${row}`}
        onmouseenter={() => ([_rows, _columns] = [row, column])}
        onfocus={() => ([_rows, _columns] = [row, column])}
        onclick={insert}
      ></button>
    {/each}
  </div>
  <button type="button" class="line" onclick={() => open('insert')}>
    <i class="ph-light ph-grid-nine"></i>{$_('More Rows and Columns...')}
  </button>
  <hr />
  <button
    type="button"
    class="line"
    onclick={() => {
      __closeContextMenu()
      toggleMode('draw')
    }}
  >
    <i class="ph-light ph-pencil-simple-line"></i>{$_('Draw Table')}
  </button>
  <button type="button" class="line" disabled={isInTable} onclick={() => open('toTable')}>
    <i class="ph-light ph-table"></i>{$_('Convert Text to Table')}...
  </button>
  <button type="button" class="line" disabled={!isInTable} onclick={() => open('toText')}>
    <i class="ph-light ph-text-t"></i>{$_('Convert Table to Text')}...
  </button>
</div>

<style>
  .menu {
    padding: 6px;
  }
  .title {
    padding: 2px 4px 6px;
    color: var(--muted);
    font-size: 12px;
  }
  .squares {
    display: grid;
    grid-template-columns: repeat(var(--columns), 18px);
    justify-content: center;
    padding-bottom: 6px;
  }
  /* The gap is part of the square, so the mouse never leaves them. */
  .squares button {
    display: grid;
    padding: 1px;
    height: 18px;
    border: 0;
    outline: none;
    background: none;
  }
  .squares button::before {
    content: '';
    border: 1px solid color-mix(in srgb, var(--color-base-content) 35%, transparent);
    border-radius: 1px;
  }
  .squares .on::before {
    border-color: var(--color-primary);
    background: color-mix(in srgb, var(--color-primary) 28%, transparent);
  }
  .line {
    display: flex;
    gap: 9px;
    align-items: center;
    width: 100%;
    height: 28px;
    padding: 0 8px 0 5px;
    border: 0;
    border-radius: 4px;
    background: none;
    color: inherit;
    font: inherit;
    white-space: nowrap;
  }
  .line:hover:enabled {
    background: var(--rb-hover);
  }
  .line:disabled {
    opacity: 0.4;
  }
  .line i {
    font-size: 16px;
  }
  hr {
    height: 1px;
    margin: 4px 0;
    border: 0;
    background: var(--rb-line);
  }
</style>
