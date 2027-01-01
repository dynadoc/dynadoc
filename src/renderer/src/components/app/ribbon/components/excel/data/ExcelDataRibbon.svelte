<script lang="ts">
  const _ = (key: string) => key

  import RibbonGroup from '../../RibbonGroup.svelte'
  import RibbonScroller from '../../RibbonScroller.svelte'
  import { createExcelItemSafe } from '../utils/excelRibbonUtils'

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

  const makeExcelItem = (key: Parameters<typeof createExcelItemSafe>[0]) => {
    const item = createExcelItemSafe(key)
    if (!item) return null
    return {
      id: item.id,
      component: item.body.component,
      props: item.body.props
    }
  }

  const groups: ToolGroup[] = [
    {
      id: 'pivot',
      label: _('PivotTable'),
      items: [makeExcelItem('InsertPivotTable')].filter(Boolean)
    },
    {
      id: 'sort-filter',
      label: _('Sort & Filter'),
      items: [
        makeExcelItem('Filter'),
        makeExcelItem('ShowAll'),
        makeExcelItem('Reapply'),
        makeExcelItem('Sort')
      ].filter(Boolean)
    },
    {
      id: 'duplicates',
      label: _('Duplicates'),
      items: [makeExcelItem('HighlightDuplicates'), makeExcelItem('ManageDuplicates')].filter(
        Boolean
      )
    },
    {
      id: 'data-tools',
      label: _('Data Tools'),
      items: [
        makeExcelItem('TextToColumns'),
        makeExcelItem('DataValidation'),
        makeExcelItem('Fill'),
        makeExcelItem('InsertDropDownList')
      ].filter(Boolean)
    },
    {
      id: 'consolidate',
      label: _('Consolidate'),
      items: [makeExcelItem('Consolidate')].filter(Boolean)
    },
    {
      id: 'outline',
      label: _('Outline'),
      items: [
        makeExcelItem('Subtotal'),
        makeExcelItem('Group'),
        makeExcelItem('Ungroup'),
        makeExcelItem('ShowDetail'),
        makeExcelItem('HideDetail')
      ].filter(Boolean)
    },
    {
      id: 'get-transform',
      label: _('Get & Transform'),
      items: [makeExcelItem('GetData'), makeExcelItem('RefreshAll')].filter(Boolean)
    },
    {
      id: 'connections',
      label: _('Connections'),
      items: [makeExcelItem('EditLinks')].filter(Boolean)
    },
    {
      id: 'what-if',
      label: _('What-If Analysis'),
      items: [makeExcelItem('WhatIfAnalysis')].filter(Boolean)
    },
    {
      id: 'settings',
      label: _('Settings'),
      items: [makeExcelItem('Settings')].filter(Boolean)
    }
  ].filter((group) => group.items.length)
</script>

<RibbonScroller>
  {#each groups as group (group.id)}
    <RibbonGroup label={group.label} items={group.items} {compact} />
  {/each}
</RibbonScroller>
