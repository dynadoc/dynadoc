<script lang="ts">
  /* eslint-disable svelte/no-dom-manipulating --
     `_host` has no content of Svelte: the page is made by its source. */
  import { untrack, type Snippet } from 'svelte'
  import { show } from '../store/show.store'
  import { playTransition, showSteps } from '../show/effects'

  type Props = {
    index: number
    /** The page the audience sees: videos and movements play. */
    live?: boolean
    /** What is on the page after this many clicks; everything when absent. */
    step?: number
    forward?: boolean
    fitWidth?: boolean
    scroll?: number
    overlay?: Snippet
  }
  let {
    index,
    live = false,
    step = Number.MAX_SAFE_INTEGER,
    forward = false,
    fitWidth = false,
    scroll = 0,
    overlay
  }: Props = $props()

  let _width = $state(0)
  let _height = $state(0)
  let _host: HTMLElement
  let _page: HTMLElement | null = null

  const _source = $derived($show?.source)
  const _info = $derived(_source?.pages[index])
  const _scale = $derived(
    _info
      ? fitWidth
        ? _width / _info.width
        : Math.min(_width / _info.width, _height / _info.height)
      : 0
  )
  const _left = $derived(_info ? (_width - _info.width * _scale) / 2 : 0)
  const _top = $derived.by(() => {
    const room = _info ? _height - _info.height * _scale : 0
    return room >= 0 ? room / 2 : room * scroll
  })

  let _shown: { index: number; version: number } | null = null
  $effect(() => {
    const version = $show?.version ?? 0
    if (!_source || !_info) {
      _host.replaceChildren()
      _page = null
      _shown = null
      return
    }
    // Every click changes the state; the page is only made again for another one.
    if (_shown?.index === index && _shown.version === version) return
    const isMove = _shown !== null && _shown.index !== index
    _shown = { index, version }
    const [source, info] = [_source, _info]
    untrack(() => {
      const before = _page
      const page = source.render(index, live)
      page.style.position = 'absolute'
      page.style.inset = '0 auto auto 0'
      _page = page
      _host.append(page)
      for (const el of page.querySelectorAll<HTMLElement>('[data-show-scroll]')) {
        const [x, y] = el.dataset.showScroll!.split(',').map(Number)
        el.scrollTo(x, y)
      }
      showSteps(page, step, live && forward)
      const leave = (): void => _host.replaceChildren(...(_page ? [_page] : []))
      const transition = live && forward && isMove ? playTransition(page, info) : null
      if (!before || !transition) return leave()
      transition.onfinish = transition.oncancel = leave
    })
  })

  let _step = -1
  $effect(() => {
    const isNext = step > _step
    _step = step
    if (_page) showSteps(_page, step, live && isNext && untrack(() => forward))
  })
</script>

<div class="show-page" bind:clientWidth={_width} bind:clientHeight={_height}>
  <div
    class="sheet"
    style:width="{_info?.width ?? 0}px"
    style:height="{_info?.height ?? 0}px"
    style:transform="translate({_left}px, {_top}px) scale({_scale})"
  >
    <div class="host" class:still={!live} bind:this={_host} inert={!live}></div>
    {@render overlay?.()}
  </div>
</div>

<style>
  .show-page {
    /* What changes in it does not lay out the document behind. */
    contain: strict;
    position: relative;
    width: 100%;
    height: 100%;
    overflow: hidden;
  }
  .sheet {
    position: absolute;
    top: 0;
    left: 0;
    overflow: hidden;
    transform-origin: 0 0;
    background: #fff;
    color-scheme: light;
  }
  .host {
    position: absolute;
    inset: 0;
  }
  .still {
    pointer-events: none;
  }
</style>
