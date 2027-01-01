<script lang="ts">
  import { _ } from 'svelte-i18n'
  import { onDestroy } from 'svelte'
  import { _$_ribbonContext } from '../../../../../stores/ribbon.store'
  import { GenericFormatingEditorCommands } from '../../../../common/actions/formatting/commands/GenericFormatingEditorCommands.svelte'
  import { CustomSlideExtensionProps } from '../../../../../extensions/tiptap/CustomSlideExtension/utils/common.utils'
  import { CustomDesignExtensionProps } from '../../../../../extensions/tiptap/CustomDesignExtension/utils/common.utils'
  import { CustomSpreadsheetExtensionProps } from '../../../../../extensions/tiptap/CustomSpreadsheetExtension/utils/common.utils'
  import { CustomChartExtensionProps } from '../../../../../extensions/tiptap/CustomChartExtension/utils/common.utils'

  const typeLabels: Record<string, string> = {
    [CustomSlideExtensionProps.name]: 'Slides',
    [CustomDesignExtensionProps.name]: 'Designs',
    [CustomSpreadsheetExtensionProps.name]: 'Spreadsheets',
    [CustomChartExtensionProps.name]: 'Charts'
  }

  let activeLayout = $state('inline')
  let activeType = $state<string | null>(null)

  const unsubscribe = _$_ribbonContext.subscribe((ctx) => {
    activeLayout = GenericFormatingEditorCommands.getActiveNodeviewLayout?.() ?? 'inline'
    activeType = ctx?.activePositionableType ?? null
  })

  onDestroy(() => {
    unsubscribe?.()
  })

  const setLayout = (layout: string) => {
    GenericFormatingEditorCommands.setActiveNodeviewLayout?.(layout)
    activeLayout = layout
  }

  const nudge = (dx: number, dy: number) => {
    GenericFormatingEditorCommands.nudgeActiveNodeview?.(dx, dy)
  }

  const resetPosition = () => {
    GenericFormatingEditorCommands.resetActiveNodeviewPosition?.()
  }

  const resolveTypeLabel = (type: string | null) => {
    if (!type) return $_('Position')
    return typeLabels[type] ? $_(typeLabels[type]) : $_('Position')
  }

  const layouts = [
    ['inline', 'ph-text-t', 'In line with text'],
    ['center', 'ph-text-align-center', 'Center'],
    ['full', 'ph-arrows-out-simple', 'Full width'],
    ['float-left', 'ph-text-align-left', 'Float left'],
    ['float-right', 'ph-text-align-right', 'Float right'],
    ['front', 'ph-selection-foreground', 'In front of text'],
    ['behind', 'ph-selection-background', 'Behind text']
  ]
  const moves: Array<[string, string, () => void]> = [
    ['ph-arrow-left', 'Nudge left', () => nudge(-10, 0)],
    ['ph-arrow-right', 'Nudge right', () => nudge(10, 0)],
    ['ph-arrow-up', 'Nudge up', () => nudge(0, -10)],
    ['ph-arrow-down', 'Nudge down', () => nudge(0, 10)],
    ['ph-arrow-counter-clockwise', 'Reset position', resetPosition]
  ]
</script>

{#snippet tool(icon: string, label: string, run: () => void)}
  <span class="rb-tool rb-small">
    <button type="button" title={$_(label)} aria-label={$_(label)} onclick={run}>
      <span class="rb-icon"><i class="ph-light {icon}"></i></span>
    </button>
  </span>
{/snippet}

<div class="positioning" role="group" aria-label={resolveTypeLabel(activeType)}>
  <div>
    {#each layouts as [layout, icon, label] (layout)}
      <span class:is-active={activeLayout === layout}>
        {@render tool(icon, label, () => setLayout(layout))}
      </span>
    {/each}
  </div>
  <div>
    {#each moves as [icon, label, run] (label)}{@render tool(icon, label, run)}{/each}
  </div>
</div>

<style>
  .positioning {
    display: grid;
    gap: 2px;
  }
  .positioning > div {
    display: flex;
  }
</style>
