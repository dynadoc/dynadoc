<script lang="ts">
  /** A small page, or two that face each other, with the place of its number. */
  import {
    sideOf,
    type PageEdge,
    type PageNumberAlign
  } from '../../../../../extensions/tiptap/CustomPaginationExtension/pageNumbers'

  let { edge, align }: { edge: PageEdge; align: PageNumberAlign } = $props()

  const LINES = [15, 20, 25, 30, 35, 40, 45]
  const hasTwo = $derived(align === 'inside' || align === 'outside')
  /** An even page is on the left of the odd one after it. */
  const pages = $derived(
    hasTwo
      ? [
          { at: 0, width: 21, page: 2 },
          { at: 23, width: 21, page: 3 }
        ]
      : [{ at: 4, width: 36, page: 1 }]
  )
  const place = ({ at, width, page }: { at: number; width: number; page: number }): number => {
    const side = sideOf(align, page)
    return side === 'center' ? at + width / 2 : side === 'left' ? at + 5.5 : at + width - 5.5
  }
</script>

<svg viewBox="0 0 44 60" width="44" height="60" aria-hidden="true">
  {#each pages as page (page.page)}
    <rect class="paper" x={page.at + 0.5} y="0.5" width={page.width - 1} height="59" />
    {#each LINES as y (y)}
      <line x1={page.at + 4} x2={page.at + page.width - 4} y1={y} y2={y} />
    {/each}
    <text x={place(page)} y={edge === 'header' ? 9 : 56}>{hasTwo ? page.page : 1}</text>
  {/each}
</svg>

<style>
  svg {
    display: block;
  }
  .paper {
    fill: var(--color-base-100);
    stroke: color-mix(in srgb, var(--color-base-content) 38%, transparent);
  }
  line {
    stroke: color-mix(in srgb, var(--color-base-content) 24%, transparent);
  }
  text {
    fill: var(--color-primary);
    font-family: sans-serif;
    font-size: 8px;
    font-weight: 700;
    text-anchor: middle;
  }
</style>
