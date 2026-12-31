<script lang="ts">
  const _ = (key: string) => key

  import { _ as translate } from 'svelte-i18n'
  import RibbonGroup from '../RibbonGroup.svelte'
  import RibbonScroller from '../RibbonScroller.svelte'
  import { _$_wysiwygEditorsList } from '../../../../../stores/editor.store'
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

  const makeItem = (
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

  const stylePresets = [
    { id: 'plain', label: _('Plain'), accent: '#e5e7eb' },
    { id: 'blue', label: _('Blue'), accent: '#60a5fa' },
    { id: 'red', label: _('Red'), accent: '#f87171' },
    { id: 'green', label: _('Green'), accent: '#34d399' },
    { id: 'purple', label: _('Purple'), accent: '#a78bfa' },
    { id: 'teal', label: _('Teal'), accent: '#22d3ee' },
    { id: 'orange', label: _('Orange'), accent: '#fb923c' },
    { id: 'mono', label: _('Mono'), accent: '#94a3b8' }
  ]

  const OPTIONS = [
    ['headerRow', 'First Row'],
    ['firstColumn', 'First Column'],
    ['totalRow', 'Last Row'],
    ['lastColumn', 'Last Column'],
    ['bandedRows', 'Banded Rows'],
    ['bandedColumns', 'Banded Columns']
  ]

  // What is ticked is what the table at the caret has.
  let _style = $state.raw(GenericFormatingEditorCommands.getTableStyle())
  const activeEditor = _$_wysiwygEditorsList.getActive()
  $effect(() => {
    const editor = $activeEditor?.editor
    if (!editor) return undefined
    const look = (): void => {
      _style = GenericFormatingEditorCommands.getTableStyle()
    }
    editor.on('transaction', look)
    return () => editor.off('transaction', look)
  })

  const sections: RibbonSection[] = [
    {
      id: 'style-format',
      items: [
        makeItem('TableShadingSelect'),
        makeItem('TableBorderSelect'),
        makeItem('TableBorderWeightSelect'),
        makeItem('TableBorderColorSelect'),
        makeTableItem('DrawTable', { __layout: Layout.LAYOUT.ROW }),
        makeTableItem('Eraser', { __layout: Layout.LAYOUT.ROW }),
        makeItem('ClearTableStyle')
      ].filter(Boolean)
    }
  ]
</script>

<RibbonScroller>
  <RibbonGroup>
    <div class="rb-fields">
      {#each OPTIONS as [option, name] (option)}
        <label>
          <input
            type="checkbox"
            checked={!!_style?.[option]}
            on:change={(event) =>
              GenericFormatingEditorCommands.setTableStyleOption(
                option,
                event.currentTarget.checked
              )}
          />
          <span>{$translate(name)}</span>
        </label>
      {/each}
    </div>
  </RibbonGroup>
  <RibbonGroup>
    <div class="rb-gallery">
      {#each stylePresets as preset (preset.id)}
        <button
          type="button"
          class:active={(_style?.stylePreset ?? 'plain') === preset.id}
          style:--sample={preset.accent}
          title={$translate(preset.label)}
          aria-label={$translate(preset.label)}
          on:click={() => GenericFormatingEditorCommands.setTableStylePreset(preset.id)}
        >
          <span class="table-sample">
            {#each { length: 12 }}<span></span>{/each}
          </span>
        </button>
      {/each}
    </div>
  </RibbonGroup>
  {#each sections as section (section.id)}
    <RibbonGroup items={section.items} {compact} />
  {/each}
</RibbonScroller>

<style>
  .table-sample {
    display: grid;
    grid-template-columns: repeat(3, 15px);
    border: solid var(--sample);
    border-width: 1px 0 0 1px;
  }
  .table-sample span {
    height: 9px;
    border: solid var(--sample);
    border-width: 0 1px 1px 0;
    background: #fff;
  }
  .table-sample span:nth-child(-n + 3) {
    background: var(--sample);
  }
  .table-sample span:nth-child(n + 7):nth-child(-n + 9) {
    background: color-mix(in srgb, var(--sample) 22%, #fff);
  }
</style>
