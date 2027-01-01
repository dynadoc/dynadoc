<script lang="ts">
  /** "Borders and Shading": a line, and the sides it is for. */
  import { _ } from 'svelte-i18n'
  import {
    selectedCells,
    setBorders,
    setCellAttrs,
    type Borders,
    type BorderPlace,
    type Side
  } from '../../../../../extensions/tiptap/CustomTableExtension/tableCommands'
  import OptionsDialog from '../../../modal/OptionsDialog.svelte'
  import DialogButtons from './DialogButtons.svelte'
  import { activeTable, onTable, pen, setPen } from './tableActions'
  import { BORDER_STYLES, BORDER_WIDTHS } from './borderChoices'

  let { onClose }: { onClose: () => void } = $props()

  const place = activeTable()!
  const cells = selectedCells(place)
  const first = cells[0].node.attrs
  const isOne = cells.length === 1

  let _line = $state({ ...pen })
  let _shading = $state((first.backgroundColor as string) ?? '')
  /** What was chosen, one after the other. */
  let _done = $state.raw<[BorderPlace, string][]>([])
  const line = $derived(`${_line.width}px ${_line.style} ${_line.color}`)

  const SETTINGS: [BorderPlace, string][] = [
    ['none', 'None'],
    ['outside', 'Box'],
    ['all', 'All'],
    ['inside', 'Inside']
  ]
  const SIDES: [BorderPlace, string][] = [
    ['top', 'Top Border'],
    ['insideHorizontal', 'Inside Horizontal Border'],
    ['bottom', 'Bottom Border'],
    ['left', 'Left Border'],
    ['insideVertical', 'Inside Vertical Border'],
    ['right', 'Right Border']
  ]

  const known = (first.borders ?? {}) as Borders
  /** The four sides and the two lines inside, as they will be. */
  const shown = $derived.by(() => {
    const plain = '1px solid currentColor'
    const now: Record<string, string> = Object.fromEntries(
      SIDES.map(([side]) => [side, known[side as Side] ?? plain])
    )
    for (const [where, value] of _done) {
      for (const [side] of SIDES) {
        const isInside = side.startsWith('inside')
        const isWanted =
          where === side ||
          where === 'all' ||
          where === 'none' ||
          where === (isInside ? 'inside' : 'outside')
        if (isWanted) now[side] = where === 'none' ? 'none' : value
      }
    }
    return now
  })

  /** Choosing a side again takes its line away. */
  function choose(where: BorderPlace, isSide = false): void {
    const value = isSide && shown[where] === line ? 'none' : line
    _done = [...(isSide ? _done : []), [where, value]]
  }

  function apply(): void {
    setPen(_line)
    onClose()
    for (const [where, value] of _done) onTable(setBorders(where, value))
    if (_shading !== (first.backgroundColor ?? '')) {
      onTable(setCellAttrs({ backgroundColor: _shading || null }))
    }
  }
</script>

