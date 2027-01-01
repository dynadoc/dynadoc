<script lang="ts">
  import { untrack } from 'svelte'
  import { _ } from 'svelte-i18n'
  import {
    selectedCells,
    setCellAttrs,
    setRowAttrs,
    setTableAttrs
  } from '../../../../../extensions/tiptap/CustomTableExtension/tableCommands'
  import { _$_tableDialog } from '../../../../../stores/tableDialog.store'
  import OptionsDialog from '../../../modal/OptionsDialog.svelte'
  import DialogButtons from './DialogButtons.svelte'
  import {
    activeEditor,
    activeTable,
    onTable,
    PX_PER_INCH,
    repeatHeader,
    setHeight,
    setVerticalAlign,
    setWidth,
    tableSizes
  } from './tableActions'
  import { CellSelection, TableMap } from '@tiptap/pm/tables'

  let { onClose }: { onClose: () => void } = $props()

  const TABS = ['Table', 'Row', 'Column', 'Cell', 'Alt Text']
  const ALIGN = [
    ['left', 'Left'],
    ['center', 'Center'],
    ['right', 'Right']
  ] as const
  const VERTICAL = [
    ['top', 'Top'],
    ['middle', 'Center'],
    ['bottom', 'Bottom']
  ] as const

  const inches = (pixels: number): number => Math.round((pixels / PX_PER_INCH) * 100) / 100
  // eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- the shape is right below
  const read = () => {
    const place = activeTable()!
    const { attrs } = place.table
    const row = place.table.child(place.rect.top).attrs
    const cell = selectedCells(place)[0].node.attrs
    const sizes = tableSizes()
    const padding = String(cell.padding || attrs.cellPadding || '1px 7px')
      .split(' ')
      .map((value) => inches(parseFloat(value)))
    const [top, right = top, bottom = top, left = right] = padding
    return {
      column: place.rect.left,
      row: place.rect.top,
      isWidthSet: (Number(attrs.tableWidth) || 100) < 100,
      width: inches(sizes?.width ?? 0),
      room: sizes?.room ?? 1,
      align: (attrs.tableAlign as string) || 'left',
      indent: inches(Number(attrs.tableIndent) || 0),
      altText: (attrs.altText as string) ?? '',
      isHeightSet: !!row.height,
      height: inches(sizes?.row ?? 0),
      isExact: row.heightRule === 'exact',
      repeats: !!row.repeatHeader,
      columnWidth: inches(sizes?.column ?? 0),
      vertical: (cell.verticalAlign as string) ?? 'top',
      noWrap: !!cell.noWrap,
      isPaddingOwn: !!cell.padding,
      padding: { top, right, bottom, left }
    }
  }

  let _tab = $state('Table')
  let _was = $state.raw(read())
  let _now = $state(untrack(() => read()))
  const isChanged = (name: keyof typeof _was): boolean =>
    JSON.stringify(_was[name]) !== JSON.stringify($state.snapshot(_now)[name])

  function save(): void {
    const now = $state.snapshot(_now)
    if (isChanged('isWidthSet') || (now.isWidthSet && isChanged('width'))) {
      const share = (now.width * PX_PER_INCH * 100) / now.room
      onTable(
        setTableAttrs({ tableWidth: now.isWidthSet ? Math.min(100, Math.max(1, share)) : 100 })
      )
    }
    if (isChanged('align') || isChanged('indent')) {
      const tableIndent = now.align === 'left' ? Math.round(now.indent * PX_PER_INCH) || null : null
      onTable(setTableAttrs({ tableAlign: now.align === 'left' ? null : now.align, tableIndent }))
    }
    if (isChanged('altText')) onTable(setTableAttrs({ altText: now.altText.trim() || null }))
    if (isChanged('columnWidth')) setWidth(now.columnWidth * PX_PER_INCH)
    if (isChanged('isHeightSet') || isChanged('height') || isChanged('isExact')) {
      setHeight(now.isHeightSet ? now.height * PX_PER_INCH : null, now.isExact)
    }
    if (isChanged('repeats')) {
      if (now.row === 0) repeatHeader()
      else onTable(setRowAttrs({ repeatHeader: now.repeats }))
    }
    if (isChanged('vertical')) setVerticalAlign(now.vertical as 'top' | 'middle' | 'bottom')
    if (isChanged('noWrap')) onTable(setCellAttrs({ noWrap: now.noWrap || null }))
    if (isChanged('padding') || isChanged('isPaddingOwn')) {
      const { top, right, bottom, left } = now.padding
      const padding = [top, right, bottom, left]
        .map((value) => `${Math.round(Math.max(0, value || 0) * PX_PER_INCH * 10) / 10}px`)
        .join(' ')
      if (now.isPaddingOwn) onTable(setCellAttrs({ padding }))
      else {
        onTable(setCellAttrs({ padding: null }))
        onTable(setTableAttrs({ cellPadding: padding }))
      }
    }
  }

  /** The next row or column, with what was set for this one. */
  function step(axis: 'row' | 'column', by: number): void {
    save()
    const editor = activeEditor()
    const place = activeTable()
    if (!editor || !place) return
    const { map, width, height } = TableMap.get(place.table)
    const turn = (value: number, count: number): number => (value + by + count) % count
    const x = axis === 'column' ? turn(place.rect.left, width) : 0
    const y = axis === 'row' ? turn(place.rect.top, height) : 0
    const cell = editor.state.doc.resolve(place.pos + 1 + map[y * width + x])
    const selection =
      axis === 'row' ? CellSelection.rowSelection(cell) : CellSelection.colSelection(cell)
    editor.view.dispatch(editor.state.tr.setSelection(selection))
    _was = read()
    _now = read()
  }

  function apply(): void {
    save()
    onClose()
  }
