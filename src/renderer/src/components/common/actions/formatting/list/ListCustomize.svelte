<script lang="ts">
  /** The panels "Customize Bulleted List", "Numbered List" and "Multilevel Numbered List". */
  import { _ } from 'svelte-i18n'
  import {
    levelLabel,
    MAX_LEVELS,
    type LevelNumber,
    type LevelStyle,
    type MarkerFont,
    type NumberFormat
  } from '../../../../../extensions/tiptap/CustomListStyleExtension/listLevels'
  import type { StyledKind } from './listActions'
  import ListPlace from './ListPlace.svelte'
  import ListPreview from './ListPreview.svelte'

  let {
    kind,
    styles,
    level: firstLevel = 0,
    hasLevels = false,
    onDone,
    onCancel
  }: {
    kind: StyledKind
    styles: LevelStyle[]
    level?: number
    /** All the levels, and not only the one of the cursor. */
    hasLevels?: boolean
    onDone: (kind: StyledKind, styles: LevelStyle[], level: number) => void
    onCancel: () => void
  } = $props()

  const FORMATS: [NumberFormat, string][] = [
    ['decimal', '1, 2, 3, ...'],
    ['decimal-leading-zero', '01, 02, 03, ...'],
    ['upper-alpha', 'A, B, C, ...'],
    ['lower-alpha', 'a, b, c, ...'],
    ['upper-roman', 'I, II, III, ...'],
    ['lower-roman', 'i, ii, iii, ...'],
    ['circled', '①, ②, ③, ...'],
    ['ideographic', '一, 二, 三, ...']
  ]
  const SIGNS = [...'●○•◦■□▪▫◆◇❖❑▲△▶➢➤→⇒✓✔✗★☆✦✧◉♦♣♥–—*+›»']
  const SIZES = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 36]

  // The panel starts from the list it is opened for, and then has its own.
  // svelte-ignore state_referenced_locally
  let _styles = $state.raw(styles.map((style) => ({ ...style })))
  // svelte-ignore state_referenced_locally
  let _level = $state(firstLevel)
  let _text = $state<HTMLInputElement>()

  const _isNumber = $derived(kind === 'orderedList')
  const _style = $derived(_styles[_level])

  function change(part: Partial<LevelStyle>): void {
    _styles = _styles.map((style, i) => (i === _level ? { ...style, ...part } : style))
  }
  function changeFont(part: MarkerFont): void {
    change({ font: { ..._style.font, ...part } })
  }

  // In the field a number is a circled sign, as in WPS: ① is the one of level 1.
  const circled = (level: number): string => String.fromCharCode(0x2460 + level)
  const toField = (text: string): string =>
    text.replace(/%([1-9])/g, (_match, digit: string) => circled(Number(digit) - 1))
  const fromField = (text: string): string =>
    text.replace(/[①-⑨]/g, (sign) => `%${sign.charCodeAt(0) - 0x2460 + 1}`)

  function insertLevel(level: number): void {
    const field = _text
    if (!field) return
    const from = field.selectionStart ?? field.value.length
    const value =
      field.value.slice(0, from) + circled(level) + field.value.slice(field.selectionEnd ?? from)
    change({ text: fromField(value) })
    requestAnimationFrame(() => {
      field.focus()
      field.setSelectionRange(from + 1, from + 1)
    })
  }

  const _lines = $derived.by(() => {
    const path = (level: number, last = 1): LevelNumber[] =>
      _styles.slice(0, level + 1).map((style, i) => ({
        value: i === level ? last : (style.start ?? 1),
        format: style.format ?? 'decimal'
      }))
    const labelOf = (level: number, value: number): string =>
      _isNumber ? levelLabel(_styles[level], path(level, value)) : _styles[level].text
    if (hasLevels) {
      return _styles.map((style, level) => ({
        label: labelOf(level, style.start ?? 1),
        level: level * 0.9,
        isDim: level !== _level
      }))
    }
    const start = _style.start ?? 1
    return [0, 1, 2, 3].map((i) => ({ label: labelOf(_level, start + i) }))
  })
</script>

