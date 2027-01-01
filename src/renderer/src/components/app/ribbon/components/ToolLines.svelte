<script lang="ts">
  import Layout from '../../../common/layout/layout'
  import LayoutGroup from '../../../common/layout/LayoutGroup.svelte'
  import type { Item } from './utils/utils'

  /** Lines of icons, one above the other. A tool alone in its line has its name. */
  let { lines }: { lines: Array<Array<Item | null>> } = $props()
</script>

<div class="rb-tools rb-lines">
  {#each lines as line, i (i)}
    <LayoutGroup
      __items={line}
      __direction={line.length > 1 ? Layout.DIRECTION.HORIZONTAL : Layout.DIRECTION.VERTICAL}
    />
  {/each}
</div>
