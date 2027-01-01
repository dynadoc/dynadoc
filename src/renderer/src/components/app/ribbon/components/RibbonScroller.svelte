<script lang="ts">
  import { onMount, type Snippet } from 'svelte'
  import { _ } from 'svelte-i18n'

  let { children }: { children: Snippet } = $props()

  let _view = $state<HTMLElement>()
  let _hasLeft = $state(false)
  let _hasRight = $state(false)

  function look(): void {
    if (!_view) return
    const { scrollLeft, scrollWidth, clientWidth } = _view
    _hasLeft = scrollLeft > 1
    _hasRight = scrollLeft + clientWidth < scrollWidth - 1
  }

  const move = (way: 1 | -1): void =>
    _view?.scrollBy({ left: way * _view.clientWidth * 0.6, behavior: 'smooth' })

  onMount(() => {
    const observer = new ResizeObserver(look)
    observer.observe(_view!)
    observer.observe(_view!.firstElementChild!)
    return () => observer.disconnect()
  })
</script>

<!-- Narrow windows hide nothing: what does not fit is behind an arrow, as in WPS. -->
<div class="ribbon-scroller">
  <!-- The text keeps its selection while a tool is used. Inputs still take the focus. -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div
    bind:this={_view}
    class="ribbon-view"
    onscroll={look}
    onwheel={(event) => {
      if (event.deltaX || !_view) return
      _view.scrollLeft += event.deltaY
    }}
    onmousedown={(event) => {
      if (!(event.target as Element).closest('input, select, textarea, label')) {
        event.preventDefault()
      }
    }}
  >
    <div class="ribbon-row">{@render children()}</div>
  </div>
  {#if _hasLeft}
    <button type="button" class="left" aria-label={$_('Previous tools')} onclick={() => move(-1)}>
      <i class="ph-bold ph-caret-left"></i>
    </button>
  {/if}
  {#if _hasRight}
    <button type="button" class="right" aria-label={$_('More tools')} onclick={() => move(1)}>
      <i class="ph-bold ph-caret-right"></i>
    </button>
  {/if}
</div>

<style>
  .ribbon-scroller {
    position: relative;
    width: 100%;
    min-width: 0;
  }
  .ribbon-view {
    overflow: auto hidden;
    scrollbar-width: none;
  }
  .ribbon-row {
    display: flex;
    align-items: stretch;
    width: max-content;
    min-height: 61px;
  }
  .ribbon-scroller > button {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 18px;
    padding: 0;
    border: 0;
    border-radius: 3px;
    background: var(--color-base-200);
    color: var(--color-base-content);
    font-size: 10px;
  }
  .ribbon-scroller > button:hover {
    background: var(--color-base-300);
  }
  .left {
    left: 0;
    box-shadow: 4px 0 8px rgb(0 0 0 / 0.1);
  }
  .right {
    right: 0;
    box-shadow: -4px 0 8px rgb(0 0 0 / 0.1);
  }
</style>