</script>

{#snippet picture(kind: string)}
  <span class="picture is-{kind}"><i></i></span>
{/snippet}

<OptionsDialog title={$_('Table Properties')} size="form" step={_tab} {onClose} onEnter={apply}>
  <div class="tabs" role="tablist">
    {#each TABS as tab (tab)}
      <button type="button" role="tab" aria-selected={_tab === tab} onclick={() => (_tab = tab)}>
        {$_(tab)}
      </button>
    {/each}
  </div>
  <div class="ld-body ld-form pane">
    {#if _tab === 'Table'}
      <b>{$_('Size')}</b>
      <div class="ld-field">
        <label class="ld-choice">
          <input type="checkbox" bind:checked={_now.isWidthSet} />
          {$_('Preferred width')}
        </label>
        <input
          type="number"
          step="0.1"
          min="0.2"
          aria-label={$_('Preferred width')}
          disabled={!_now.isWidthSet}
          bind:value={_now.width}
        /> in
      </div>
      <b>{$_('Alignment')}</b>
      <div class="pictures">
        {#each ALIGN as [value, label] (value)}
          <button
            type="button"
            aria-pressed={_now.align === value}
            onclick={() => (_now.align = value)}
          >
            {@render picture(value)}{$_(label)}
          </button>
        {/each}
        <label class="indent">
          {$_('Indent from left')}
          <span class="ld-field">
            <input
              type="number"
              step="0.1"
              min="0"
              disabled={_now.align !== 'left'}
              bind:value={_now.indent}
            /> in
          </span>
        </label>
      </div>
      <b>{$_('Cell margins')}</b>
      <div class="margins">
        {#each ['top', 'bottom', 'left', 'right'] as const as side (side)}
          <label class="ld-field">
            <span>{$_(side[0].toUpperCase() + side.slice(1))}</span>
            <input
              type="number"
              step="0.01"
              min="0"
              disabled={_now.isPaddingOwn}
              bind:value={_now.padding[side]}
            /> in
          </label>
        {/each}
      </div>
    {:else if _tab === 'Row'}
      <b>{$_('Row')} {_now.row + 1}</b>
      <div class="ld-field">
        <label class="ld-choice">
          <input type="checkbox" bind:checked={_now.isHeightSet} />
          {$_('Specify height')}
        </label>
        <input
          type="number"
          step="0.01"
          min="0.05"
          aria-label={$_('Specify height')}
          disabled={!_now.isHeightSet}
          bind:value={_now.height}
        /> in
      </div>
      <label class="ld-field">
        <span>{$_('Row height is')}</span>
        <select
          disabled={!_now.isHeightSet}
          value={_now.isExact ? 'exact' : 'least'}
          onchange={(event) => (_now.isExact = event.currentTarget.value === 'exact')}
        >
          <option value="least">{$_('The minimum')}</option>
          <option value="exact">{$_('Exactly')}</option>
        </select>
      </label>
      <b>{$_('Options')}</b>
      <label class="ld-choice">
        <input type="checkbox" disabled={_now.row > 0} bind:checked={_now.repeats} />
        {$_('Repeat as header row at the top of each page')}
      </label>
      <div class="ld-field">
        <button type="button" class="ld-button" onclick={() => step('row', -1)}>
          {$_('Previous Row')}
        </button>
        <button type="button" class="ld-button" onclick={() => step('row', 1)}>
          {$_('Next Row')}
        </button>
      </div>
    {:else if _tab === 'Column'}
      <b>{$_('Column')} {_now.column + 1}</b>
      <label class="ld-field">
        <span>{$_('Preferred width')}</span>
        <input type="number" step="0.1" min="0.2" bind:value={_now.columnWidth} /> in
      </label>
      <div class="ld-field">
        <button type="button" class="ld-button" onclick={() => step('column', -1)}>
          {$_('Previous Column')}
        </button>
        <button type="button" class="ld-button" onclick={() => step('column', 1)}>
          {$_('Next Column')}
        </button>
      </div>
    {:else if _tab === 'Cell'}
      <b>{$_('Vertical Alignment')}</b>
      <div class="pictures">
        {#each VERTICAL as [value, label] (value)}
          <button
            type="button"
            aria-pressed={_now.vertical === value}
            onclick={() => (_now.vertical = value)}
          >
            {@render picture(value)}{$_(label)}
          </button>
        {/each}
      </div>
      <b>{$_('Cell margins')}</b>
      <label class="ld-choice">
        <input
          type="checkbox"
          checked={!_now.isPaddingOwn}
          onchange={(event) => (_now.isPaddingOwn = !event.currentTarget.checked)}
        />
        {$_('Same as the whole table')}
      </label>
      <div class="margins">
        {#each ['top', 'bottom', 'left', 'right'] as const as side (side)}
          <label class="ld-field">
            <span>{$_(side[0].toUpperCase() + side.slice(1))}</span>
            <input
              type="number"
              step="0.01"
              min="0"
              disabled={!_now.isPaddingOwn}
              bind:value={_now.padding[side]}
            /> in
          </label>
        {/each}
      </div>
      <label class="ld-choice">
        <input
          type="checkbox"
          checked={!_now.noWrap}
          onchange={(event) => (_now.noWrap = !event.currentTarget.checked)}
        />
        {$_('Wrap text')}
      </label>
    {:else}
      <b>{$_('Description')}</b>
      <input class="alt" bind:value={_now.altText} aria-label={$_('Description')} />
      <small>{$_('For people who cannot see the table.')}</small>
    {/if}
  </div>
  <DialogButtons onApply={apply} {onClose}>
    {#if _tab === 'Table' || _tab === 'Cell'}
      <button
        type="button"
        class="ld-button"
        onclick={() => {
          save()
          _$_tableDialog.set('borders')
        }}
      >
        {$_('Borders and Shading')}...
      </button>
    {/if}
  </DialogButtons>
</OptionsDialog>

<style>
  .tabs {
    display: flex;
    gap: 18px;
    padding: 0 16px;
    border-bottom: 1px solid var(--rb-line);
  }
  .tabs button {
    padding: 6px 0;
    border: 0;
    border-bottom: 2px solid transparent;
    background: none;
    color: inherit;
    font: inherit;
  }
  .tabs button[aria-selected='true'] {
    border-color: var(--color-primary);
    color: var(--color-primary);
  }
  .pane {
    align-content: start;
    min-height: 252px;
  }
  .ld-field > span:first-child {
    min-width: 92px;
  }
  .pictures {
    display: flex;
    gap: 10px;
  }
  .pictures button {
    display: grid;
    gap: 4px;
    justify-items: center;
    padding: 0;
    border: 0;
    background: none;
    color: inherit;
    font: inherit;
  }
  .picture {
    display: grid;
    box-sizing: border-box;
    width: 56px;
    height: 46px;
    padding: 7px;
    border: 1px solid var(--rb-line);
    border-radius: 6px;
    background: linear-gradient(currentColor 1px, transparent 1px) 7px 29px / 40px 4px no-repeat;
  }
  .pictures button[aria-pressed='true'] .picture {
    border: 2px solid var(--color-primary);
    padding: 6px;
  }
  .picture i {
    width: 18px;
    height: 16px;
    border: 1.5px solid;
    background:
      linear-gradient(currentColor, currentColor) center / 1.5px 100% no-repeat,
      linear-gradient(currentColor, currentColor) center / 100% 1.5px no-repeat;
  }
  .picture.is-center i {
    justify-self: center;
  }
  .picture.is-right i {
    justify-self: end;
  }
  .picture:is(.is-top, .is-middle, .is-bottom) {
    background: none;
  }
  .picture:is(.is-top, .is-middle, .is-bottom) i {
    width: 100%;
    height: 8px;
    border-width: 1.5px 0;
    background: none;
  }
  .picture.is-middle i {
    align-self: center;
  }
  .picture.is-bottom i {
    align-self: end;
  }
  .indent .ld-field {
    gap: 6px;
  }
  .indent {
    display: grid;
    gap: 6px;
    align-content: start;
    margin-left: auto;
  }
  .margins {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px 16px;
  }
  .margins .ld-field > span:first-child {
    min-width: 0;
    flex: 1;
  }
  .alt {
    width: 100%;
  }
  small {
    color: var(--muted);
  }
</style>