<OptionsDialog title={$_('Borders and Shading')} {onClose} onEnter={apply}>
  <div class="ld-body columns">
    <div class="ld-form">
      <b>{$_('Setting')}</b>
      {#each SETTINGS as [where, label] (where)}
        {#if where !== 'inside' || !isOne}
          <button type="button" class="setting" onclick={() => choose(where)}>
            <span class="sample is-{where}"></span>{$_(label)}
          </button>
        {/if}
      {/each}
    </div>
    <div class="ld-form">
      <b>{$_('Style')}</b>
      <div class="lines" role="listbox" aria-label={$_('Style')}>
        {#each BORDER_STYLES as style (style)}
          <button
            type="button"
            role="option"
            aria-selected={_line.style === style}
            aria-label={style}
            onclick={() => (_line.style = style)}
          >
            <span style:border-top="{style === 'double' ? 3 : 2}px {style} currentColor"></span>
          </button>
        {/each}
      </div>
      <label class="ld-field">
        <span>{$_('Width')}</span>
        <select bind:value={_line.width}>
          {#each BORDER_WIDTHS as [points, pixels] (points)}
            <option value={pixels}>{points} pt</option>
          {/each}
        </select>
      </label>
      <label class="ld-field">
        <span>{$_('Color')}</span>
        <input type="color" bind:value={_line.color} />
      </label>
      <label class="ld-field">
        <span>{$_('Shading')}</span>
        <input
          type="color"
          value={_shading || '#ffffff'}
          oninput={(event) => (_shading = event.currentTarget.value)}
        />
        <button type="button" class="ld-button" onclick={() => (_shading = '')}>
          {$_('No Color')}
        </button>
      </label>
    </div>
    <div class="ld-form">
      <b>{$_('Preview')}</b>
      <div
        class="preview"
        style:border-top={shown.top}
        style:border-right={shown.right}
        style:border-bottom={shown.bottom}
        style:border-left={shown.left}
        style:background={_shading}
      >
        {#if !isOne}
          <i class="across" style:border-top={shown.insideHorizontal}></i>
          <i class="down" style:border-left={shown.insideVertical}></i>
        {/if}
      </div>
      <div class="sides">
        {#each SIDES as [where, label] (where)}
          <button
            type="button"
            title={$_(label)}
            aria-label={$_(label)}
            aria-pressed={shown[where] !== 'none'}
            disabled={isOne && where.startsWith('inside')}
            onclick={() => choose(where, true)}
          >
            <span class="sample is-{where}"></span>
          </button>
        {/each}
      </div>
    </div>
  </div>
  <DialogButtons onApply={apply} {onClose} />
</OptionsDialog>

<style>
  .columns {
    display: grid;
    grid-template-columns: 116px 1fr 150px;
    gap: 22px;
  }
  .columns > div {
    align-content: start;
  }
  .setting {
    display: flex;
    gap: 10px;
    align-items: center;
    padding: 4px;
    border: 1px solid transparent;
    border-radius: 4px;
    background: none;
    color: inherit;
    font: inherit;
  }
  .setting:hover,
  .sides button:hover:enabled {
    background: var(--rb-hover);
  }
  /* A little table: light lines, and the ones that are meant dark. */
  .sample {
    --on: currentColor;
    --off: rgb(148 163 184 / 0.5);
    box-sizing: border-box;
    width: 26px;
    height: 26px;
    border: 1.5px solid var(--off);
    background:
      linear-gradient(var(--down, var(--off)) 0 0) center / 1.5px 100% no-repeat,
      linear-gradient(var(--across, var(--off)) 0 0) center / 100% 1.5px no-repeat;
  }
  .sample:is(.is-all, .is-outside) {
    border-color: var(--on);
  }
  .sample:is(.is-all, .is-inside, .is-insideVertical) {
    --down: var(--on);
  }
  .sample:is(.is-all, .is-inside, .is-insideHorizontal) {
    --across: var(--on);
  }
  .sample.is-top {
    border-top-color: var(--on);
  }
  .sample.is-right {
    border-right-color: var(--on);
  }
  .sample.is-bottom {
    border-bottom-color: var(--on);
  }
  .sample.is-left {
    border-left-color: var(--on);
  }
  .lines {
    overflow: hidden;
    border: 1px solid var(--rb-line);
    border-radius: 4px;
  }
  .lines button {
    display: block;
    width: 100%;
    padding: 9px 12px;
    border: 0;
    background: none;
    color: inherit;
  }
  .lines button:hover {
    background: var(--rb-hover);
  }
  .lines button[aria-selected='true'] {
    background: color-mix(in srgb, var(--color-primary) 18%, transparent);
  }
  .lines span {
    display: block;
  }
  .ld-field > span {
    flex: 1;
  }
  .ld-field select {
    width: 90px;
  }
  .preview {
    position: relative;
    height: 104px;
  }
  .preview i {
    position: absolute;
  }
  .preview .across {
    top: 50%;
    right: 0;
    left: 0;
  }
  .preview .down {
    top: 0;
    bottom: 0;
    left: 50%;
  }
  .sides {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 4px;
  }
  .sides button {
    display: grid;
    place-items: center;
    padding: 5px;
    border: 1px solid transparent;
    border-radius: 4px;
    background: none;
    color: inherit;
  }
  .sides button[aria-pressed='true'] {
    border-color: var(--color-primary);
  }
  .sides button:disabled {
    opacity: 0.35;
  }
</style>
