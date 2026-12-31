<script lang="ts">
  /** The dialog of the table tabs and menus that is open. */
  import { _$_tableDialog } from '../../../../../stores/tableDialog.store'
  import TableBorders from './TableBorders.svelte'
  import TableCellShift from './TableCellShift.svelte'
  import TableFormula from './TableFormula.svelte'
  import TableNumbers from './TableNumbers.svelte'
  import TableProperties from './TableProperties.svelte'
  import TableSheets from './TableSheets.svelte'
  import TableSort from './TableSort.svelte'
  import TableText from './TableText.svelte'

  const close = (): void => _$_tableDialog.set(null)
  const view = $derived($_$_tableDialog)
</script>

{#if view === 'properties'}
  <TableProperties onClose={close} />
{:else if view === 'borders'}
  <TableBorders onClose={close} />
{:else if view === 'insert' || view === 'split'}
  <TableNumbers {view} onClose={close} />
{:else if view === 'deleteCells' || view === 'insertCells'}
  <TableCellShift {view} onClose={close} />
{:else if view === 'sort'}
  <TableSort onClose={close} />
{:else if view === 'formula'}
  <TableFormula onClose={close} />
{:else if view === 'sheets'}
  <TableSheets onClose={close} />
{:else if view === 'toText' || view === 'toTable'}
  <TableText {view} onClose={close} />
{/if}
