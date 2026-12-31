<script lang="ts">
  import { onMount } from 'svelte'
  import { _ } from 'svelte-i18n'
  import {
    GenericFormatingEditorCommands,
    GenericFormattingComponentMap,
    TableLayoutFormattingMap
  } from '../../../../common/actions/formatting'
  import {
    BORDER_STYLES,
    BORDER_WIDTHS
  } from '../../../../common/actions/formatting/table/borderChoices'
  import {
    activeEditor,
    clearStyle,
    drawDiagonal,
    pen,
    setPen,
    tableStatus,
    toggleMode
  } from '../../../../common/actions/formatting/table/tableActions'
  import Layout from '../../../../common/layout/layout'
  import RibbonGroup from '../RibbonGroup.svelte'
  import RibbonScroller from '../RibbonScroller.svelte'

  let { compact = false }: { compact?: boolean } = $props()

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const of = (map: Record<string, any>, name: string, more = {}): any => ({
    component: map[name].component,
    props: { ...map[name].props, ...more }
  })

  const PRESETS: [string, string][] = [
    ['plain', 'Table Grid'],
    ['none', 'No Lines'],
    ['lines-three', 'Three Lines'],
    ['lines-head', 'Header Line'],
    ['lines-rows', 'Lines Between Rows'],
    ['lines-inside', 'Inside Lines'],
    ['box', 'Thick Box'],
    ['mono', 'Gray'],
    ['blue', 'Blue'],
    ['teal', 'Teal'],
    ['green', 'Green'],
    ['orange', 'Orange'],
    ['red', 'Red'],
    ['purple', 'Purple'],
    ['mono-light', 'Gray, Light'],
    ['blue-light', 'Blue, Light'],
    ['teal-light', 'Teal, Light'],
    ['green-light', 'Green, Light'],
    ['orange-light', 'Orange, Light'],
    ['red-light', 'Red, Light'],
    ['purple-light', 'Purple, Light']
  ]
  const isColor = (id: string): boolean => !/^(plain|none|box|lines)/.test(id)

  const OPTIONS = [
    ['headerRow', 'First Row'],
    ['firstColumn', 'First Column'],
    ['totalRow', 'Last Row'],
    ['lastColumn', 'Last Column'],
    ['bandedRows', 'Banded Rows'],
    ['bandedColumns', 'Banded Columns']
  ]

  // What is ticked is what the table at the cursor has.
  let _style = $state.raw(GenericFormatingEditorCommands.getTableStyle())
  let _mode = $state.raw(tableStatus()?.mode)
  let _pen = $state({ ...pen })
  $effect(() => setPen($state.snapshot(_pen)))
  onMount(() => {
    const editor = activeEditor()
    const look = (): void => {
      _style = GenericFormatingEditorCommands.getTableStyle() ?? _style
      _mode = tableStatus()?.mode
    }
    editor?.on('transaction', look)
    return () => editor?.off('transaction', look)
  })

  function choose(id: string): void {
    // A style of a color is made for a first row and rows in turn.
    const isFirst = isColor(id) && !isColor(_style?.stylePreset ?? 'plain')
    GenericFormatingEditorCommands.setTableStylePreset(id, isFirst)
  }
</script>

