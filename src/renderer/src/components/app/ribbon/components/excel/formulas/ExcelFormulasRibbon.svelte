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
    primary?: RibbonItem[]
    grid?: RibbonItem[]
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
      id: 'function-library',
      label: _('Function Library'),
      primary: [makeExcelItem('AutoSum'), makeExcelItem('FunctionInsert')].filter(Boolean),
      grid: [
        makeExcelItem('RecentlyUsed'),
        makeExcelItem('Financial'),
        makeExcelItem('Logical'),
        makeExcelItem('Text'),
        makeExcelItem('DateTime'),
        makeExcelItem('LookupReference'),
        makeExcelItem('MathTrig'),
        makeExcelItem('MoreFunctions')
      ].filter(Boolean)
    },
    {
      id: 'defined-names',
      label: _('Defined Names'),
      items: [
        makeExcelItem('NameManager'),
        makeExcelItem('DefineName'),
        makeExcelItem('UseInFormula'),
        makeExcelItem('CreateFromSelection')
      ].filter(Boolean)
    },
    {
      id: 'formula-auditing',
      label: _('Formula Auditing'),
      items: [
        makeExcelItem('TracePrecedents'),
        makeExcelItem('TraceDependents'),
        makeExcelItem('RemoveArrows'),
        makeExcelItem('ShowFormulas'),
        makeExcelItem('ErrorChecking'),
        makeExcelItem('EvaluateFormula'),
        makeExcelItem('WatchWindow')
      ].filter(Boolean)
    },
    {
      id: 'calculation',
      label: _('Calculation'),
      items: [
        makeExcelItem('CalculationOptions'),
        makeExcelItem('CalculateNow'),
        makeExcelItem('CalculateSheet')
      ].filter(Boolean)
    }
  ].filter(
    (group) =>
      (group.items?.length ?? 0) + (group.primary?.length ?? 0) + (group.grid?.length ?? 0) > 0
  )
</script>

<RibbonScroller>
  {#each groups as group (group.id)}
    {#if group.primary?.length || group.items?.length}
      <RibbonGroup
        label={group.label}
        items={[...(group.primary ?? []), ...(group.items ?? [])]}
        {compact}
      />
    {/if}
    {#if group.grid?.length}
      <RibbonGroup items={group.grid} stacked {compact} />
    {/if}
  {/each}
</RibbonScroller>
