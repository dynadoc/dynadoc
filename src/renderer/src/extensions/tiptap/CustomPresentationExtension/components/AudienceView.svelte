<script lang="ts">
  import { _ } from 'svelte-i18n'
  import {
    clearInk,
    endShow,
    goBack,
    goOn,
    goTo,
    handleShowKey,
    scrollBy,
    setTool,
    show,
    toggleBlank,
    toggleFitWidth,
    toggleList
  } from '../store/show.store'
  import { arrangeShow } from '../show/arrange'
  import ShowPage from './ShowPage.svelte'
  import ShowInk from './ShowInk.svelte'
  import ShowList from './ShowList.svelte'

  /** `inline`: inside the application, when no second window can be opened. */
  let { inline = false }: { inline?: boolean } = $props()

  const IDLE_MS = 2500
  const WHEEL_REST_MS = 250

  let _root: HTMLElement
  let _isAwake = $state(false)
  let _menu = $state<{ x: number; y: number } | null>(null)
  let _idle: ReturnType<typeof setTimeout> | null = null
  let _lastWheel = 0

  const _count = $derived($show?.source.pages.length ?? 0)
  const _isOver = $derived(($show?.index ?? 0) >= _count)

  function wake(): void {
    _isAwake = true
    if (_idle) clearTimeout(_idle)
    _idle = setTimeout(() => (_isAwake = false), IDLE_MS)
  }

  function click(event: MouseEvent): void {
    if (_menu) {
      _menu = null
      return
    }
    if ($show?.isListOpen || ($show && !['none', 'laser'].includes($show.tool))) return
    if ((event.target as Element).closest('a, button, video, audio, iframe, input')) return
    goOn()
  }

  function wheel(event: WheelEvent): void {
    if ($show?.isListOpen) return
    if ($show?.fitWidth) return scrollBy(event.deltaY / 1500)
    const now = Date.now()
    if (now - _lastWheel < WHEEL_REST_MS || Math.abs(event.deltaY) < 8) return
    _lastWheel = now
    if (event.deltaY > 0) goOn()
    else goBack()
  }

  function openMenu(event: MouseEvent): void {
    event.preventDefault()
    const { clientWidth: width, clientHeight: height } = _root
    _menu = {
      x: Math.max(8, Math.min(event.clientX, width - 240)),
      y: Math.max(8, Math.min(event.clientY, height - 400))
    }
  }

  // The keys of the window this is drawn in, which is not always `window`.
  $effect(() => {
    const view = _root.ownerDocument.defaultView!
    const onKey = (event: KeyboardEvent): void => {
      if (_menu && event.key === 'Escape') {
        _menu = null
        event.preventDefault()
        return
      }
      if (event.key === 'F5' || event.key === 'F11') {
        event.preventDefault()
        arrangeShow('fullscreen')
      } else if (handleShowKey(event)) {
        event.preventDefault()
        event.stopPropagation()
      }
    }
    view.addEventListener('keydown', onKey, true)
    _root.focus()
    return () => view.removeEventListener('keydown', onKey, true)
  })

  type Item = { label: string; keys?: string; icon: string; run: () => void; off?: boolean } | null
  const _items = $derived<Item[]>([
    { label: $_('Next'), keys: 'N', icon: 'ph-arrow-right', run: goOn },
    { label: $_('Previous'), keys: 'P', icon: 'ph-arrow-left', run: goBack },
    { label: $_('First page'), keys: 'Home', icon: 'ph-arrow-line-left', run: () => goTo(0) },
    { label: $_('See all pages'), keys: 'G', icon: 'ph-squares-four', run: toggleList },
    {
      label: $_($show?.fitWidth ? 'Whole page' : 'Page width'),
      keys: 'Z',
      icon: 'ph-magnifying-glass-plus',
      run: toggleFitWidth
    },
    null,
    { label: $_('Laser pointer'), keys: 'Ctrl+L', icon: 'ph-cursor', run: () => setTool('laser') },
    { label: $_('Pen'), keys: 'Ctrl+P', icon: 'ph-pen', run: () => setTool('pen') },
    {
      label: $_('Highlighter'),
      keys: 'Ctrl+I',
      icon: 'ph-highlighter',
      run: () => setTool('highlighter')
    },
    { label: $_('Erase all ink'), keys: 'E', icon: 'ph-eraser', run: clearInk },
    null,
    { label: $_('Black screen'), keys: 'B', icon: 'ph-monitor', run: () => toggleBlank('black') },
    ...(inline
      ? []
      : [
          {
            label: $_('Show presenter view'),
            icon: 'ph-presentation',
            run: (): void => arrangeShow('presenter')
          }
        ]),
    null,
    { label: $_('End show'), keys: 'Esc', icon: 'ph-x', run: endShow }
  ])
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_click_events_have_key_events -->
<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div
  bind:this={_root}
  class="av-audience"
  class:av-inline={inline}
  class:asleep={!_isAwake && !_menu && !$show?.isListOpen}
  role="application"
  aria-label={$_('Slide show')}
  data-role="audience"
  data-index={$show?.index}
  tabindex="0"
  onclick={click}
  onpointermove={wake}
  onwheel={wheel}
  oncontextmenu={openMenu}
