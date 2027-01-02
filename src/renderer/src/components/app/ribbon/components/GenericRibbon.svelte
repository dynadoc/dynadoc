<script lang="ts">
  import { _ } from 'svelte-i18n'
  import Layout from '../../../common/layout/layout'
  import RibbonGroup from './RibbonGroup.svelte'
  import RibbonScroller from './RibbonScroller.svelte'
  import type { Group } from './utils/utils'

  let { compact = false, __groups = [] }: { compact?: boolean; __groups: Group[] } = $props()
</script>

<RibbonScroller>
  {#each __groups as group (group.id)}
    <RibbonGroup
      label={group.title}
      items={group.items}
      lines={group.layout === Layout.LAYOUT.COLUMN}
      accent={group.accent}
      {compact}
    />
  {/each}
  {#if !__groups.some((group) => group.items.some(Boolean))}
    <p class="empty">{$_('These tools are not available yet.')}</p>
  {/if}
</RibbonScroller>

<style>
  .empty {
    align-self: center;
    margin: 0 10px;
    font-size: 12px;
    opacity: 0.6;
  }
</style>
