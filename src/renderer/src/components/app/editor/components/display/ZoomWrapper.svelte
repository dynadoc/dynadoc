<script lang="ts">
  import { onMount, onDestroy, tick } from 'svelte'
  import { _ } from 'svelte-i18n'
  import {
    registerZoomControls,
    unregisterZoomControls,
    forceZoomControlsVisibilitySync
  } from './zoomControlsRegistry'
  import { _$_documentEditorsList } from '../../../../../stores/editor.store'
  import { _$_isZoomDialog } from '../../../../../stores/documentView.store'
  import type { DocumentEditorModel } from '../../../../../models/Document'

  // Props in Svelte 5
  let {
    __zoomControlContainer = null,
    __zoomKey = null,
    /** The width of the page. When there is less room, the page is made to fit. */
    __pageWidth = 0,
    __pageHeight = 0,
    min = 10,
    max = 400,
    step = 10
  } = $props()
  const activeDocumentEditorStore = _$_documentEditorsList.getActive()
  let _activeEditor = $state<DocumentEditorModel | null>(null)

  $effect(() => {
    _activeEditor = $activeDocumentEditorStore
  })

  const MIN_ZOOM = min
  const MAX_ZOOM = max

  let controlsEl = $state<HTMLElement | null>(null)
  let containerEl = $state<HTMLElement>()
  let contentEl = $state<HTMLElement>()

  /** What the user chose. Until then, the page fits the room there is. */
  let _chosen = $state<number | null>(null)
  let _room = $state(0)
  let _contentHeight = $state(0)

  const _fit = $derived(
    _room && __pageWidth > _room ? Math.max(MIN_ZOOM, (_room / __pageWidth) * 100) : 100
  )
  const zoom = $derived(_chosen ?? _fit)
  const scale = $derived(zoom / 100)
  const zoomLabel = $derived(Math.round(zoom))
  // A transform does not change the room its element takes. With another size than 100%,
  // the box around it gets the size that is seen, so that each side can be scrolled to.
  const _isSized = $derived(scale !== 1 || __pageWidth > _room)
  const _contentWidth = $derived(Math.max(_room / scale, __pageWidth))

  $effect(() => {
    if (!containerEl || !contentEl) return undefined
    const [container, content] = [containerEl, contentEl]
    const observer = new ResizeObserver(() => {
      _room = container.clientWidth
      _contentHeight = content.offsetHeight
    })
    observer.observe(container)
    observer.observe(content)
    container.addEventListener('wheel', handleWheel, { passive: false })
    container.addEventListener('touchstart', startPinch, { passive: false })
    container.addEventListener('touchmove', pinch, { passive: false })
    return () => {
      observer.disconnect()
      container.removeEventListener('wheel', handleWheel)
      container.removeEventListener('touchstart', startPinch)
      container.removeEventListener('touchmove', pinch)
    }
  })

  function clampZoom(value: number) {
    return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, value))
  }

  function setZoom(value: number) {
    _chosen = clampZoom(value)
  }

  /** Zooms, and keeps what is at a point of the window where it is. */
  async function zoomAt(value: number, x: number, y: number) {
    const scroller = containerEl?.closest('.editor-shell')
    const before = contentEl?.getBoundingClientRect()
    const old = scale
    setZoom(value)
    if (!scroller || !before) return
    await tick()
    const after = contentEl!.getBoundingClientRect()
    scroller.scrollLeft += after.left + ((x - before.left) / old) * scale - x
    scroller.scrollTop += after.top + ((y - before.top) / old) * scale - y
  }

  function zoomIn() {
    setZoom(zoom + step)
  }

  function zoomOut() {
    setZoom(zoom - step)
  }

  /** The width of the page fits again, and follows the window. */
  function fitToWindow() {
    _chosen = null
    if (__pageWidth && __pageWidth <= _room) return
    if (__pageWidth || !containerEl) return
    const target = contentEl?.firstElementChild as HTMLElement | null
    const width = target?.scrollWidth || containerEl.clientWidth
    const height = target?.scrollHeight || containerEl.clientHeight
    if (width && height) {
      setZoom(Math.min(containerEl.clientWidth / width, containerEl.clientHeight / height) * 100)
    }
  }

  /** The width of the page, or the whole page, fills the window. */
  function fit(what: 'width' | 'page') {
    const shell = containerEl?.closest('.editor-shell')
    if (!shell || !__pageWidth) return fitToWindow()
    const style = getComputedStyle(shell)
    const height =
      shell.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom)
    const width = (_room / __pageWidth) * 100
    setZoom(
      what === 'page' && __pageHeight ? Math.min(width, (height / __pageHeight) * 100) : width
    )
  }

  function handleWheel(event: WheelEvent) {
    if (!event.ctrlKey && !event.metaKey) return
    event.preventDefault()
    void zoomAt(zoom + (event.deltaY < 0 ? step : -step), event.clientX, event.clientY)
  }

  let _pinch: { distance: number; zoom: number } | null = null
  const spread = ([a, b]: TouchList): number =>
    Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)

  function startPinch(event: TouchEvent) {
    if (event.touches.length !== 2) {
      _pinch = null
      return
    }
    event.preventDefault()
    _pinch = { distance: spread(event.touches), zoom }
  }

  function pinch(event: TouchEvent) {
    if (!_pinch || event.touches.length !== 2) return
    event.preventDefault()
    const [a, b] = event.touches
    void zoomAt(
      (_pinch.zoom * spread(event.touches)) / _pinch.distance,
      (a.clientX + b.clientX) / 2,
      (a.clientY + b.clientY) / 2
    )
  }

  onMount(() => {
    if (__zoomControlContainer && controlsEl) {
      __zoomControlContainer.appendChild(controlsEl)
      registerZoomControls(
        __zoomKey || __zoomControlContainer.id || __zoomControlContainer,
        controlsEl,
        { get: () => zoom, set: setZoom, fit }
      )
      forceZoomControlsVisibilitySync()
    }
  })

  onDestroy(() => {
    if (__zoomControlContainer && controlsEl) {
      unregisterZoomControls(
        __zoomKey || __zoomControlContainer.id || __zoomControlContainer,
        controlsEl
      )
      if (__zoomControlContainer.contains(controlsEl)) {
        __zoomControlContainer.removeChild(controlsEl)
      }
    }
  })
