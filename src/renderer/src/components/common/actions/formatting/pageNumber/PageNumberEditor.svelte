<script lang="ts">
  /**
   * The controls of a page number, on its page: count, format, removal. They show
   * when a number is added or double-clicked, and the text fades meanwhile.
   */
  import type { Editor } from '@tiptap/core'
  import { tick } from 'svelte'
  import { _ } from 'svelte-i18n'
  import { pageEdges } from '../../../../../extensions/tiptap/CustomPaginationExtension/pageLayout'
  import {
    MAX_START,
    type PageEdge,
    type PageNumberAlign,
    type PageNumberLook
  } from '../../../../../extensions/tiptap/CustomPaginationExtension/pageNumbers'
  import { _$_pageNumberEdit } from '../../../../../stores/pageNumbers.store'
  import FontRow from '../FontRow.svelte'
  import {
    changePageNumbers,
    countOf,
    fontOf,
    lookOf,
    pageNumberContext,
    removePageNumbers,
    renumberPage,
    withFont,
    type Reach,
    type Removal
  } from './pageNumberActions'
  import PageNumberFormat from './PageNumberFormat.svelte'
  import PageThumb from './PageThumb.svelte'

  let { editor, page, edge }: { editor: Editor; page: number; edge: PageEdge } = $props()

  type Panel = 'count' | 'format' | 'remove'
  const PANELS: { id: Panel; name: string; icon: string }[] = [
    { id: 'count', name: 'Renumber', icon: 'ph-list-numbers' },
    { id: 'format', name: 'Page number format', icon: 'ph-hash' },
    { id: 'remove', name: 'Remove page number', icon: 'ph-x' }
  ]
  const ALIGNS: [PageNumberAlign, string][] = [
    ['left', 'Left'],
    ['center', 'Center'],
    ['right', 'Right'],
    ['outside', 'Outside'],
    ['inside', 'Inside']
  ]
  const REACHES: [Reach, string][] = [
    ['document', 'Entire document'],
    ['from', 'From current page'],
    ['section', 'Current section']
  ]
  const REMOVALS: [Removal, string][] = [
    ['page', 'Current page'],
    ['document', 'Entire document'],
    ['until', 'To current page'],
    ['from', 'From current page'],
    ['section', 'Current section']
  ]

  let _root = $state<HTMLElement>()
  let _panel = $state<Panel | null>(null)
  let _place = $state<{ top: number } | null>(null)
  let _look = $state<PageNumberLook | null>(null)
  let _reach = $state<Reach>('document')
  let _value = $state(1)

  const close = (): void => _$_pageNumberEdit.set(null)

  /** Puts the controls at the border between the text and the header or footer. */
  function follow(): void {
    const host = editor.isDestroyed ? null : pageEdges(editor.view.dom)[page - 1]?.[edge]
    const frame = _root?.parentElement
    if (!host || !frame) return close()
    if (!host.querySelector(':scope > .page-number')) return close()
    const outer = frame.getBoundingClientRect()
    const inner = host.getBoundingClientRect()
    const scale = outer.width / frame.offsetWidth || 1
    _place = {
      top: ((edge === 'footer' ? inner.top : inner.bottom) - outer.top) / scale
    }
  }

  $effect(() => {
    void page
    void edge
    const frame = _root?.parentElement
    let next = 0
    // After the numbers are drawn, which is one frame after the change.
    const later = (): void => {
      cancelAnimationFrame(next)
      next = requestAnimationFrame(() => (next = requestAnimationFrame(follow)))
    }
    later()
    editor.on('transaction', later)
    const observer = new ResizeObserver(later)
    observer.observe(editor.view.dom)
    frame?.classList.add('is-editing-edges')
    return () => {
      cancelAnimationFrame(next)
      editor.off('transaction', later)
      observer.disconnect()
      frame?.classList.remove('is-editing-edges')
    }
  })

  $effect(() => {
    void page
    void edge
    const first = requestAnimationFrame(() =>
      requestAnimationFrame(() => _root?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }))
    )
    return () => cancelAnimationFrame(first)
  })

  function toggle(panel: Panel): void {
    if (_panel === panel) {
      _panel = null
      return
    }
    const context = pageNumberContext()
    if (!context) return
    _look = lookOf(context, edge)
    _value = countOf(context).value
    _reach = 'document'
    _panel = panel
    // There may be no room for it above or below the controls.
    void tick().then(() =>
      _root?.querySelector('.panel')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
    )
  }

  function run(change: (context: NonNullable<ReturnType<typeof pageNumberContext>>) => void): void {
    const context = pageNumberContext()
    _panel = null
    if (context) change(context)
  }

  const renumber = (value: number | null): void => run((context) => renumberPage(context, value))
  const applyFormat = (): void =>
    run((context) => {
      if (_look) changePageNumbers(context, { edge, look: $state.snapshot(_look), reach: _reach })
    })

  function onPointerdown(event: PointerEvent): void {
    const target = event.target as Element
    if (_root?.contains(target) || !editor.view.dom.contains(target)) return
    const host = target.closest('.page-number')?.parentElement
    if (!host) return close()
    // Another number: the controls go there.
    const pages = pageEdges(editor.view.dom)
    const nextEdge: PageEdge = host.matches('.rm-page-footer') ? 'footer' : 'header'
    const next = pages.findIndex((edges) => edges[nextEdge] === host) + 1
    if (next && $_$_pageNumberEdit) {
      _panel = null
      _$_pageNumberEdit.set({ ...$_$_pageNumberEdit, page: next, edge: nextEdge })
    }
  }

  function onKeydown(event: KeyboardEvent): void {
    if (event.key !== 'Escape' || document.querySelector('.ld-shell')) return
    event.preventDefault()
    event.stopPropagation()
    if (_panel) _panel = null
    else close()
  }