<div class="ld-body panel" class:has-levels={hasLevels}>
  {#if hasLevels}
    <div class="levels">
      <b>{$_('Level')}</b>
      <div role="listbox" aria-label={$_('Level')}>
        {#each { length: MAX_LEVELS }, level}
          <button
            type="button"
            role="option"
            aria-selected={_level === level}
            class:on={_level === level}
            onclick={() => (_level = level)}
          >
            {level + 1}
          </button>
        {/each}
      </div>
    </div>
  {/if}

  <div class="fields">
    {#if _isNumber}
      <label class="ld-field">
        <span>{$_('Number format')}</span>
        <input
          bind:this={_text}
          type="text"
          maxlength="60"
          value={toField(_style.text)}
          oninput={(event) => change({ text: fromField(event.currentTarget.value) })}
        />
      </label>
      <label class="ld-field">
        <span>{$_('Number style')}</span>
        <select
          value={_style.format ?? 'decimal'}
          onchange={(event) => change({ format: event.currentTarget.value as NumberFormat })}
        >
          {#each FORMATS as [value, name] (value)}<option {value}>{name}</option>{/each}
          <option value="none">{$_('(None)')}</option>
        </select>
      </label>
      {#if hasLevels}
        <label class="ld-field">
          <span>{$_('Previous level number')}</span>
          <select
            disabled={_level === 0}
            value=""
            onchange={(event) => {
              const { value } = event.currentTarget
              event.currentTarget.value = ''
              if (value) insertLevel(Number(value))
            }}
          >
            <option value=""></option>
            {#each { length: _level }, level}
              <option value={String(level)}>
                {$_('Level {number}', { values: { number: level + 1 } })}
              </option>
            {/each}
          </select>
        </label>
      {/if}
      <label class="ld-field">
        <span>{$_('Start at')}</span>
        <input
          type="number"
          min="0"
          max="9999"
          value={_style.start ?? 1}
          onchange={(event) =>
            change({ start: Math.max(0, Math.round(Number(event.currentTarget.value)) || 0) })}
        />
      </label>
      {#if hasLevels}
        <label class="ld-choice">
          <input
            type="checkbox"
            disabled={_level === 0}
            checked={_style.restart !== false}
            onchange={(event) => change({ restart: event.currentTarget.checked })}
          />
          {$_('Restart list after the level above')}
        </label>
        <label class="ld-choice">
          <input
            type="checkbox"
            disabled={_level === 0}
            checked={_style.legal === true}
            onchange={(event) => change({ legal: event.currentTarget.checked })}
          />
          {$_('Legal style numbering')}
        </label>
      {/if}
    {:else}
      <div class="signs" role="listbox" aria-label={$_('Character')}>
        {#each SIGNS as sign (sign)}
          <button
            type="button"
            role="option"
            aria-selected={_style.text === sign}
            class:on={_style.text === sign}
            onclick={() => change({ text: sign })}
          >
            {sign}
          </button>
        {/each}
      </div>
      <label class="ld-field">
        <span>{$_('Character')}</span>
        <input
          type="text"
          maxlength="4"
          value={_style.text}
          oninput={(event) => change({ text: event.currentTarget.value })}
        />
      </label>
    {/if}

    <div class="ld-field font">
      <span>{$_('Font')}</span>
      <select
        aria-label={$_('Size')}
        value={_style.font?.size ?? ''}
        onchange={(event) => changeFont({ size: event.currentTarget.value || undefined })}
      >
        <option value="">{$_('Automatic')}</option>
        {#each SIZES as size (size)}<option value="{size}pt">{size}</option>{/each}
      </select>
      <button
        type="button"
        class="ld-toggle"
        class:on={_style.font?.bold}
        aria-pressed={!!_style.font?.bold}
        title={$_('Bold')}
        aria-label={$_('Bold')}
        onclick={() => changeFont({ bold: !_style.font?.bold || undefined })}
      >
        <b>B</b>
      </button>
      <button
        type="button"
        class="ld-toggle"
        class:on={_style.font?.italic}
        aria-pressed={!!_style.font?.italic}
        title={$_('Italic')}
        aria-label={$_('Italic')}
        onclick={() => changeFont({ italic: !_style.font?.italic || undefined })}
      >
        <i>I</i>
      </button>
      <input
        type="color"
        aria-label={$_('Color')}
        title={$_('Color')}
        value={_style.font?.color ?? '#000000'}
        onchange={(event) => changeFont({ color: event.currentTarget.value })}
      />
      {#if _style.font?.color}
        <button
          type="button"
          class="ld-toggle"
          title={$_('Automatic')}
          aria-label={$_('Automatic')}
          onclick={() => changeFont({ color: undefined })}
        >
          <i class="ph-light ph-x"></i>
        </button>
      {/if}
    </div>
    <ListPlace bind:style={() => _style, (style) => change(style)} isBullet={!_isNumber} />
  </div>

  <div class="preview">
    <b>{$_('Preview')}</b>
    <div style:color={_style.font?.color}><ListPreview lines={_lines} isLarge /></div>
  </div>
</div>
<footer>
  <span></span>
  <button type="button" class="ld-button is-main" onclick={() => onDone(kind, _styles, _level)}>
    {$_('OK')}
  </button>
  <button type="button" class="ld-button" onclick={onCancel}>{$_('Cancel')}</button>
</footer>

<style>
  .panel {
    display: grid;
    grid-template-columns: 1fr 170px;
    gap: 18px;
  }
  .panel.has-levels {
    grid-template-columns: 46px 1fr 170px;
  }
  .fields {
    display: grid;
    gap: 9px;
    align-content: start;
  }
  .fields .ld-field > span {
    width: 130px;
    flex: none;
  }
  .fields :is(input[type='text'], select) {
    flex: 1;
    width: 0;
  }
  .levels > div {
    display: grid;
    margin-top: 6px;
    border: 1px solid var(--rb-line);
    border-radius: 4px;
    overflow: hidden;
  }
  .levels button {
    height: 24px;
    border: 0;
    background: none;
    color: inherit;
    font: inherit;
  }
  .levels button:hover {
    background: var(--rb-hover);
  }
  .levels .on {
    background: var(--color-primary);
    color: var(--color-primary-content);
  }
  .signs {
    display: grid;
    grid-template-columns: repeat(9, 1fr);
    gap: 3px;
  }
  .signs button,
  .ld-toggle {
    display: grid;
    place-items: center;
    height: 28px;
    padding: 0;
    border: 1px solid transparent;
    border-radius: 4px;
    background: none;
    color: inherit;
    font: inherit;
  }
  .signs button {
    font-size: 16px;
  }
  .ld-toggle {
    width: 26px;
    height: 26px;
  }
  .signs button:hover,
  .ld-toggle:hover {
    background: var(--rb-hover);
  }
  .signs .on,
  .ld-toggle.on {
    border-color: var(--color-primary);
    background: var(--rb-press);
  }
  .font input {
    flex: none;
    width: 30px;
    height: 26px;
    padding: 2px;
    border: 1px solid var(--rb-line);
    border-radius: 4px;
    background: none;
  }
  .preview {
    display: flex;
    flex-direction: column;
  }
  .preview > div {
    flex: 1;
    max-height: 300px;
    min-height: 150px;
    margin-top: 6px;
    padding: 12px 10px;
    border: 1px solid var(--rb-line);
    border-radius: 4px;
  }
</style>