</script>

<div class="zoom-container" bind:this={containerEl}>
  <div
    class="zoom-size"
    style:width={_isSized ? `${_contentWidth * scale}px` : null}
    style:height={_isSized ? `${_contentHeight * scale}px` : null}
  >
    <div
      class="zoom-content"
      class:is-sized={_isSized}
      bind:this={contentEl}
      style:transform="scale({scale})"
      style:width={_isSized ? `${_contentWidth}px` : null}
    >
      <slot />
    </div>
  </div>
</div>

<!-- {#if false} -->
<!-- zk={__zoomKey}&&aid
{_activeEditor?.uuid} ---
{JSON.stringify (_activeEditor)} -->
{#if __zoomControlContainer}
  <!-- {#if  _activeEditor?.uuid === __zoomKey}
true {_activeEditor?.uuid}
{:else}
false
ucao ceremonie, geometre, video demo dynadoc
{/if}
{#if  _activeEditor?.uuid === __zoomKey} -->
  <div bind:this={controlsEl} class="flex items-center h-full px-3 gap-2 hidden">
    <button
      onclick={() => _$_isZoomDialog.set(true)}
      title={$_('Zoom')}
      class="w-10 text-right font-mono text-[10px] hover:text-base-content cursor-pointer"
    >
      {zoomLabel}%
    </button>

    <div class="flex items-center gap-2 group">
      <button
        onclick={zoomOut}
        title={$_('Zoom out')}
        aria-label={$_('Zoom out')}
        class="opacity-50 hover:opacity-100"
      >
        <i class="ph-bold ph-minus"></i>
      </button>

      <div class="relative w-20 h-0.5 bg-[var(--hover)]">
        <div
          class="absolute h-full bg-base-variant"
          style="width: {(zoom / MAX_ZOOM) * 100}%"
        ></div>
        <!-- <div class="absolute h-full bg-orange-500" style="width: {(zoomLevel / MAX_ZOOM) * 100}%"></div> -->
        <input
          type="range"
          aria-label={$_('Zoom')}
          min={MIN_ZOOM}
          max={MAX_ZOOM}
          value={zoom}
          oninput={(event) => setZoom(event.currentTarget.valueAsNumber)}
          class="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
        />
      </div>

      <button
        onclick={zoomIn}
        title={$_('Zoom in')}
        aria-label={$_('Zoom in')}
        class="opacity-50 hover:opacity-100"
      >
        <i class="ph-bold ph-plus"></i>
      </button>
    </div>

    <button
      onclick={fitToWindow}
      class="ml-2 flex items-center justify-center w-7 h-full hover:bg-[color-mix(in_srgb,var(--color-base-white)_10%,transparent)] transition-colors"
      title={$_('Fit to the window')}
      aria-label={$_('Fit to the window')}
    >
      <i class="ph-bold ph-frame-corners text-[14px]"></i>
    </button>

    <!-- <div class="flex items-center gap-1 ml-2">
      {#each presetSteps as preset}
        <button
          onclick={() => setZoom(preset)}
          class="text-[9px] px-1.5 py-0.5 rounded bg-[color-mix(in_srgb,var(--color-base-white)_5%,transparent)] hover:bg-[color-mix(in_srgb,var(--color-base-white)_10%,transparent)]"
        >
          {preset}%
        </button>
      {/each}
    </div> -->
  </div>
  <!-- {/if} -->
{/if}

<style>
  .zoom-container {
    width: 100%;
    height: 100%;
    /* Ensure the container is the relative parent */
    position: relative;
    /* A finger scrolls. Two of them are read by this component. */
    touch-action: pan-x pan-y;
  }

  .zoom-size,
  .zoom-content {
    width: 100%;
    height: 100%;
  }

  .zoom-content {
    transform-origin: 0 0;
    /* No `will-change` here: it kept the whole document, not just the visible
       part, in a graphics layer of its own for as long as it was open. */
  }

  .zoom-content.is-sized {
    height: max-content;
  }

  .zoom-controls-container.hidden {
    display: none !important;
  }

  /* Custom Adobe Slider Styling */
  .theme-range-slider {
    @apply absolute w-full appearance-none bg-transparent cursor-pointer z-10;
  }

  /* The Thumb - Classic Adobe Square Thumb */
  .theme-range-slider::-webkit-slider-thumb {
    @apply appearance-none w-2 h-4 bg-[#bbb] border bg-[var(--color-base-400)] rounded-[1px] hover:bg-[color-mix(in_srgb,var(--color-base-white)_100%,transparent)] active:bg-[var(--accent)] transition-colors shadow-sm;
    margin-top: -1px; /* Center alignment */
  }

  .theme-range-slider::-moz-range-thumb {
    @apply w-2 h-4 bg-[#bbb] border bg-[var(--color-base-400)] rounded-[1px] hover:bg-[color-mix(in_srgb,var(--color-base-white)_100%,transparent)] active:bg-[var(--accent)] transition-colors;
  }

  /* Remove default focuses */
  .theme-range-slider:focus {
    outline: none;
  }

  /* Input range thumb cleanup for Photoshop feel */
  input[type='range']::-webkit-slider-thumb {
    appearance: none;
    height: 12px;
    width: 12px;
  }
</style>