<RibbonScroller>
  <RibbonGroup>
    <div class="rb-fields">
      {#each OPTIONS as [option, name] (option)}
        <label>
          <input
            type="checkbox"
            checked={!!_style?.[option]}
            onchange={(event) =>
              GenericFormatingEditorCommands.setTableStyleOption(
                option,
                event.currentTarget.checked
              )}
          />
          <span>{$_(name)}</span>
        </label>
      {/each}
    </div>
  </RibbonGroup>
  <RibbonGroup>
    <div class="rb-gallery gallery">
      {#each PRESETS as [id, name] (id)}
        <button
          type="button"
          class:active={(_style?.stylePreset ?? 'plain') === id}
          title={$_(name)}
          aria-label={$_(name)}
          onclick={() => choose(id)}
        >
          <!-- The table itself, as small as a stamp. -->
          <span
            class="doc-table"
            data-style-preset={id === 'plain' ? undefined : id}
            data-header-row={isColor(id) ? 'true' : undefined}
            data-banded-rows={isColor(id) ? 'true' : undefined}
          >
            <table class="table-plus">
              <tbody>
                {#each { length: 4 }, row (row)}
                  <tr>
                    {#each { length: 4 }, cell (cell)}<td><i></i></td>{/each}
                  </tr>
                {/each}
              </tbody>
            </table>
          </span>
        </button>
      {/each}
    </div>
  </RibbonGroup>
  <RibbonGroup
    stacked
    items={[
      of(GenericFormattingComponentMap, 'TableShadingSelect'),
      of(GenericFormattingComponentMap, 'TableBorderSelect')
    ]}
    {compact}
  />
  <RibbonGroup>
    <div class="rb-fields pen">
      <select bind:value={_pen.style} aria-label={$_('Line Style')} title={$_('Line Style')}>
        {#each BORDER_STYLES as style (style)}
          <option value={style}>
            {{
              solid: '───────',
              dashed: '─ ─ ─ ─ ─',
              dotted: '· · · · · · · ·',
              double: '═══════'
            }[style]}
          </option>
        {/each}
      </select>
      <span class="line">
        <select bind:value={_pen.width} aria-label={$_('Line Width')} title={$_('Line Width')}>
          {#each BORDER_WIDTHS as [points, pixels] (points)}
            <option value={pixels}>{points} pt</option>
          {/each}
        </select>
        <input
          type="color"
          bind:value={_pen.color}
          aria-label={$_('Line Color')}
          title={$_('Line Color')}
        />
      </span>
    </div>
  </RibbonGroup>
  <RibbonGroup
    stacked
    items={[
      of(TableLayoutFormattingMap, 'DrawTable', {
        __layout: Layout.LAYOUT.ROW,
        __onClick: () => toggleMode('draw'),
        __class: _mode === 'draw' ? 'active' : ''
      }),
      of(TableLayoutFormattingMap, 'SplitCells', {
        __icon: '<i class="ph-light ph-line-segment"></i>',
        __label: 'Diagonal Line in Cell',
        __description: 'Diagonal Line in Cell',
        __onClick: () => drawDiagonal('down')
      })
    ]}
    {compact}
  />
  <RibbonGroup
    items={[
      of(TableLayoutFormattingMap, 'Eraser', {
        __onClick: () => toggleMode('erase'),
        __class: _mode === 'erase' ? 'active' : ''
      }),
      of(GenericFormattingComponentMap, 'ClearTableStyle', { __onClick: clearStyle })
    ]}
    {compact}
  />
</RibbonScroller>

<style>
  .gallery {
    max-width: min(620px, 42vw);
    overflow-x: auto;
    scrollbar-width: thin;
  }
  .gallery button {
    flex: none;
    padding: 4px 6px;
  }
  .doc-table {
    --columns: repeat(4, 13px);
    --table-cell-padding: 0;
    width: 54px;
    padding: 1px;
    background: #fff;
    color: #1f2430;
  }
  .doc-table tbody {
    display: contents;
  }
  .doc-table tr {
    display: grid;
    grid-template-columns: var(--columns);
  }
  .doc-table td {
    height: 10px;
  }
  .doc-table i {
    display: block;
    width: 6px;
    height: 1px;
    margin: 4px auto;
    background: currentColor;
    opacity: 0.7;
  }
  .pen select,
  .pen input {
    box-sizing: border-box;
    height: 22px;
    border: 1px solid var(--rb-line);
    border-radius: 4px;
    background: var(--color-base-100);
    color: inherit;
    font: inherit;
  }
  .pen > select {
    width: 112px;
  }
  .line {
    display: flex;
    gap: 4px;
  }
  .line select {
    width: 76px;
  }
  .line input {
    width: 32px;
    padding: 1px 3px;
  }
</style>
