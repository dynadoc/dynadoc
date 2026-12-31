<script lang="ts">
  import { _ } from 'svelte-i18n'
  import OptionsDialog from '../../../modal/OptionsDialog.svelte'
  import DialogButtons from './DialogButtons.svelte'
  import { NUMBER_FORMATS } from '../../../../../extensions/tiptap/CustomExcelTableExtension/utils/cellValue'
  import {
    cellName,
    TABLE_AREAS
  } from '../../../../../extensions/tiptap/CustomExcelTableExtension/utils/sheetFormula'
  import { activeFormula, activeTable, writeFormula } from './tableActions'
  import { FUNCTIONS } from './tableFormula'

  let { onClose }: { onClose: () => void } = $props()

  const place = activeTable()
  const { left = 0, top = 0 } = place?.rect ?? {}
  const known = activeFormula()
  let _formula = $state(known?.input ?? `=SUM(${top > 0 ? 'ABOVE' : left > 0 ? 'LEFT' : 'RIGHT'})`)
  let _format = $state(known?.format ?? '')
  let _isWrong = $state(false)
  let _field = $state<HTMLInputElement>()

  $effect(() => _field?.select())

  /** Puts a text where the cursor is. */
  function write(text: string, back = 0): void {
    if (!text || !_field) return
    const { selectionStart, selectionEnd } = _field
    const start = Math.max(1, selectionStart ?? _formula.length)
    _formula = `${_formula.slice(0, start)}${text}${_formula.slice(Math.max(start, selectionEnd ?? start))}`
    const at = start + text.length - back
    _field.focus()
    requestAnimationFrame(() => _field?.setSelectionRange(at, at))
  }

  async function apply(): Promise<void> {
    _isWrong = !(await writeFormula(_formula, _format))
    if (!_isWrong) onClose()
  }
</script>

<OptionsDialog title={$_('Formula')} size="form" {onClose} onEnter={apply}>
  <div class="ld-body ld-form">
    <label class="formula">
      <b>{$_('Formula')}</b>
      <input
        bind:this={_field}
        bind:value={_formula}
        class:is-wrong={_isWrong}
        spellcheck="false"
        oninput={() => (_isWrong = false)}
      />
      <small>
        {#if _isWrong}
          {$_('This formula cannot be calculated.')}
        {:else}
          {$_('This cell is')}
          {cellName({ x: left, y: top })}
        {/if}
      </small>
    </label>
    <label class="ld-field">
      <span>{$_('Number format')}</span>
      <select bind:value={_format}>
        <option value="">{$_('General')}</option>
        {#each NUMBER_FORMATS as format (format)}<option value={format}>{format}</option>{/each}
      </select>
    </label>
    <label class="ld-field">
      <span>{$_('Paste function')}</span>
      <select
        onchange={(event) => {
          write(`${event.currentTarget.value}()`, 1)
          event.currentTarget.value = ''
        }}
      >
        <option value=""></option>
        {#each FUNCTIONS as name (name)}<option>{name}</option>{/each}
      </select>
    </label>
    <label class="ld-field">
      <span>{$_('Table area')}</span>
      <select
        onchange={(event) => {
          write(event.currentTarget.value)
          event.currentTarget.value = ''
        }}
      >
        <option value=""></option>
        {#each TABLE_AREAS as name (name)}<option>{name}</option>{/each}
      </select>
    </label>
  </div>
  <DialogButtons onApply={apply} {onClose} />
</OptionsDialog>

<style>
  .formula {
    display: grid;
    gap: 6px;
  }
  .formula .is-wrong {
    border-color: var(--color-error);
  }
  .formula small {
    color: var(--muted);
  }
  .formula:has(.is-wrong) small {
    color: var(--color-error);
  }
  .ld-field span {
    flex: 0 0 120px;
  }
  .ld-field select {
    flex: 1;
  }
</style>
