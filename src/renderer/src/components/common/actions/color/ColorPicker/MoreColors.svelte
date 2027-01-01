<script lang="ts">
  import { _ } from 'svelte-i18n'
  import { GRAYS, fromHsv, fromRgb, honeycomb, isHex, toHex, toHsv, toRgb } from './colors'

  let {
    color = '#4874CB',
    hasOpacity = false,
    onPick,
    onCancel
  }: {
    color?: string
    hasOpacity?: boolean
    onPick: (color: string) => void
    onCancel: () => void
  } = $props()

  const CELL = 9
  const CELLS = honeycomb()
  const HEXAGON = Array.from({ length: 6 }, (_, i) => {
    const angle = (Math.PI / 3) * i + Math.PI / 6
    return `${(Math.cos(angle) * CELL * 1.155).toFixed(2)},${(Math.sin(angle) * CELL * 1.155).toFixed(2)}`
  }).join(' ')

  let _tab = $state<'standard' | 'custom'>('standard')
  // The dialog starts from the color it is opened with, and then has its own.
  // svelte-ignore state_referenced_locally
  let _hsv = $state(toHsv(color))
  let _opacity = $state(100)

  const _hex = $derived(fromHsv(_hsv))
  const _rgb = $derived(toRgb(_hex))
  const _result = $derived(
    _opacity < 100
      ? _hex +
          Math.round(_opacity * 2.55)
            .toString(16)
            .padStart(2, '0')
            .toUpperCase()
      : _hex
  )

  /** A gray has no hue: the slider must not jump to red for it. */
  function set(hex: string): void {
    const next = toHsv(hex)
    _hsv = next.s === 0 || next.v === 0 ? { ...next, h: _hsv.h } : next
  }

  function setChannel(index: number, value: string): void {
    const next = [..._rgb] as [number, number, number]
    next[index] = Math.min(255, Math.max(0, Number(value) || 0))
    set(fromRgb(...next))
  }

  function drag(event: PointerEvent): void {
    const area = event.currentTarget as HTMLElement
    if (event.type === 'pointerdown') area.setPointerCapture(event.pointerId)
    else if (!area.hasPointerCapture(event.pointerId)) return
    const box = area.getBoundingClientRect()
    const part = (n: number): number => Math.min(1, Math.max(0, n))
    _hsv = {
      h: _hsv.h,
      s: part((event.clientX - box.left) / box.width),
      v: 1 - part((event.clientY - box.top) / box.height)
    }
  }

  function moveByKey(event: KeyboardEvent): void {
    const [ds, dv] =
      {
        ArrowLeft: [-0.02, 0],
        ArrowRight: [0.02, 0],
        ArrowUp: [0, 0.02],
        ArrowDown: [0, -0.02]
      }[event.key] ?? []
    if (ds === undefined) return
    event.preventDefault()
    const part = (n: number): number => Math.min(1, Math.max(0, n))
    _hsv = { h: _hsv.h, s: part(_hsv.s + ds), v: part(_hsv.v + dv!) }
  }
</script>

