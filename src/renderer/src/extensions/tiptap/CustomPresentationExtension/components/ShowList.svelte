<script lang="ts">
  import { _ } from 'svelte-i18n'
  import { goTo, show } from '../store/show.store'
  import ShowPage from './ShowPage.svelte'

  let { row = false }: { row?: boolean } = $props()

  // A page is drawn when it comes near the screen: a report can have hundreds.
  let _near = $state<Record<number, boolean>>({})
  function whenNear(node: HTMLElement, index: number): { destroy: () => void } {
    const View = node.ownerDocument.defaultView as Window & typeof globalThis
    const observer = new View.IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) _near[index] = true
      },
      { rootMargin: '300px' }
    )
    observer.observe(node)
    return { destroy: () => observer.disconnect() }
  }

  function keepInView(node: HTMLElement, isCurrent: boolean): { update: (is: boolean) => void } {
    const update = (is: boolean): void => {
      if (is) node.scrollIntoView({ block: 'nearest', inline: 'center' })
    }
    update(isCurrent)
    return { update }
  }
</script>

<div class="sl-list" class:sl-row={row}>
  {#each $show?.source.pages ?? [] as page, i (i)}
    {@const isCurrent = i === $show?.index}
    <button
      type="button"
      class="sl-item"
      class:current={isCurrent}
      aria-current={isCurrent}
      aria-label={$_('Page {number}', { values: { number: i + 1 } })}
      use:whenNear={i}
      use:keepInView={isCurrent}
      onclick={(event) => {
        event.stopPropagation()
        goTo(i)
      }}
    >
      <span class="sl-paper" style:aspect-ratio="{page.width} / {page.height}">
        {#if _near[i]}<ShowPage index={i} />{/if}
      </span>
      <span class="sl-number">{i + 1}</span>
    </button>
  {/each}
</div>

<style>
  .sl-list {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
    gap: 20px;
    align-items: end;
    padding: 28px;
  }
  .sl-item {
    display: grid;
    gap: 6px;
    justify-items: center;
    padding: 0;
    border: 0;
    background: none;
    color: #c8c8c8;
    font-size: 12px;
    cursor: pointer;
  }
  .sl-paper {
    display: block;
    width: 100%;
    overflow: hidden;
    border-radius: 2px;
    background: #fff;
    outline: 2px solid transparent;
    outline-offset: 2px;
  }
  .sl-item:hover .sl-paper {
    outline-color: #8a8a8a;
  }
  .current .sl-paper,
  .sl-item:focus-visible .sl-paper {
    outline-color: var(--color-primary, #00b8a5);
  }
  .current .sl-number {
    color: #fff;
    font-weight: 600;
  }
  .sl-row {
    display: flex;
    gap: 12px;
    padding: 8px 14px 6px;
    overflow-x: auto;
  }
  .sl-row .sl-paper {
    width: auto;
    height: 72px;
  }
</style>
