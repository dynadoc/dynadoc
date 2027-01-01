<script lang="ts">
  import { onMount } from 'svelte'
  import { _ } from 'svelte-i18n'
  import {
    clearInk,
    endShow,
    goBack,
    goOn,
    handleShowKey,
    resetClock,
    setColor,
    setTool,
    show,
    showClock,
    toggleBlank,
    toggleFitWidth,
    togglePause,
    type ShowTool
  } from '../store/show.store'
  import { audienceShape, isPresenterSmall } from '../show/controller'
  import { arrangeShow } from '../show/arrange'
  import ShowPage from './ShowPage.svelte'
  import ShowInk from './ShowInk.svelte'
  import ShowList from './ShowList.svelte'

  const TOOLS: { id: ShowTool; label: string; icon: string }[] = [
    { id: 'laser', label: 'Laser pointer', icon: 'ph-cursor' },
    { id: 'pen', label: 'Pen', icon: 'ph-pen' },
    { id: 'highlighter', label: 'Highlighter', icon: 'ph-highlighter' },
    { id: 'eraser', label: 'Eraser', icon: 'ph-eraser' }
  ]
  const COLORS = ['#e03131', '#f59f00', '#2f9e44', '#1c7ed6', '#000000', '#ffffff']

  const _isMac = Boolean(window.presentationAPI?.arrange) && navigator.platform.startsWith('Mac')
  let _now = $state(Date.now())
  let _notesSize = $state(16)
  let _isListShown = $state(true)

  const _pages = $derived($show?.source.pages ?? [])
  const _index = $derived($show?.index ?? 0)
  const _isOver = $derived(_index >= _pages.length)
  const _hasNotes = $derived(_pages.some((page) => page.notes !== undefined))
  const _elapsed = $derived(
    Math.max(0, Math.floor((($showClock.pausedAt || _now) - $showClock.startedAt) / 1000))
  )

  const two = (n: number): string => String(n).padStart(2, '0')
  const time = (s: number): string =>
    `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`

  onMount(() => {
    const timer = setInterval(() => (_now = Date.now()), 500)
    const onKey = (event: KeyboardEvent): void => {
      // Small, it leaves the keyboard to the document.
      if ($isPresenterSmall || !handleShowKey(event)) return
      event.preventDefault()
      event.stopImmediatePropagation()
    }
    window.addEventListener('keydown', onKey, true)
    // The caret of the document must not take what is typed here.
    ;(document.activeElement as HTMLElement | null)?.blur?.()
    return () => {
      clearInterval(timer)
      window.removeEventListener('keydown', onKey, true)
    }
  })
</script>