<div class="tabs" role="tablist">
  {#each ['standard', 'custom'] as const as tab (tab)}
    <button
      type="button"
      role="tab"
      aria-selected={_tab === tab}
      class:on={_tab === tab}
      onclick={() => (_tab = tab)}
    >
      {$_(tab === 'standard' ? 'Standard' : 'Custom')}
    </button>
  {/each}
</div>

{#if _tab === 'standard'}
  <div class="comb">
    <svg viewBox="-122 -106 244 252" role="listbox" aria-label={$_('Colors')}>
      {#each CELLS as cell (`${cell.x},${cell.y}`)}
        <!-- svelte-ignore a11y_click_events_have_key_events -->
        <polygon
          points={HEXAGON}
          transform="translate({cell.x * CELL * 2} {cell.y * CELL * 2})"
          fill={cell.color}
          class:on={cell.color === _hex}
          role="option"
          aria-selected={cell.color === _hex}
          aria-label={cell.color}
          tabindex="-1"
          onclick={() => set(cell.color)}
          ondblclick={() => onPick(cell.color)}
        />
      {/each}
      {#each GRAYS as gray, i (i)}
        <!-- svelte-ignore a11y_click_events_have_key_events -->
        <rect
          x={-112.5 + i * 15}
          y="118"
          width="15"
          height="18"
          fill={gray}
          class:on={gray === _hex}
          role="option"
          aria-selected={gray === _hex}
          aria-label={gray}
          tabindex="-1"
          onclick={() => set(gray)}
          ondblclick={() => onPick(gray)}
        />
      {/each}
    </svg>
  </div>
{:else}
  <div
    class="field"
    style:--hue={_hsv.h}
    role="slider"
    tabindex="0"
    aria-label={$_('Saturation and brightness')}
    aria-valuenow={Math.round(_hsv.s * 100)}
    onpointerdown={drag}
    onpointermove={drag}
    onkeydown={moveByKey}
  >
    <span class="dot" style:left="{_hsv.s * 100}%" style:top="{(1 - _hsv.v) * 100}%"></span>
  </div>
  <input
    class="hue"
    type="range"
    min="0"
    max="359"
    aria-label={$_('Hue')}
    value={_hsv.h}
    oninput={(event) => (_hsv = { ..._hsv, h: Number(event.currentTarget.value) })}
  />
  {#if hasOpacity}
    <label class="opacity">
      <span>{$_('Opacity')}</span>
      <input type="range" min="0" max="100" bind:value={_opacity} />
      <span>{_opacity}%</span>
    </label>
  {/if}
  <div class="numbers">
    <label class="hex">
      <input
        type="text"
        maxlength="7"
        value={_hex}
        onchange={(event) => {
          if (isHex(event.currentTarget.value)) set(toHex(event.currentTarget.value))
          event.currentTarget.value = _hex
        }}
      />
      <span>Hex</span>
    </label>
    {#each ['R', 'G', 'B'] as name, i (name)}
      <label>
        <input
          type="number"
          min="0"
          max="255"
          value={_rgb[i]}
          oninput={(event) => setChannel(i, event.currentTarget.value)}
        />
        <span>{name}</span>
      </label>
    {/each}
  </div>
{/if}

<div class="end">
  <span class="compare" title={$_('New and current color')}>
    <i style:background={_result}></i><i style:background={color}></i>
  </span>
  <button type="button" onclick={onCancel}>{$_('Cancel')}</button>
  <button type="button" class="ok" onclick={() => onPick(_result)}>{$_('OK')}</button>
</div>

<style>
  .tabs {
    display: flex;
    gap: 14px;
    border-bottom: 1px solid var(--rb-line);
  }
  .tabs button {
    margin-bottom: -1px;
    padding: 2px 0 6px;
    border: 0;
    border-bottom: 2px solid transparent;
    background: none;
    color: inherit;
    font: inherit;
  }
  .tabs .on {
    border-color: var(--color-primary);
    font-weight: 600;
  }
  /* A global rule makes a drawing as large as what holds it. */
  .comb {
    width: 224px;
    height: 231px;
    margin-top: 8px;
  }
  .comb :is(polygon, rect) {
    outline: none;
    stroke: var(--color-base-100);
    stroke-width: 0.6;
  }
  .comb :is(polygon, rect):is(:hover, .on) {
    stroke: var(--color-base-content);
    stroke-width: 2;
    paint-order: stroke;
  }
  .field {
    position: relative;
    height: 150px;
    margin-top: 10px;
    border-radius: 4px;
    background:
      linear-gradient(to top, #000, transparent),
      linear-gradient(to right, #fff, hsl(var(--hue) 100% 50%));
    touch-action: none;
  }
  .dot {
    position: absolute;
    width: 12px;
    height: 12px;
    margin: -6px;
    border: 2px solid #fff;
    border-radius: 50%;
    box-shadow: 0 0 0 1px rgb(0 0 0 / 0.45);
    pointer-events: none;
  }
  .hue {
    display: block;
    width: 100%;
    height: 12px;
    margin: 10px 0 0;
    border-radius: 6px;
    background: linear-gradient(to right, #f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00);
    appearance: none;
  }
  .hue::-webkit-slider-thumb {
    width: 14px;
    height: 14px;
    border: 2px solid #fff;
    border-radius: 50%;
    background: transparent;
    box-shadow: 0 0 0 1px rgb(0 0 0 / 0.45);
    appearance: none;
  }
  .opacity {
    display: grid;
    grid-template-columns: auto 1fr 34px;
    gap: 8px;
    align-items: center;
    margin-top: 8px;
    font-size: 11.5px;
  }
  .opacity input {
    width: 100%;
    accent-color: var(--color-primary);
  }
  .numbers {
    display: grid;
    grid-template-columns: 1.7fr 1fr 1fr 1fr;
    gap: 6px;
    margin-top: 10px;
  }
  .numbers label {
    display: grid;
    gap: 2px;
    font-size: 11px;
    text-align: center;
  }
  .numbers span {
    opacity: 0.6;
  }
  .numbers input {
    box-sizing: border-box;
    width: 100%;
    height: 24px;
    padding: 0 4px;
    border: 1px solid var(--rb-line);
    border-radius: 4px;
    background: var(--color-base-100);
    color: inherit;
    font: inherit;
    text-align: center;
    appearance: textfield;
  }
  .numbers input::-webkit-inner-spin-button {
    display: none;
  }
  .end {
    display: flex;
    gap: 6px;
    align-items: center;
    margin-top: 12px;
  }
  .compare {
    display: flex;
    flex: 1;
  }
  .compare i {
    width: 26px;
    height: 22px;
    border: 1px solid var(--rb-line);
  }
  .end button {
    height: 26px;
    padding: 0 12px;
    border: 1px solid var(--rb-line);
    border-radius: 4px;
    background: none;
    color: inherit;
    font: inherit;
  }
  .end button:hover {
    background: var(--rb-hover);
  }
  .end .ok {
    border-color: transparent;
    background: var(--color-primary);
    color: var(--color-primary-content);
  }
</style>
