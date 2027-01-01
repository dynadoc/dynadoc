<script lang="ts">
  import Layout from './layout'
  import { setToolSize } from './toolSize'

  let {
    __label = '',
    __description = '',
    __items = [],
    __direction = Layout.DIRECTION.HORIZONTAL
  }: {
    __label?: any
    __description?: any
    __items?: any[]
    __direction?: any
  } = $props()

  // A group keeps its direction for as long as it is shown.
  // svelte-ignore state_referenced_locally
  setToolSize(__direction === Layout.DIRECTION.VERTICAL ? 'row' : 'small')
</script>

{#if __label}<div title={__description}>{__label}</div>{/if}
<div class="layout-{__direction}">
  {#each __items as item}
    {#if item?.body}
      <svelte:component this={item.body.component} {...item.body.props} />
    {:else if item}
      <svelte:component this={item.component} {...item.props} />
    {/if}
  {/each}
</div>

<style>
  .layout-horizontal {
    display: flex;
    align-items: center;
  }
  .layout-vertical {
    display: flex;
    flex-direction: column;
    gap: 2px;
    align-items: stretch;
  }
</style>
