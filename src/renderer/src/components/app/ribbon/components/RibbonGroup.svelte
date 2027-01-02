<script lang="ts">
  import type { Snippet } from 'svelte'
  import { _ } from 'svelte-i18n'
  import { _$_ribbonDisplayPreferences } from '../../../../stores/ribbon.store'
  import Layout from '../../../common/layout/layout'
  import LayoutGroup from '../../../common/layout/LayoutGroup.svelte'

  // Tools are Svelte 4 and Svelte 5 components.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  type Tool = { component: any; props?: Record<string, any> }
  type Entry = Tool | { body?: Tool | null }

  let {
    label = '',
    items = [],
    compact = false,
    stacked = false,
    small = false,
    lines = false,
    accent = false,
    children
  }: {
    label?: string
    /** Drawn as high as the ribbon, their name under the icon. */
    items?: Array<Entry | null>
    compact?: boolean
    /** Drawn two above each other, their name beside the icon. */
    stacked?: boolean
    /** Drawn as icons in a line. */
    small?: boolean
    /** Each item is a line of icons, one above the other. */
    lines?: boolean
    /** What only dynadoc has: tinted. */
    accent?: boolean
    /** Fields and galleries, before the tools. */
    children?: Snippet
  } = $props()

  const _tools = $derived(
    items.map((item) => (item && 'body' in item ? item.body : (item as Tool))).filter(Boolean)
  )
  // An icon alone does not say what it does when there is place for its name.
  const named = (props: Tool['props'] = {}): Tool['props'] =>
    props.__layout === Layout.LAYOUT.ICON ? { ...props, __layout: Layout.LAYOUT.COLUMN } : props
  const pairs = (tools: Tool[]): Tool[][] =>
    Array.from({ length: Math.ceil(tools.length / 2) }, (_x, i) => tools.slice(i * 2, i * 2 + 2))
</script>

{#if _tools.length || children}
  <div class="rb-group" class:is-accent={accent} role="group" aria-label={$_(label || 'Tools')}>
    <div class="rb-tools" class:rb-lines={lines}>
      {@render children?.()}
      {#if stacked}
        {#each pairs(_tools) as pair, i (i)}
          <LayoutGroup
            __direction={Layout.DIRECTION.VERTICAL}
            __items={pair.map((tool) => ({ body: { ...tool, props: named(tool.props) } }))}
          />
        {/each}
      {:else if small}
        <LayoutGroup __items={_tools.map((tool) => ({ body: tool }))} />
      {:else}
        {#each _tools as tool, i (i)}
          <svelte:component this={tool.component} {...named(tool.props)} {compact} />
        {/each}
      {/if}
    </div>
    {#if label && $_$_ribbonDisplayPreferences.groupNames}
      <div class="group-label">{$_(label)}</div>
    {/if}
  </div>
{/if}
