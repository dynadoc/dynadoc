<script lang="ts">
  /** "Delete Cells" and "Insert Cells": what the other cells do. */
  import { _ } from 'svelte-i18n'
  import {
    deleteCells,
    insertCells,
    type CellShift
  } from '../../../../../extensions/tiptap/CustomTableExtension/tableCommands'
  import OptionsDialog from '../../../modal/OptionsDialog.svelte'
  import DialogButtons from './DialogButtons.svelte'
  import { onTable } from './tableActions'

  let { view, onClose }: { view: 'deleteCells' | 'insertCells'; onClose: () => void } = $props()

  const DELETE: [CellShift, string][] = [
    ['left', 'Shift cells left'],
    ['up', 'Shift cells up'],
    ['row', 'Delete entire row'],
    ['column', 'Delete entire column']
  ]
  const INSERT: [CellShift, string][] = [
    ['right', 'Shift cells right'],
    ['down', 'Shift cells down'],
    ['row', 'Insert entire row'],
    ['column', 'Insert entire column']
  ]
  // Not derived: closing empties the view before the action runs.
  // svelte-ignore state_referenced_locally
  const isDelete = view === 'deleteCells'
  const choices = $derived(isDelete ? DELETE : INSERT)
  // svelte-ignore state_referenced_locally
  let _shift = $state<CellShift>(choices[0][0])

  function apply(): void {
    onClose()
    onTable(isDelete ? deleteCells(_shift) : insertCells(_shift))
  }
</script>

<OptionsDialog
  title={$_(isDelete ? 'Delete Cells' : 'Insert Cells')}
  size="narrow"
  step={view}
  {onClose}
  onEnter={apply}
>
  <div class="ld-body ld-form">
    {#each choices as [value, label] (value)}
      <label class="ld-choice">
        <input type="radio" name="table-cell-shift" {value} bind:group={_shift} />
        {$_(label)}
      </label>
    {/each}
  </div>
  <DialogButtons onApply={apply} {onClose} />
</OptionsDialog>
