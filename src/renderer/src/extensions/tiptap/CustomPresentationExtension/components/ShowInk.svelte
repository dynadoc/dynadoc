<script lang="ts">
  import { pointAt, setInk, show, type Stroke } from '../store/show.store'

  let { index }: { index: number } = $props()

  const _info = $derived($show?.source.pages[index])
  const _strokes = $derived($show?.ink[index] ?? [])
  const _tool = $derived($show?.tool ?? 'none')
  let _line = $state<Stroke | null>(null)
  let _svg: SVGSVGElement

  const _unit = $derived((_info?.width ?? 794) / 400)
  const round = (n: number): number => Math.round(n * 10_000) / 10_000

  function place(event: PointerEvent): [number, number] {
    const box = _svg.getBoundingClientRect()
    return [
      round((event.clientX - box.left) / box.width),
      round((event.clientY - box.top) / box.height)
    ]
  }

  const path = ({ points }: Stroke): string =>
    points.map(([x, y], i) => `${i ? 'L' : 'M'}${x * _info!.width} ${y * _info!.height}`).join('')

  function erase([x, y]: [number, number]): void {
    const near = ([a, b]: [number, number]): boolean =>
      Math.hypot((a - x) * _info!.width, (b - y) * _info!.height) < _unit * 5
    const kept = _strokes.filter(({ points }) => !points.some(near))
    if (kept.length !== _strokes.length) setInk(index, kept)
  }

  function down(event: PointerEvent): void {
    if (event.button !== 0 || _tool === 'none' || _tool === 'laser') return
    event.stopPropagation()
    _svg.setPointerCapture(event.pointerId)
    if (_tool === 'eraser') return erase(place(event))
    _line = { tool: _tool, color: $show!.color, points: [place(event)] }
  }

  function move(event: PointerEvent): void {
    if (_tool === 'laser') return pointAt(place(event))
    if (_tool === 'eraser' && event.buttons & 1) return erase(place(event))
    _line?.points.push(place(event))
  }

  function up(): void {
    if (!_line) return
    const { points } = _line
    // A click leaves a dot.
    if (points.length === 1) points.push([points[0][0] + 0.0005, points[0][1]])
    setInk(index, [..._strokes, $state.snapshot(_line) as Stroke])
    _line = null
  }
</script>

{#if _info}
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <svg
    bind:this={_svg}
    viewBox="0 0 {_info.width} {_info.height}"
    data-tool={_tool}
    class:is-drawing={_tool !== 'none'}
    onpointerdown={down}
    onpointermove={move}
    onpointerup={up}
    onpointercancel={up}
    onpointerleave={() => _tool === 'laser' && pointAt(null)}
  >
    {#each _line ? [..._strokes, _line] : _strokes as stroke, i (i)}
      <path
        d={path(stroke)}
        stroke={stroke.color}
        stroke-width={stroke.tool === 'pen' ? _unit : _unit * 6}
        opacity={stroke.tool === 'pen' ? 1 : 0.4}
      />
    {/each}
    {#if $show?.laser && _tool === 'laser'}
      {@const [x, y] = $show.laser}
      <circle class="glow" cx={x * _info.width} cy={y * _info.height} r={_unit * 5} />
      <circle class="dot" cx={x * _info.width} cy={y * _info.height} r={_unit * 1.8} />
    {/if}
  </svg>
{/if}

<style>
  svg {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    pointer-events: none;
    touch-action: none;
  }
  .is-drawing {
    pointer-events: auto;
    cursor: crosshair;
  }
  [data-tool='laser'] {
    cursor: none;
  }
  path {
    fill: none;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .dot {
    fill: #ff2d2d;
  }
  .glow {
    fill: #ff2d2d;
    opacity: 0.3;
  }
</style>