</script>

<svelte:window onpointerdowncapture={onPointerdown} onkeydowncapture={onKeydown} />

<div
  bind:this={_root}
  class="edges is-{edge}"
  class:is-placed={_place}
  data-role="page-number-editor"
  data-no-print
  style:top="{_place?.top ?? 0}px"
>
  <span class="tag">{$_(edge === 'header' ? 'Header' : 'Footer')}</span>
  <div class="controls" role="toolbar" aria-label={$_('Page Number')}>
    {#each PANELS as { id, name, icon } (id)}
      <div class="control">
        <button
          type="button"
          class="opener"
          class:is-open={_panel === id}
          aria-haspopup="true"
          aria-expanded={_panel === id}
          onclick={() => toggle(id)}
        >
          <i class="ph-light {icon}"></i>
          {$_(name)}
          <i
            class="ph-light ph-caret-{(edge === 'footer') === (_panel === id)
              ? 'down'
              : 'up'} caret"
          ></i>
        </button>
        {#if _panel === id}
          <div class="menu-panel panel" class:is-form={id !== 'remove'}>
            {#if id === 'count'}
              <label>
                {$_('Page numbering')}
                <input
                  type="number"
                  min="0"
                  max={MAX_START}
                  bind:value={_value}
                  onkeydown={(event) => event.key === 'Enter' && renumber(_value)}
                />
              </label>
              <button type="button" class="main" onclick={() => renumber(_value)}>
                {$_('OK')}
              </button>
              <button type="button" class="plain" onclick={() => renumber(null)}>
                {$_('Continue from previous section')}
              </button>
            {:else if id === 'format' && _look}
              <label>
                {$_('Format')}
                <PageNumberFormat bind:look={_look} />
              </label>
              <div class="font">
                {$_('Font')}
                <FontRow
                  font={fontOf(_look)}
                  onChange={(patch) => (_look = _look && withFont($state.snapshot(_look), patch))}
                />
              </div>
              <span class="head">{$_('Position')}</span>
              <div class="places">
                {#each ALIGNS as [align, name] (align)}
                  <button
                    type="button"
                    aria-pressed={_look.align === align}
                    onclick={() => _look && (_look.align = align)}
                  >
                    <PageThumb {edge} {align} />
                    {$_(name)}
                  </button>
                {/each}
              </div>
              <span class="head">{$_('Apply to')}</span>
              <div class="reach">
                {#each REACHES as [reach, name] (reach)}
                  <label>
                    <input
                      type="radio"
                      name="page-number-reach"
                      value={reach}
                      bind:group={_reach}
                    />
                    {$_(name)}
                  </label>
                {/each}
              </div>
              <button type="button" class="main" onclick={applyFormat}>{$_('OK')}</button>
            {:else if id === 'remove'}
              {#each REMOVALS as [removal, name] (removal)}
                <button
                  type="button"
                  class="menu-row"
                  onclick={() => run((context) => removePageNumbers(context, removal))}
                >
                  {$_(name)}
                </button>
              {/each}
            {/if}
          </div>
        {/if}
      </div>
    {/each}
  </div>
</div>

<style>
  .edges {
    position: absolute;
    right: 0;
    left: 0;
    z-index: 6;
    visibility: hidden;
    height: 0;
    border-top: 1px dashed color-mix(in srgb, #000 35%, transparent);
    font-family: var(--brand-font-sans);
    font-size: 12px;
    user-select: none;
  }
  .edges.is-placed {
    visibility: visible;
  }
  .tag,
  .controls {
    position: absolute;
  }
  .is-footer :is(.tag, .controls) {
    bottom: 100%;
  }
  .is-header :is(.tag, .controls) {
    top: 0;
  }
  .tag {
    inset-inline-start: 8px;
    padding: 2px 6px;
    border: 1px solid var(--rb-line);
    background: var(--color-base-200);
    color: var(--color-base-content);
    font-size: 10.5px;
    opacity: 0.85;
  }
  .controls {
    left: 50%;
    display: flex;
    gap: 4px;
    padding: 4px 0;
    transform: translateX(-50%);
  }
  .control {
    position: relative;
  }
  button {
    margin: 0;
    border: 1px solid transparent;
    border-radius: 4px;
    background: none;
    color: inherit;
    font: inherit;
    cursor: default;
  }
  button:focus-visible {
    border-color: var(--color-primary);
    outline: none;
  }
  .opener {
    display: flex;
    gap: 5px;
    align-items: center;
    height: 26px;
    padding: 0 8px;
    border-color: var(--rb-line);
    background: var(--color-base-100);
    box-shadow: 0 1px 4px rgb(0 0 0 / 0.12);
    color: var(--color-base-content);
    white-space: nowrap;
  }
  .opener:hover,
  .opener.is-open {
    border-color: var(--color-primary);
  }
  .caret {
    font-size: 9px;
    opacity: 0.7;
  }
  .panel {
    position: absolute;
    left: 0;
    z-index: 1;
    scroll-margin: 12px;
    min-width: 170px;
    padding: 4px;
  }
  .is-footer .panel {
    bottom: calc(100% + 3px);
  }
  .is-header .panel {
    top: calc(100% + 3px);
  }
  .panel.is-form {
    display: grid;
    gap: 10px;
    width: max-content;
    padding: 12px;
  }
  .panel label,
  .font {
    display: flex;
    gap: 8px;
    align-items: center;
  }
  .panel :global(:is(select, input[type='number'])) {
    box-sizing: border-box;
    min-width: 70px;
    height: 26px;
    padding: 0 6px;
    border: 1px solid var(--rb-line);
    border-radius: 4px;
    background: var(--color-base-100);
    color: inherit;
    font: inherit;
  }
  .panel input[type='radio'] {
    margin: 0;
    accent-color: var(--color-primary);
  }
  .head {
    opacity: 0.65;
  }
  .places {
    display: grid;
    grid-template-columns: repeat(5, 66px);
    gap: 2px;
  }
  .places button {
    display: grid;
    gap: 5px;
    justify-items: center;
    padding: 6px 0;
  }
  .places button:hover,
  .plain:hover {
    background: var(--rb-hover);
  }
  .places [aria-pressed='true'] {
    border-color: var(--color-primary);
    background: var(--rb-press);
  }
  .reach {
    display: flex;
    gap: 16px;
  }
  .main {
    justify-self: end;
    height: 26px;
    padding: 0 18px;
    background: var(--color-primary);
    color: var(--color-primary-content);
  }
  .plain {
    padding: 4px 6px;
    text-align: start;
  }
</style>
