<script lang="ts">
  /** Everything a shape has, in numbers: its size, its place, its line and its text. */
  import { onDestroy } from 'svelte'
  import { _ } from 'svelte-i18n'
  import OptionsDialog from '../../../../components/common/modal/OptionsDialog.svelte'
  import DialogButtons from '../../../../components/common/actions/formatting/table/DialogButtons.svelte'
  import { _$_shapeDialog } from '../../../../stores/shape.store'
  import type { LineEnd } from '../geometry/catalogue'
  import { isOpenShape } from '../paintShape'
  import { changeSelected, selectedShapes } from '../shapeActions'
  import { DASHES, ENDS, WRAPS } from '../shapeChoices'
  import type { DocShape, ShapeDash } from '../shape.types'

  const shapes = selectedShapes().map(({ shape }) => shape)
  const first = shapes[shapes.length - 1] as DocShape | undefined
  const isAlone = shapes.length === 1
  const isOpen = shapes.every(isOpenShape)
  const ratio = first ? first.width / (first.height || 1) : 1

  const PIXELS_PER_CM = 96 / 2.54
  const inCm = (pixels = 0): number => Math.round((pixels / PIXELS_PER_CM) * 100) / 100
  /** A side that is not changed keeps its size to the pixel. */
  const inPixels = (cm: number, before = 0): number =>
    Number(cm) === inCm(before) ? before : Math.round((Number(cm) || 0) * PIXELS_PER_CM)

  let _width = $state(inCm(first?.width))
  let _height = $state(inCm(first?.height))
  let _isLocked = $state(false)
  let _x = $state(inCm(first?.x))
  let _y = $state(inCm(first?.y))
  let _angle = $state(first?.angle ?? 0)
  let _opacity = $state(Math.round((1 - (first?.opacity ?? 1)) * 100))
  let _wrap = $state(first?.wrap ?? 'front')
  let _dash = $state<ShapeDash>(first?.dash ?? 'solid')
  let _start = $state<LineEnd>(first?.start ?? 'none')
  let _end = $state<LineEnd>(first?.end ?? 'none')
  let _effect = $state(first?.effect ?? '')

  const close = (): void => _$_shapeDialog.set(false)
  const within = (value: number, least: number, most: number): number =>
    Math.min(most, Math.max(least, Number(value) || 0))

  function apply(): void {
    changeSelected((shape) => ({
      ...(isAlone && {
        width: within(inPixels(_width, shape.width), 0, 5000),
        height: within(inPixels(_height, shape.height), 0, 5000),
        x: inPixels(_x, shape.x),
        y: inPixels(_y, shape.y)
      }),
      angle: ((Math.round(_angle || 0) % 360) + 360) % 360 || undefined,
      opacity: _opacity ? 1 - within(_opacity, 0, 100) / 100 : undefined,
      wrap: _wrap,
      dash: _dash === 'solid' ? undefined : _dash,
      effect: (_effect || undefined) as DocShape['effect'],
      ...(isOpenShape(shape) && {
        start: _start === 'none' ? undefined : _start,
        end: _end === 'none' ? undefined : _end
      })
    }))
    close()
  }
  onDestroy(close)
</script>

<OptionsDialog title={$_('Shape Options')} size="form" onClose={close} onEnter={apply}>
  <div class="ld-body ld-form">
    {#if isAlone}
      <div class="pair">
        <label>
          {$_('Width')} (cm)
          <input
            type="number"
            step="0.1"
            min="0"
            bind:value={_width}
            oninput={() => _isLocked && (_height = Math.round((_width / ratio) * 100) / 100)}
          />
        </label>
        <label>
          {$_('Height')} (cm)
          <input
            type="number"
            step="0.1"
            min="0"
            bind:value={_height}
            oninput={() => _isLocked && (_width = Math.round(_height * ratio * 100) / 100)}
          />
        </label>
      </div>
      <label class="check">
        <input type="checkbox" bind:checked={_isLocked} />
        {$_('Lock aspect ratio')}
      </label>
      {#if _wrap !== 'inline'}
        <div class="pair">
          <label>
            {$_('From the left')} (cm)<input type="number" step="0.1" bind:value={_x} />
          </label>
          <label>
            {$_('From the paragraph')} (cm)<input type="number" step="0.1" bind:value={_y} />
          </label>
        </div>
      {/if}
    {/if}
    <div class="pair">
      <label>{$_('Rotation')} (°)<input type="number" bind:value={_angle} /></label>
      <label>
        {$_('Transparency')} (%)<input type="number" min="0" max="100" bind:value={_opacity} />
      </label>
    </div>
    <label>
      {$_('Wrap Text')}
      <select bind:value={_wrap}>
        {#each WRAPS as { id, name } (id)}<option value={id}>{$_(name)}</option>{/each}
      </select>
    </label>
    <label>
      {$_('Line style')}
      <select bind:value={_dash}>
        {#each DASHES as { id, name } (id)}<option value={id}>{$_(name)}</option>{/each}
      </select>
    </label>
    {#if isOpen}
      <div class="pair">
        <label>
          {$_('Start')}
          <select bind:value={_start}>
            {#each ENDS as { id, name } (id)}<option value={id}>{$_(name)}</option>{/each}
          </select>
        </label>
        <label>
          {$_('End')}
          <select bind:value={_end}>
            {#each ENDS as { id, name } (id)}<option value={id}>{$_(name)}</option>{/each}
          </select>
        </label>
      </div>
    {/if}
    <label>
      {$_('Shape Effects')}
      <select bind:value={_effect}>
        <option value="">{$_('None')}</option>
        <option value="shadow">{$_('Shadow')}</option>
        <option value="glow">{$_('Glow')}</option>
      </select>
    </label>
  </div>
  <DialogButtons onApply={apply} onClose={close} />
</OptionsDialog>

<style>
  label {
    display: flex;
    gap: 8px;
    align-items: center;
    justify-content: space-between;
    margin: 6px 0;
  }
  label.check {
    justify-content: flex-start;
  }
  .pair {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 0 16px;
  }
  input[type='number'] {
    width: 72px;
  }
  .pair select {
    width: 92px;
  }
</style>
