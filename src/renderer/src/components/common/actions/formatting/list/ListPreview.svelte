<script lang="ts">
  /** A few lines of a list, with bars for the text. */
  let {
    lines,
    isLarge = false
  }: { lines: { label: string; level?: number; isDim?: boolean }[]; isLarge?: boolean } = $props()
</script>

<span class="lp-lines" class:is-large={isLarge} aria-hidden="true">
  {#each lines as line, i (i)}
    <span
      class="lp-line"
      class:is-dim={line.isDim}
      style:padding-inline-start="{(line.level ?? 0) * (isLarge ? 9 : 7)}px"
    >
      <span class="lp-label">{line.label}</span><span class="lp-bar"></span>
    </span>
  {/each}
</span>

<style>
  .lp-lines {
    display: flex;
    flex-direction: column;
    justify-content: space-evenly;
    width: 100%;
    height: 100%;
  }
  .lp-line {
    display: flex;
    gap: 4px;
    align-items: center;
    font-size: 10.5px;
    line-height: 1.1;
  }
  .is-large .lp-line {
    font-size: 12px;
  }
  .lp-label {
    flex: none;
    white-space: pre;
  }
  .lp-bar {
    flex: 1;
    min-width: 6px;
    height: 2px;
    border-radius: 1px;
    background: currentColor;
    opacity: 0.28;
  }
  .is-dim {
    opacity: 0.4;
  }
</style>
