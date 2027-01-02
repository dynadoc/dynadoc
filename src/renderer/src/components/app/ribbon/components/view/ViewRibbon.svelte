<script lang="ts">
  const _ = (key: string): string => key

  import { markupMode } from '../../../../../services/review'
  import { _ as translate } from 'svelte-i18n'
  import GenericFormattingComponent from '../../../../common/actions/formatting/GenericFormattingComponent.svelte'
  import Layout from '../../../../common/layout/layout'
  import RibbonGroup from '../RibbonGroup.svelte'
  import RibbonScroller from '../RibbonScroller.svelte'
  import GenericRibbon from '../GenericRibbon.svelte'
  import type { Group } from '../utils/utils'
  import {
    GenericFormattingComponentMap,
    GenericFormatingEditorCommands
  } from '../../../../common/actions/formatting'
  import { _$_ribbonContext } from '../../../../../stores/ribbon.store'
  import { createExcelItemSafe, createTableItem } from '../excel/utils/excelRibbonUtils'

  let { compact = false } = $props()

  type RibbonItem = {
    id: string
    component: any
    props: Record<string, any>
  }

  type ToolGroup = {
    id: string
    label: string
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

  const shown = GenericFormatingEditorCommands.getViewOptions()
  let showRuler = $state(shown.ruler)
  let showMarkup = $state(markupMode() === 'all')
  let showTableGridlines = $state(shown.tableGridlines)
  let showTaskWindow = $state(false)
  let showGridlines = $state(shown.gridlines)

  const sheetGroups: Group[] = [
    {
      id: 'sheet-workbook-views',
      title: 'Workbook Views',
      items: [
        createExcelItemSafe('NormalView'),
        createExcelItemSafe('PageBreakPreview'),
        createExcelItemSafe('PageLayoutView')
      ].filter(Boolean)
    },
    {
      id: 'sheet-show',
      title: 'Show',
      items: [createTableItem('ViewGridlines'), createExcelItemSafe('Headings')].filter(Boolean)
    },
    {
      id: 'sheet-window',
      title: 'Window',
      items: [
        createExcelItemSafe('NewWindow'),
        createExcelItemSafe('ArrangeAll'),
        createExcelItemSafe('FreezePanes'),
        createExcelItemSafe('Split')
      ].filter(Boolean)
    },
    {
      id: 'sheet-macros',
      title: 'Macros',
      items: [createExcelItemSafe('Macros'), createExcelItemSafe('RecordMacro')].filter(Boolean)
    }
  ].filter((group) => group.items.length)

  const showItem = (id: string, icon: string, label: string, from: 'start' | 'current') => ({
    id,
    component: GenericFormattingComponent,
    props: {
      __icon: `<i class="ph-light ${icon}"></i>`,
      __label: label,
      __layout: Layout.LAYOUT.COLUMN,
      __onClick: () => GenericFormatingEditorCommands.startPresentation(from)
    }
  })

  const viewGroups: ToolGroup[] = [
    {
      id: 'slide-show',
      label: _('Slide Show'),
      items: [
        showItem('show-start', 'ph-presentation', _('From Beginning'), 'start'),
        showItem('show-current', 'ph-monitor-play', _('From Current Page'), 'current')
      ]
    },
    {
      id: 'document-views',
      label: _('Document Views'),
      items: [
        makeItem('ViewFullScreenSelect'),
        makeItem('ViewPrintLayoutSelect'),
        makeItem('ViewOutlineSelect'),
        makeItem('ViewWebLayoutSelect'),
        makeItem('ViewNavigationPaneSelect', { __class: 'editor-select' })
      ].filter(Boolean)
    },
    {
      id: 'zoom',
      label: _('Zoom'),
      items: [
        makeItem('ZoomSelect', { __class: 'editor-select' }),
        makeItem('ViewZoom100Select'),
        makeItem('ViewPageWidthSelect'),
        makeItem('ViewOnePageSelect'),
        makeItem('ViewMultiplePagesSelect')
      ].filter(Boolean)
    },
    {
      id: 'immersive',
      label: _('Immersive'),
      items: [makeItem('ViewEyeProtectionSelect')].filter(Boolean)
    },
    {
      id: 'window',
      label: _('Window'),
      items: [
        makeItem('ViewRearrangePanesSelect', { __class: 'editor-select' }),
        makeItem('ViewNewWindowSelect'),
        makeItem('ViewSplitWindowSelect', { __class: 'editor-select' })
      ].filter(Boolean)
    },
    {
      id: 'side-by-side',
      label: _('View'),
      items: [
        makeItem('ViewSideBySideSelect'),
        makeItem('ViewSynchronousScrollingSelect'),
        makeItem('ViewResetWindowPositionSelect')
      ].filter(Boolean)
    }
  ]
</script>

{#if $_$_ribbonContext.inSheet}
  <GenericRibbon __groups={sheetGroups} />
{:else}
  <RibbonScroller>
    <RibbonGroup label="Show">
      <div class="rb-fields">
        <label>
          <input
            type="checkbox"
            bind:checked={showRuler}
            on:change={() => GenericFormatingEditorCommands.toggleRuler(showRuler)}
          />
          <span>{$translate('Ruler')}</span>
        </label>
        <label>
          <input
            type="checkbox"
            bind:checked={showMarkup}
            on:change={() => GenericFormatingEditorCommands.toggleMarkup(showMarkup)}
          />
          <span>{$translate('Markup')}</span>
        </label>
        <label>
          <input
            type="checkbox"
            bind:checked={showTableGridlines}
            on:change={() => GenericFormatingEditorCommands.toggleTableGridlines()}
          />
          <span>{$translate('Table Gridlines')}</span>
        </label>
        <label>
          <input
            type="checkbox"
            bind:checked={showGridlines}
            on:change={() => GenericFormatingEditorCommands.toggleGridlines(showGridlines)}
          />
          <span>{$translate('Gridlines')}</span>
        </label>
        <label>
          <input
            type="checkbox"
            bind:checked={showTaskWindow}
            on:change={() => GenericFormatingEditorCommands.toggleTaskWindow()}
          />
          <span>{$translate('Task Window')}</span>
        </label>
      </div>
    </RibbonGroup>
    {#each viewGroups as group (group.id)}
      <RibbonGroup
        label={group.label}
        items={group.items}
        stacked={group.id === 'side-by-side'}
        {compact}
      />
    {/each}
  </RibbonScroller>
{/if}