>
  {#if $show?.blank}
    <div class="av-blank" style:background={$show.blank}></div>
  {:else if _isOver}
    <p class="av-over">{$_('End of show. Click to exit.')}</p>
  {:else if $show}
    <ShowPage
      index={$show.index}
      live
      step={$show.step}
      forward={$show.forward}
      fitWidth={$show.fitWidth}
      scroll={$show.scroll}
    >
      {#snippet overlay()}<ShowInk index={$show!.index} />{/snippet}
    </ShowPage>
  {/if}

  {#if $show?.isListOpen}
    <div class="av-all"><ShowList /></div>
  {/if}

  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="av-tools" onclick={(event) => event.stopPropagation()}>
    <button type="button" title={$_('Previous')} aria-label={$_('Previous')} onclick={goBack}>
      <i class="ph-bold ph-caret-left"></i>
    </button>
    <button type="button" title={$_('Next')} aria-label={$_('Next')} onclick={goOn}>
      <i class="ph-bold ph-caret-right"></i>
    </button>
    <button
      type="button"
      class:on={$show?.tool === 'pen'}
      title={$_('Pen')}
      aria-label={$_('Pen')}
      onclick={() => setTool('pen')}
    >
      <i class="ph-bold ph-pen"></i>
    </button>
    <button
      type="button"
      class:on={$show?.isListOpen}
      title={$_('See all pages')}
      aria-label={$_('See all pages')}
      onclick={toggleList}
    >
      <i class="ph-bold ph-squares-four"></i>
    </button>
    <button
      type="button"
      class:on={$show?.fitWidth}
      title={$_('Page width')}
      aria-label={$_('Page width')}
      onclick={toggleFitWidth}
    >
      <i class="ph-bold ph-magnifying-glass-plus"></i>
    </button>
    <button
      type="button"
      title={$_('More')}
      aria-label={$_('More')}
      onclick={(event) => {
        const box = event.currentTarget.getBoundingClientRect()
        _menu = _menu ? null : { x: box.left, y: Math.max(8, box.top - 410) }
      }}
    >
      <i class="ph-bold ph-dots-three"></i>
    </button>
    <button type="button" title={$_('End show')} aria-label={$_('End show')} onclick={endShow}>
      <i class="ph-bold ph-x"></i>
    </button>
    <span class="av-count">{Math.min(($show?.index ?? 0) + 1, _count)} / {_count}</span>
  </div>

  {#if _menu}
    <div class="av-menu" role="menu" style:left="{_menu.x}px" style:top="{_menu.y}px">
      {#each _items as item, i (i)}
        {#if item}
          <button
            type="button"
            role="menuitem"
            onclick={(event) => {
              event.stopPropagation()
              _menu = null
              item.run()
            }}
          >
            <i class="ph-light {item.icon}"></i>
            <span>{item.label}</span>
            <kbd>{item.keys ?? ''}</kbd>
          </button>
        {:else}
          <hr />
        {/if}
      {/each}
    </div>
  {/if}
</div>

<style>
  .av-audience {
    position: fixed;
    inset: 0;
    overflow: hidden;
    outline: none;
    background: #000;
    font-family: var(--brand-font-sans, system-ui, sans-serif);
    user-select: none;
  }
  .av-inline {
    z-index: 100000;
  }
  .asleep {
    cursor: none;
  }
  .av-blank {
    position: absolute;
    inset: 0;
  }
  .av-over {
    margin: 24px 0 0;
    color: #d6d6d6;
    font-size: 15px;
    text-align: center;
  }
  .av-all {
    position: absolute;
    inset: 0;
    overflow: auto;
    background: #1f1f1f;
  }
  .av-tools {
    position: absolute;
    bottom: 18px;
    left: 18px;
    display: flex;
    gap: 8px;
    align-items: center;
    transition: opacity 0.2s;
  }
  .asleep .av-tools {
    opacity: 0;
  }
  .av-tools button {
    display: grid;
    place-items: center;
    width: 34px;
    height: 34px;
    border: 1px solid rgb(255 255 255 / 0.45);
    border-radius: 50%;
    background: rgb(40 40 40 / 0.6);
    color: #fff;
    font-size: 15px;
    cursor: pointer;
  }
  .av-tools button:hover,
  .av-tools .on {
    background: var(--color-primary, #00b8a5);
  }
  .av-count {
    padding: 4px 10px;
    border-radius: 12px;
    background: rgb(40 40 40 / 0.6);
    color: #fff;
    font-size: 12px;
  }
  .av-menu {
    position: absolute;
    display: grid;
    width: 232px;
    padding: 4px 0;
    border: 1px solid #d0d3d8;
    border-radius: 4px;
    background: #fff;
    box-shadow: 0 6px 20px rgb(0 0 0 / 0.3);
    color: #222;
    font-size: 13px;
  }
  .av-menu button {
    display: grid;
    grid-template-columns: 20px 1fr auto;
    gap: 8px;
    align-items: center;
    height: 28px;
    padding: 0 12px;
    border: 0;
    background: none;
    color: inherit;
    text-align: left;
    cursor: pointer;
  }
  .av-menu button:hover {
    background: #e8f5f3;
  }
  .av-menu i {
    font-size: 16px;
  }
  .av-menu kbd {
    color: #8a8f98;
    font: inherit;
    font-size: 12px;
  }
  .av-menu hr {
    margin: 4px 0;
    border: 0;
    border-top: 1px solid #e6e8eb;
  }
</style>
