<script lang="ts">
  /** Where the number is, where the text is, and what is between them. */
  import { _ } from 'svelte-i18n'
  import type { LevelStyle } from '../../../../../extensions/tiptap/CustomListStyleExtension/listLevels'

  let { style = $bindable(), isBullet = false }: { style: LevelStyle; isBullet?: boolean } =
    $props()

  const POINTS = 28.3465
  const toCm = (points = 0): number => Math.round((points / POINTS) * 100) / 100
  const toPoints = (cm: string): number =>
    Math.round(Math.min(50, Math.max(0, Number(cm) || 0)) * POINTS * 100) / 100

  const ALIGN = [
    ['left', 'Left'],
    ['center', 'Centered'],
    ['right', 'Right']
  ] as const
  const FOLLOW = [
    ['tab', 'Tab character'],
    ['space', 'Space'],
    ['nothing', 'Nothing']
  ] as const
</script>

<fieldset>
  <legend>{$_(isBullet ? 'Bullet position' : 'Number position')}</legend>
  {#if !isBullet}
    <label class="ld-field">
      <span>{$_('Number alignment')}</span>
      <select
        value={style.align ?? 'left'}
        onchange={(event) =>
          (style = { ...style, align: event.currentTarget.value as LevelStyle['align'] })}
      >
        {#each ALIGN as [value, name] (value)}<option {value}>{$_(name)}</option>{/each}
      </select>
    </label>
  {/if}
  <label class="ld-field">
    <span>{$_('Aligned at')}</span>
    <input
      type="number"
      min="0"
      max="50"
      step="0.1"
      value={toCm(style.at)}
      onchange={(event) => (style = { ...style, at: toPoints(event.currentTarget.value) })}
    />
    cm
  </label>
</fieldset>
<fieldset>
  <legend>{$_('Text position')}</legend>
  <label class="ld-field">
    <span>{$_('Indent at')}</span>
    <input
      type="number"
      min="0"
      max="50"
      step="0.1"
      value={toCm(style.indent)}
      onchange={(event) => (style = { ...style, indent: toPoints(event.currentTarget.value) })}
    />
    cm
  </label>
  <label class="ld-field">
    <span>{$_(isBullet ? 'Follow bullet with' : 'Follow number with')}</span>
    <select
      value={style.follow ?? 'tab'}
      onchange={(event) =>
        (style = { ...style, follow: event.currentTarget.value as LevelStyle['follow'] })}
    >
      {#each FOLLOW as [value, name] (value)}<option {value}>{$_(name)}</option>{/each}
    </select>
  </label>
</fieldset>

<style>
  fieldset {
    display: grid;
    gap: 8px;
    margin: 0;
    padding: 0;
    border: 0;
  }
  legend {
    margin-bottom: 6px;
    padding: 0;
    font-weight: 600;
  }
  .ld-field > span {
    width: 130px;
  }
  select {
    flex: 1;
  }
</style>