{#snippet tool(label: string, icon: string, run: () => void, isOn = false)}
  <button
    type="button"
    class="pv-round"
    class:on={isOn}
    title={$_(label)}
    aria-label={$_(label)}
    onclick={run}
  >
    <i class="ph-bold {icon}"></i>
  </button>
{/snippet}

{#if $isPresenterSmall}
  <div class="pv-small" data-role="presenter-small">
    {@render tool('Previous', 'ph-caret-left', goBack)}
    <span>{Math.min(_index + 1, _pages.length)} / {_pages.length}</span>
    {@render tool('Next', 'ph-caret-right', goOn)}
    <span class="pv-clock">{time(_elapsed)}</span>
    {@render tool('Show presenter view', 'ph-corners-out', () => isPresenterSmall.set(false))}
    {@render tool('End show', 'ph-x', endShow)}
  </div>
{:else}
  <div class="presenter" class:mac={_isMac} data-role="presenter" data-index={_index}>
    <header>
      <button type="button" class="pv-bar" onclick={() => arrangeShow('audience')}>
        <i class="ph-bold ph-monitor-play"></i>{$_('Go to the show')}
      </button>
      <button type="button" class="pv-bar" onclick={() => arrangeShow('swap')}>
        <i class="ph-bold ph-arrows-left-right"></i>{$_('Swap screens')}
      </button>
      <button type="button" class="pv-bar" onclick={() => arrangeShow('fullscreen')}>
        <i class="ph-bold ph-corners-out"></i>{$_('Full screen')}
      </button>
      <button type="button" class="pv-bar" onclick={() => isPresenterSmall.set(true)}>
        <i class="ph-bold ph-pencil-simple"></i>{$_('Edit the document')}
      </button>
      <strong>{$show?.title}</strong>
      <button type="button" class="pv-bar end" onclick={endShow}>
        <i class="ph-bold ph-x-circle"></i>{$_('End show')}
      </button>
    </header>

    <main>
      <section class="pv-now">
        <div class="pv-times">
          <span class="pv-elapsed" data-role="elapsed">{time(_elapsed)}</span>
          {@render tool(
            $showClock.pausedAt ? 'Resume the timer' : 'Pause the timer',
            $showClock.pausedAt ? 'ph-play' : 'ph-pause',
            togglePause
          )}
          {@render tool('Restart the timer', 'ph-arrow-counter-clockwise', resetClock)}
          <span class="pv-clock">
            {new Date(_now).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
          </span>
        </div>
        <div class="pv-stage">
          <!-- As wide and high as the audience's screen: the same part of a page. -->
          <div class="pv-screen" style:aspect-ratio={$audienceShape} data-role="current-page">
            {#if $show && !_isOver}
              <ShowPage
                index={_index}
                step={$show.step}
                fitWidth={$show.fitWidth}
                scroll={$show.scroll}
              >
                {#snippet overlay()}<ShowInk index={_index} />{/snippet}
              </ShowPage>
            {:else}
              <p>{$_('End of show')}</p>
            {/if}
            {#if $show?.blank}
              <p class="pv-cover">
                {$_($show.blank === 'black' ? 'The screen is black' : 'The screen is white')}
              </p>
            {/if}
          </div>
        </div>
        <div class="pv-tools">
          {#each TOOLS as { id, label, icon } (id)}
            {@render tool(label, icon, () => setTool(id), $show?.tool === id)}
          {/each}
          {#if $show?.tool === 'pen' || $show?.tool === 'highlighter'}
            {#each COLORS as color (color)}
              <button
                type="button"
                class="pv-color"
                class:on={$show.color === color}
                style:background={color}
                aria-label={color}
                onclick={() => setColor(color)}
              ></button>
            {/each}
          {/if}
          {@render tool('Erase all ink', 'ph-trash', clearInk)}
          <i class="pv-line"></i>
          {@render tool('Page width', 'ph-magnifying-glass-plus', toggleFitWidth, $show?.fitWidth)}
          {@render tool(
            'Black screen',
            'ph-monitor',
            () => toggleBlank('black'),
            $show?.blank === 'black'
          )}
          {@render tool(
            'See all pages',
            'ph-squares-four',
            () => (_isListShown = !_isListShown),
            _isListShown
          )}
        </div>
        <nav>
          <button type="button" aria-label={$_('Previous')} disabled={!_index} onclick={goBack}>
            <i class="ph-bold ph-caret-left"></i>
          </button>
          <span data-role="position">
            {_isOver
              ? $_('End of show')
              : $_('Page {number} of {total}', {
                  values: { number: _index + 1, total: _pages.length }
                })}
          </span>
          <button type="button" aria-label={$_('Next')} disabled={_isOver} onclick={goOn}>
            <i class="ph-bold ph-caret-right"></i>
          </button>
        </nav>
      </section>

      <aside>
        <h2>{$_('Next page')}</h2>
        <div class="pv-next" class:tall={!_hasNotes} data-role="next-page">
          {#if _index + 1 < _pages.length}
            <ShowPage index={_index + 1} />
          {:else}
            <p>{$_('End of show')}</p>
          {/if}
        </div>
        {#if _hasNotes}
          <h2>
            {$_('Notes')}
            <span>
              {@render tool(
                'Larger text',
                'ph-plus',
                () => (_notesSize = Math.min(40, _notesSize + 2))
              )}
              {@render tool(
                'Smaller text',
                'ph-minus',
                () => (_notesSize = Math.max(10, _notesSize - 2))
              )}
            </span>
          </h2>
          <div class="pv-notes" style:font-size="{_notesSize}px">
            {#if _pages[_index]?.notes}{_pages[_index].notes}{:else}
              <em>{$_('No notes for this slide.')}</em>
            {/if}
          </div>
        {/if}
      </aside>
    </main>
    {#if _isListShown}<footer><ShowList row /></footer>{/if}
  </div>
{/if}

<style>
  .presenter {
    position: fixed;
    inset: 0;
    z-index: 100000;
    display: flex;
    flex-direction: column;
    background: #1f1f1f;
    color: #e4e4e4;
    font-family: var(--brand-font-sans, system-ui, sans-serif);
    font-size: 13px;
    user-select: none;
  }
  header {
    display: flex;
    gap: 4px;
    align-items: center;
    height: 40px;
    padding: 0 12px;
    background: #2b2b2b;
    /* The window has no title bar of its own: it is moved by this one. */
    -webkit-app-region: drag;
  }
  /* The buttons of the window stay over it on macOS. */
  .mac header {
    padding-left: 84px;
  }
  header strong {
    flex: 1;
    overflow: hidden;
    padding: 0 12px;
    color: #bdbdbd;
    font-weight: 500;
    text-align: center;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .pv-bar {
    display: flex;
    gap: 6px;
    align-items: center;
    height: 28px;
    padding: 0 10px;
    border: 0;
    border-radius: 3px;
    background: none;
    color: inherit;
    white-space: nowrap;
    cursor: pointer;
    -webkit-app-region: no-drag;
  }
  .pv-bar:hover {
    background: #444;
  }
  .end:hover {
    background: #c42b1c;
    color: #fff;
  }
  main {
    display: grid;
    flex: 1;
    grid-template-columns: minmax(0, 1fr) minmax(260px, 30%);
    min-height: 0;
  }
  .pv-now {
    display: flex;
    flex-direction: column;
    gap: 10px;
    min-width: 0;
    min-height: 0;
    padding: 12px 20px;
  }
  .pv-times,
  .pv-tools,
  nav {
    display: flex;
    gap: 8px;
    align-items: center;
  }
  .pv-elapsed,
  .pv-clock {
    font-variant-numeric: tabular-nums;
  }
  .pv-elapsed {
    font-size: 20px;
  }
  .pv-times .pv-clock {
    margin-left: auto;
    font-size: 20px;
  }
  .pv-stage {
    display: grid;
    flex: 1;
    place-items: center;
    min-height: 0;
    container-type: size;
  }
  .pv-screen {
    position: relative;
    max-width: 100cqw;
    max-height: 100cqh;
    height: 100cqh;
    overflow: hidden;
    background: #000;
    outline: 1px solid #4a4a4a;
  }
  .pv-screen p,
  .pv-next p {
    display: grid;
    place-items: center;
    height: 100%;
    margin: 0;
    color: #9a9a9a;
  }
  .pv-screen .pv-cover {
    position: absolute;
    inset: 0;
    background: rgb(0 0 0 / 0.7);
    color: #fff;
  }
  .pv-tools,
  nav {
    justify-content: center;
  }
  .pv-round,
  nav button {
    display: grid;
    flex: none;
    place-items: center;
    width: 32px;
    height: 32px;
    border: 1px solid #5c5c5c;
    border-radius: 50%;
    background: none;
    color: inherit;
    font-size: 15px;
    cursor: pointer;
  }
  .pv-times .pv-round,
  aside .pv-round {
    width: 24px;
    height: 24px;
    border: 0;
    font-size: 13px;
  }
  .pv-round:hover,
  nav button:hover:enabled {
    background: #444;
  }
  .pv-round.on {
    border-color: transparent;
    background: var(--color-primary, #00b8a5);
    color: #fff;
  }
  nav button:disabled {
    opacity: 0.35;
    cursor: default;
  }
  nav span {
    min-width: 130px;
    font-size: 15px;
    text-align: center;
  }
  .pv-color {
    width: 18px;
    height: 18px;
    padding: 0;
    border: 1px solid #777;
    border-radius: 50%;
    cursor: pointer;
  }
  .pv-color.on {
    outline: 2px solid #fff;
    outline-offset: 1px;
  }
  .pv-line {
    width: 1px;
    height: 20px;
    background: #4a4a4a;
  }
  aside {
    display: flex;
    flex-direction: column;
    min-height: 0;
    padding: 12px 16px;
    border-left: 1px solid #383838;
  }
  h2 {
    display: flex;
    justify-content: space-between;
    align-items: center;
    height: 28px;
    margin: 0;
    color: #bdbdbd;
    font-size: 13px;
    font-weight: 500;
  }
  h2 span {
    display: flex;
  }
  .pv-next {
    flex: none;
    height: 34%;
    background: #2b2b2b;
  }
  .pv-next.tall {
    flex: 1;
    height: auto;
    min-height: 0;
  }
  .pv-notes {
    flex: 1;
    overflow-y: auto;
    line-height: 1.5;
    white-space: pre-wrap;
    user-select: text;
  }
  .pv-notes em {
    color: #8a8a8a;
  }
  footer {
    flex: none;
    border-top: 1px solid #383838;
    background: #262626;
  }
  .pv-small {
    position: fixed;
    right: 24px;
    bottom: 48px;
    z-index: 100000;
    display: flex;
    gap: 8px;
    align-items: center;
    padding: 6px 10px;
    border-radius: 24px;
    background: #2b2b2b;
    box-shadow: 0 6px 24px rgb(0 0 0 / 0.35);
    color: #e4e4e4;
    font-size: 13px;
  }
  .pv-small .pv-round {
    border: 0;
  }
</style>
