<script lang="ts">
  /** Size, bold, italic and color of a number, in a dialog. */
  import { _ } from 'svelte-i18n'
  import type { MarkerFont } from '../../../../extensions/tiptap/CustomListStyleExtension/listLevels'

  let { font, onChange }: { font: MarkerFont; onChange: (patch: Partial<MarkerFont>) => void } =
    $props()

  const SIZES = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 36]
</script>

<select
  aria-label={$_('Size')}
  value={font.size ?? ''}
  onchange={(event) => onChange({ size: event.currentTarget.value || undefined })}
>
  <option value="">{$_('Automatic')}</option>
  {#each SIZES as size (size)}<option value="{size}pt">{size}</option>{/each}
</select>
<button
  type="button"
  class="ld-toggle"
  class:on={font.bold}
  aria-pressed={!!font.bold}
  title={$_('Bold')}
  aria-label={$_('Bold')}
  onclick={() => onChange({ bold: !font.bold || undefined })}
>
  <b>B</b>
</button>
<button
  type="button"
  class="ld-toggle"
  class:on={font.italic}
  aria-pressed={!!font.italic}
  title={$_('Italic')}
  aria-label={$_('Italic')}
  onclick={() => onChange({ italic: !font.italic || undefined })}
>
  <i>I</i>
</button>
<input
  type="color"
  aria-label={$_('Color')}
  title={$_('Color')}
  value={font.color ?? '#000000'}
  onchange={(event) => onChange({ color: event.currentTarget.value })}
/>
{#if font.color}
  <button
    type="button"
    class="ld-toggle"
    title={$_('Automatic')}
    aria-label={$_('Automatic')}
    onclick={() => onChange({ color: undefined })}
  >
    <i class="ph-light ph-x"></i>
  </button>
{/if}

<style>
  select {
    flex: 1;
  }
  .ld-toggle {
    display: grid;
    flex: none;
    place-items: center;
    width: 26px;
    height: 26px;
    padding: 0;
    border: 1px solid transparent;
    border-radius: 4px;
    background: none;
    color: inherit;
    font: inherit;
  }
  .ld-toggle:hover {
    background: var(--rb-hover);
  }
  .ld-toggle.on {
    border-color: var(--color-primary);
    background: var(--rb-press);
  }
  input {
    flex: none;
    width: 30px;
    height: 26px;
    padding: 2px;
    border: 1px solid var(--rb-line);
    border-radius: 4px;
    background: none;
  }
</style>
