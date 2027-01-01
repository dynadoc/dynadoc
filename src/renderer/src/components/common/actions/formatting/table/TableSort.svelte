<script lang="ts">
  import { _ } from 'svelte-i18n'
  import type { SortKey } from '../../../../../extensions/tiptap/CustomTableExtension/tableCommands'
  import OptionsDialog from '../../../modal/OptionsDialog.svelte'
  import DialogButtons from './DialogButtons.svelte'
  import { activeTable, sortTable } from './tableActions'
  import { TableMap } from '@tiptap/pm/tables'

  let { onClose }: { onClose: () => void } = $props()

  const place = activeTable()
  const map = place && TableMap.get(place.table)
  const names = Array.from({ length: map?.width ?? 0 }, (_x, i) =>
    place!.table.nodeAt(map!.map[i])!.textContent.trim().slice(0, 30)
  )
  let _hasHeader = $state(!!place?.table.attrs.headerRow)
  let _keys = $state<{ column: number; type: SortKey['type']; isDescending: boolean }[]>([
    { column: place?.rect.left ?? 0, type: 'text', isDescending: false },
    { column: -1, type: 'text', isDescending: false },
    { column: -1, type: 'text', isDescending: false }
  ])
  const nameOf = (i: number): string => (_hasHeader && names[i]) || `${$_('Column')} ${i + 1}`

  function apply(): void {
    const last = _keys.findIndex((key) => key.column < 0)
    onClose()
    sortTable($state.snapshot(_keys).slice(0, last < 0 ? undefined : last), _hasHeader)
  }
</script>

<OptionsDialog title={$_('Sort')} {onClose} onEnter={apply}>
  <div class="ld-body ld-form">
    {#each _keys as key, i (i)}
      {@const isOff = i > 0 && _keys[i - 1].column < 0}
      <b>{$_(i ? 'Then by' : 'Sort by')}</b>
      <div class="key">
        <select bind:value={key.column} disabled={isOff} aria-label={$_(i ? 'Then by' : 'Sort by')}>
          {#if i}<option value={-1}>{$_('(None)')}</option>{/if}
          {#each names.keys() as column (column)}
            <option value={column}>{nameOf(column)}</option>
          {/each}
        </select>
        <label class="ld-field">
          {$_('Type')}
          <select bind:value={key.type} disabled={isOff || key.column < 0}>
            <option value="text">{$_('Text')}</option>
            <option value="number">{$_('Number')}</option>
            <option value="date">{$_('Date')}</option>
          </select>
        </label>
        <label class="ld-choice">
          <input
            type="radio"
            name="table-sort-{i}"
            value={false}
            disabled={isOff || key.column < 0}
            bind:group={key.isDescending}
          />
          {$_('Ascending')}
        </label>
        <label class="ld-choice">
          <input
            type="radio"
            name="table-sort-{i}"
            value={true}
            disabled={isOff || key.column < 0}
            bind:group={key.isDescending}
          />
          {$_('Descending')}
        </label>
      </div>
    {/each}
    <b>{$_('My list has')}</b>
    <div class="key is-choice">
      <label class="ld-choice">
        <input type="radio" name="table-sort-header" value={true} bind:group={_hasHeader} />
        {$_('Header row')}
      </label>
      <label class="ld-choice">
        <input type="radio" name="table-sort-header" value={false} bind:group={_hasHeader} />
        {$_('No header row')}
      </label>
    </div>
  </div>
  <DialogButtons onApply={apply} {onClose} />
</OptionsDialog>

<style>
  .key {
    display: grid;
    grid-template-columns: 1fr auto auto auto;
    gap: 14px;
    align-items: center;
    margin-bottom: 4px;
  }
  .key.is-choice {
    grid-template-columns: auto 1fr;
  }
</style>
