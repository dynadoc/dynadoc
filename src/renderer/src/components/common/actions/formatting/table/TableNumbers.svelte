<script lang="ts">
  /** "Insert Table" and "Split Cells": how many columns and rows. */
  import { _ } from 'svelte-i18n'
  import { splitCells } from '../../../../../extensions/tiptap/CustomTableExtension/tableCommands'
  import OptionsDialog from '../../../modal/OptionsDialog.svelte'
  import DialogButtons from './DialogButtons.svelte'
  import { activeEditor, onTable, tableStatus } from './tableActions'

  let { view, onClose }: { view: 'insert' | 'split'; onClose: () => void } = $props()

  // Not derived: closing empties the view before the action runs.
  // svelte-ignore state_referenced_locally
  const isSplit = view === 'split'
  const canMerge = !!tableStatus()?.canMerge
  // svelte-ignore state_referenced_locally
  let _columns = $state(isSplit ? 2 : 5)
  // svelte-ignore state_referenced_locally
  let _rows = $state(isSplit ? 1 : 2)
  let _isMerged = $state(canMerge)

  const most = $derived(isSplit ? 20 : 500)
  const within = (value: number, max: number): number =>
    Math.min(max, Math.max(1, Math.round(value) || 1))

  function apply(): void {
    const [columns, rows] = [within(_columns, 63), within(_rows, most)]
    onClose()
    if (isSplit) onTable(splitCells(columns, rows, canMerge && _isMerged))
    else
      activeEditor()
        ?.chain()
        .focus()
        .insertTable({ rows, cols: columns, withHeaderRow: false })
        .run()
  }
</script>

<OptionsDialog
  title={$_(isSplit ? 'Split Cells' : 'Insert Table')}
  size="narrow"
  {onClose}
  onEnter={apply}
>
  <div class="ld-body ld-form">
    <label class="ld-field">
      <span>{$_('Number of columns')}</span>
      <input type="number" min="1" max="63" bind:value={_columns} />
    </label>
    <label class="ld-field">
      <span>{$_('Number of rows')}</span>
      <input type="number" min="1" max={most} bind:value={_rows} />
    </label>
    {#if isSplit}
      <label class="ld-choice">
        <input type="checkbox" disabled={!canMerge} bind:checked={_isMerged} />
        {$_('Merge cells before split')}
      </label>
    {/if}
  </div>
  <DialogButtons onApply={apply} {onClose} />
</OptionsDialog>

<style>
  .ld-field span {
    flex: 1;
  }
</style>
