<script lang="ts">
  import { onMount } from 'svelte'
  import { _ } from 'svelte-i18n'
  import {
    GenericFormatingEditorCommands,
    GenericFormattingComponentMap,
    TableLayoutFormattingMap
  } from '../../../../common/actions/formatting'
  import {
    activeEditor,
    PX_PER_INCH,
    setHeight,
    setVerticalAlign,
    setWidth,
    tableStatus,
    toggleGridlines,
    toggleMode
  } from '../../../../common/actions/formatting/table/tableActions'
  import Layout from '../../../../common/layout/layout'
  import RibbonGroup from '../RibbonGroup.svelte'
  import RibbonScroller from '../RibbonScroller.svelte'

  let { compact = false }: { compact?: boolean } = $props()

  type Tool = {
    component: typeof GenericFormattingComponentMap.FontPicker.component
    props: Record<string, unknown>
  }
  const of = (
    map: Record<string, { component: unknown; props: unknown }>,
    name: string,
    more = {}
  ): Tool => {
    const { component, props } = map[name]
    const own = typeof props === 'function' ? props({}) : props
    return { component, props: { ...own, ...more } } as Tool
  }
  const table = (name: string, more = {}): Tool => of(TableLayoutFormattingMap, name, more)
  const text = (name: string, layout: string = Layout.LAYOUT.ICON): Tool =>
    of(GenericFormattingComponentMap as never, name, { __layout: layout })

  let _status = $state.raw(tableStatus())
  let frame = 0
  // Once for all the changes before the page is drawn: the sizes are read from the page.
  const look = (): void => {
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(() => (_status = tableStatus() ?? _status))
  }
  onMount(() => {
    const editor = activeEditor()
    editor?.on('transaction', look)
    look()
    return () => {
      cancelAnimationFrame(frame)
      editor?.off('transaction', look)
    }
  })

  const isOn = (on?: boolean): Record<string, unknown> => ({ __class: on ? 'active' : '' })
  const rows = [
    ['top', 'Align Top'],
    ['middle', 'Align Middle'],
    ['bottom', 'Align Bottom']
  ] as const
  const columns = [
    ['left', 'Align Left', () => GenericFormatingEditorCommands.alignLeft()],
    ['center', 'Align Center', () => GenericFormatingEditorCommands.alignCenter()],
    ['right', 'Align Right', () => GenericFormatingEditorCommands.alignRight()]
  ] as const

  const size = (event: Event): number =>
    (Number((event.currentTarget as HTMLInputElement).value) || 0) * PX_PER_INCH
</script>

<RibbonScroller>
  <RibbonGroup
    stacked
    items={[
      table('TableProperties'),
      table('ViewGridlines', { __onClick: toggleGridlines, ...isOn(_status?.gridlines) })
    ]}
    {compact}
  />
  <RibbonGroup
    items={[
      table('DrawTable', {
        __onClick: () => toggleMode('draw'),
        ...isOn(_status?.mode === 'draw')
      }),
      table('Eraser', { __onClick: () => toggleMode('erase'), ...isOn(_status?.mode === 'erase') }),
      table('TableDeleteSelect'),
      table('TableInsertSelect')
    ]}
    {compact}
  />
  <RibbonGroup
    items={[
      table('MergeCells', {
        __label: _status?.canMerge || !_status?.canUnmerge ? 'Merge Cells' : 'Unmerge Cells',
        __disabled: !_status?.canMerge && !_status?.canUnmerge
      })
    ]}
    {compact}
  />
  <RibbonGroup stacked items={[table('SplitTable'), table('SplitCells')]} {compact} />
  <RibbonGroup items={[table('AutoFit')]} {compact} />
  <RibbonGroup>
    <div class="rb-fields" style="--rb-field-name: 40px">
      <label class="rb-field">
        <span>{$_('Height')}</span>
        <input
          type="number"
          step="0.05"
          min="0"
          value={_status?.row}
          onchange={(event) => setHeight(size(event))}
        />
        <span class="rb-unit">in</span>
      </label>
      <label class="rb-field">
        <span>{$_('Width')}</span>
        <input
          type="number"
          step="0.1"
          min="0.2"
          value={_status?.column}
          onchange={(event) => setWidth(size(event))}
        />
        <span class="rb-unit">in</span>
      </label>
    </div>
  </RibbonGroup>
  <RibbonGroup
    small
    items={[
      of(GenericFormattingComponentMap as never, 'FontPicker'),
      text('FontSizeDecrease'),
      text('FontSizeIncrease'),
      text('TextBold'),
      text('TextItalic'),
      of(GenericFormattingComponentMap as never, 'TextUnderline'),
      text('TextHighlight', Layout.LAYOUT.SELECT),
      text('TextColorSelect', Layout.LAYOUT.SELECT)
    ]}
    {compact}
  />
  <RibbonGroup items={[table('TextDirection')]} {compact}>
    <div class="align-grid">
      {#each rows as [row, rowName] (row)}
        {#each columns as [column, columnName, align] (column)}
          <button
            type="button"
            title={`${$_(rowName)}, ${$_(columnName)}`}
            aria-label={`${$_(rowName)}, ${$_(columnName)}`}
            onclick={() => {
              align()
              setVerticalAlign(row)
            }}
          >
            <i class="ph-light ph-text-align-{column} {row}"></i>
          </button>
        {/each}
      {/each}
    </div>
  </RibbonGroup>
  <RibbonGroup stacked items={[table('Formula'), table('FastCalculation')]} {compact} />
  <RibbonGroup
    stacked
    items={[
      table('TableSheet', { __disabled: !_status?.canBeSheet, ...isOn(_status?.isSheet) }),
      table('TableSheets', { __disabled: !_status?.canBeSheet })
    ]}
    {compact}
  />
  <RibbonGroup
    stacked
    items={[
      table('RepeatHeaderRows', { __disabled: !_status?.canRepeat, ...isOn(_status?.repeats) }),
      table('ConvertTableToText')
    ]}
    {compact}
  />
  <RibbonGroup items={[table('Sort'), table('TableSelect')]} {compact} />
</RibbonScroller>

<style>
  .align-grid {
    display: grid;
    grid-template-columns: repeat(3, 24px);
    grid-template-rows: repeat(3, 18px);
    margin: 0 5px;
  }
  .align-grid button {
    display: flex;
    justify-content: center;
    padding: 2px;
    border: 0;
    border-radius: 3px;
    background: none;
    font-size: 12px;
  }
  .align-grid button:hover {
    background: var(--rb-hover);
  }
  .align-grid .top {
    align-self: flex-start;
  }
  .align-grid .middle {
    align-self: center;
  }
  .align-grid .bottom {
    align-self: flex-end;
  }
</style>
