<script lang="ts">
  import { _ as translate } from 'svelte-i18n'
  import RibbonGroup from '../RibbonGroup.svelte'
  import RibbonScroller from '../RibbonScroller.svelte'
  import Layout from '../../../../common/layout/layout'
  import {
    GenericFormatingEditorCommands,
    GenericFormattingComponentMap,
    TableLayoutFormattingMap
  } from '../../../../common/actions/formatting'

  let { compact = false } = $props()

  type RibbonItem = {
    id: string
    component: any
    props: Record<string, any>
  }

  type RibbonSection = {
    id: string
    items: RibbonItem[]
  }

  let _rowHeight = $state('0.17')
  let _colWidth = $state('2.96')

  const makeTableItem = (
    key: keyof typeof TableLayoutFormattingMap,
    overrides: Record<string, any> = {}
  ) => {
    const entry = TableLayoutFormattingMap[key]
    if (!entry) return null
    const baseProps = typeof entry.props === 'function' ? entry.props({}) : entry.props
    return {
      id: key.toString(),
      component: entry.component,
      props: { ...baseProps, ...overrides }
    }
  }

  const makeGenericItem = (
    key: keyof typeof GenericFormattingComponentMap,
    overrides: Record<string, any> = {}
  ) => {
    const entry = GenericFormattingComponentMap[key]
    if (!entry) return null
    const baseProps = typeof entry.props === 'function' ? entry.props({}) : entry.props
    return {
      id: key.toString(),
      component: entry.component,
      props: { ...baseProps, ...overrides }
    }
  }

  const applyTableAlign = (
    vertical: 'top' | 'middle' | 'bottom',
    horizontal: 'left' | 'center' | 'right'
  ) => {
    if (horizontal === 'left') GenericFormatingEditorCommands.alignLeft()
    if (horizontal === 'center') GenericFormatingEditorCommands.alignCenter()
    if (horizontal === 'right') GenericFormatingEditorCommands.alignRight()

    if (vertical === 'top') GenericFormatingEditorCommands.alignTop()
    if (vertical === 'middle') GenericFormatingEditorCommands.alignMiddle()
    if (vertical === 'bottom') GenericFormatingEditorCommands.alignBottom()
  }

  const sections: RibbonSection[] = [
    {
      id: 'table',
      items: [
        makeTableItem('TableProperties', { __layout: Layout.LAYOUT.ROW }),
        makeTableItem('ViewGridlines', { __layout: Layout.LAYOUT.ROW })
      ].filter(Boolean)
    },
    {
      id: 'draw',
      items: [
        makeTableItem('DrawTable', { __layout: Layout.LAYOUT.COLUMN }),
        makeTableItem('Eraser', { __layout: Layout.LAYOUT.COLUMN })
      ].filter(Boolean)
    },
    {
      id: 'rows-columns',
      items: [
        makeTableItem('TableDeleteSelect', { __class: 'editor-select' }),
        makeTableItem('TableInsertSelect', { __class: 'editor-select' })
      ].filter(Boolean)
    },
    {
      id: 'merge',
      items: [
        makeTableItem('MergeCells', { __class: 'editor-select' }),
        makeTableItem('SplitCells', { __layout: Layout.LAYOUT.COLUMN }),
        makeTableItem('SplitTable', { __class: 'editor-select' })
      ].filter(Boolean)
    },
    {
      id: 'cell-size',
      items: [makeTableItem('AutoFit', { __class: 'editor-select' })].filter(Boolean)
    },
    {
      id: 'font',
      items: [
        makeGenericItem('FontPicker'),
        makeGenericItem('FontSizeDecrease', { __layout: Layout.LAYOUT.ICON }),
        makeGenericItem('FontSizeIncrease', { __layout: Layout.LAYOUT.ICON }),
        makeGenericItem('TextBold', { __layout: Layout.LAYOUT.ICON }),
        makeGenericItem('TextItalic', { __layout: Layout.LAYOUT.ICON }),
        makeGenericItem('TextUnderline'),
        makeGenericItem('TextColorSelect', {
          __layout: Layout.LAYOUT.SELECT,
          __class: 'editor-select'
        })
      ].filter(Boolean)
    },
    {
      id: 'alignment',
      items: [makeTableItem('TextDirection', { __layout: Layout.LAYOUT.COLUMN })].filter(Boolean)
    },
    {
      id: 'data',
      items: [
        makeTableItem('Formula', { __layout: Layout.LAYOUT.ROW }),
        makeTableItem('FastCalculation', { __class: 'editor-select' }),
        makeTableItem('ConvertTableToText', { __layout: Layout.LAYOUT.ROW }),
        makeTableItem('RepeatHeaderRows', { __layout: Layout.LAYOUT.ROW }),
        makeTableItem('Sort', { __class: 'editor-select' }),
        makeTableItem('TableSelect', { __class: 'editor-select' })
      ].filter(Boolean)
    }
  ]

  const ROWS = [
    ['top', 'Align Top'],
    ['middle', 'Align Middle'],
    ['bottom', 'Align Bottom']
  ] as const
  const COLUMNS = [
    ['left', 'Align Left'],
    ['center', 'Align Center'],
    ['right', 'Align Right']
  ] as const
</script>

<RibbonScroller>
  {#each sections as section (section.id)}
    <RibbonGroup items={section.items} small={section.id === 'font'} {compact}>
      {#if section.id === 'cell-size'}
        <div class="rb-fields" style="--rb-field-name: 40px">
          <label class="rb-field">
            <span>{$translate('Height')}</span>
            <input
              type="number"
              step="0.01"
              bind:value={_rowHeight}
              on:change={() => GenericFormatingEditorCommands.setTableRowHeight(Number(_rowHeight))}
            />
            <span class="rb-unit">in</span>
          </label>
          <label class="rb-field">
            <span>{$translate('Width')}</span>
            <input
              type="number"
              step="0.01"
              bind:value={_colWidth}
              on:change={() =>
                GenericFormatingEditorCommands.setTableColumnWidth(Number(_colWidth))}
            />
            <span class="rb-unit">in</span>
          </label>
        </div>
      {:else if section.id === 'alignment'}
        <div class="align-grid">
          {#each ROWS as [row, rowName]}
            {#each COLUMNS as [column, columnName]}
              <button
                type="button"
                title={`${$translate(rowName)}, ${$translate(columnName)}`}
                aria-label={`${$translate(rowName)}, ${$translate(columnName)}`}
                on:click={() => applyTableAlign(row, column)}
              >
                <i class="ph-bold ph-text-align-{column} {row}"></i>
              </button>
            {/each}
          {/each}
        </div>
      {/if}
    </RibbonGroup>
  {/each}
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
    font-size: 11px;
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
