<script lang="ts">
  /** "Bullets and Numbering", "Adjust List Indents" and "Set Numbering Value". */
  import { _ } from 'svelte-i18n'
  import {
    BULLETS,
    defaultStyle,
    levelLabel,
    NUMBERS,
    TEMPLATES,
    type LevelStyle,
    type ListLevels
  } from '../../../../../extensions/tiptap/CustomListStyleExtension/listLevels'
  import {
    customLists,
    keepCustomList
  } from '../../../../../extensions/tiptap/CustomListStyleExtension/listPreferences'
  import { _$_listDialog, type ListDialogView } from '../../../../../stores/listDialog.store'
  import { executeEditorCommand } from '../commands/GenericFormatingEditorCommands.svelte'
  import {
    allStyles,
    isCurrent,
    listContext,
    pickLevels,
    pickStyle,
    type StyledKind
  } from './listActions'
  import ListCustomize from './ListCustomize.svelte'
  import ListLibrary, { type Entry } from './ListLibrary.svelte'
  import ListPlace from './ListPlace.svelte'

  let { view }: { view: ListDialogView } = $props()

  type Tab = 'bullets' | 'numbers' | 'outline' | 'custom'
  const TABS: [Tab, string][] = [
    ['bullets', 'Bullet Library'],
    ['numbers', 'Numbering Library'],
    ['outline', 'Multilevel List'],
    ['custom', 'Custom List']
  ]
  const context = listContext()
  const used = JSON.stringify(context.item?.root.attrs.levels ?? null)

  // The dialog starts from what it was opened for, and then has its own state.
  // svelte-ignore state_referenced_locally
  let _tab = $state<Tab>(view === 'numbers' || view === 'outline' ? view : 'bullets')
  let _isCustomizing = $state(false)
  let _dialog = $state<HTMLElement>()

  const entries: Record<Tab, (Entry & { kind?: StyledKind })[]> = $derived({
    bullets: [{}, ...BULLETS.map((text) => ({ style: { text } }))],
    numbers: [{}, ...NUMBERS.map((style) => ({ style }))],
    outline: [{}, ...TEMPLATES],
    custom: $customLists
  })
  const kindOf = (tab: Tab): StyledKind => (tab === 'bullets' ? 'bulletList' : 'orderedList')

  const currentEntry = (tab: Tab): number => {
    const at = entries[tab].findIndex(({ style, levels }) =>
      style ? isCurrent(context, kindOf(tab), style) : !!levels && JSON.stringify(levels) === used
    )
    return at < 0 && tab !== 'custom' && !context.kind ? 0 : at
  }
  let _picked = $state<Partial<Record<Tab, number>>>({})
  const _active = $derived(_picked[_tab] ?? currentEntry(_tab))
  const _entry = $derived(entries[_tab][_active])

  // ── Numbers ──
  let _goesOn = $state(context.item?.list.attrs.continues === true)
  let _hasPickedStart = $state(false)
  let _value = $state(context.item?.value ?? 1)
  let _isNewList = $state(true)

  // ── Indents ──
  const placeKind: StyledKind = context.kind === 'bulletList' ? 'bulletList' : 'orderedList'
  let _place = $state<LevelStyle>({
    ...defaultStyle(placeKind, context.level),
    ...context.item?.style
  })

  const _title = $derived(
    view === 'value'
      ? 'Set Numbering Value'
      : view === 'indents'
        ? 'Adjust List Indents'
        : _isCustomizing
          ? _tab === 'bullets'
            ? 'Customize Bulleted List'
            : _tab === 'numbers'
              ? 'Customize Numbered List'
              : 'Customize Multilevel Numbered List'
          : 'Bullets and Numbering'
  )
  const _valueLabel = $derived(
    context.item?.value === null || !context.item
      ? ''
      : levelLabel(
          { ...context.item.style, text: `%${context.level + 1}` },
          Array.from({ length: context.level + 1 }, (_entry, level) =>
            level === context.level
              ? { value: _value, format: context.item!.style.format ?? 'decimal' }
              : null
          )
        )
  )

  function close(): void {
    _$_listDialog.set(null)
  }

  function setStart(): void {
    if (_goesOn) executeEditorCommand('continueListNumber')
    else executeEditorCommand('setListNumber', 1)
  }

  function apply(): void {
    if (view === 'value') {
      if (_isNewList) executeEditorCommand('setListNumber', Math.max(0, Math.round(_value) || 0))
      else executeEditorCommand('continueListNumber')
    } else if (view === 'indents') {
      const { at, indent, follow, align } = _place
      const keep = context.item?.style
      executeEditorCommand('setListStyle', placeKind, (_level: number, current?: LevelStyle) => ({
        ...(current ?? { format: keep?.format, text: keep?.text ?? '' }),
        at,
        indent,
        follow,
        align
      }))
    } else {
      const { style, levels, kind } = _entry ?? {}
      if (_picked[_tab] !== undefined) {
        if (levels) pickLevels(kind ?? kindOf(_tab), levels)
        else if (_entry) pickStyle(kindOf(_tab), style ?? null)
      }
      if (_hasPickedStart) setStart()
    }
    close()
  }

  /** The levels the customize panel starts from. */
  function startLevels(): LevelStyle[] {
    const kind = _entry?.kind ?? kindOf(_tab)
    if (_picked[_tab] === undefined || !_entry) return allStyles(kind, context)
    if (_entry.levels) return allStyles(kind, context, _entry.levels)
    const styles = allStyles(kind, context)
    const { style } = _entry
    if (style) {
      const text = style.format ? style.text.replace('%', `%${context.level + 1}`) : style.text
      styles[context.level] = { ...styles[context.level], format: style.format, text }
    }
    return styles
  }

  function customize(kind: StyledKind, styles: LevelStyle[], level: number): void {
    const part = kind === 'orderedList' ? 'number' : 'bullet'
    if (_tab === 'outline' || _tab === 'custom') {
      const levels: ListLevels = styles.map((style) => ({ [part]: style }))
      keepCustomList({ kind, levels })
      pickLevels(kind, levels)
    } else {
      executeEditorCommand('setListStyle', kind, (at: number) => ({
        ...styles[level],
        // Other levels of the selection name their own number.
        text: styles[level].text.replaceAll(`%${level + 1}`, `%${at + 1}`)
      }))
    }
    close()
  }

  function onKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      if (_isCustomizing) _isCustomizing = false
      else close()
    } else if (event.key === 'Tab' && _dialog) {
      const fields = [
        ..._dialog.querySelectorAll<HTMLElement>('button, input, select, [tabindex="0"]')
      ].filter((field) => !(field as HTMLButtonElement).disabled)
      const edge = event.shiftKey ? fields[0] : fields[fields.length - 1]
      if (document.activeElement !== edge) return
      event.preventDefault()
      ;(event.shiftKey ? fields[fields.length - 1] : fields[0]).focus()
    } else if (
      event.key === 'Enter' &&
      !_isCustomizing &&
      !(event.target as Element).closest('button')
    ) {
      event.preventDefault()
      apply()
    }
  }

  // Also when the customize panel opens or closes: the button that had the focus
  // is gone then, and the dialog would no longer hear the keyboard.
  $effect(() => {
    const first = _isCustomizing
      ? '.ld-body input, .ld-body button'
      : 'input[type="number"], .ld-body [aria-selected="true"], .ld-body button'
    ;(_dialog?.querySelector<HTMLElement>(first) ?? _dialog)?.focus()
  })
</script>

{#snippet end(onOk: () => void, onCancel: () => void)}
  <button type="button" class="ld-button is-main" onclick={onOk}>{$_('OK')}</button>
  <button type="button" class="ld-button" onclick={onCancel}>{$_('Cancel')}</button>
{/snippet}

<div class="ld-shell">
  <div
    bind:this={_dialog}
    class="ld-dialog"
    class:is-wide={_isCustomizing}
    class:is-narrow={view === 'value' || view === 'indents'}
    role="dialog"
    aria-modal="true"
    aria-label={$_(_title)}
    tabindex="-1"
    onkeydown={onKeydown}
  >
    <header>
      <span>{$_(_title)}</span>
      <button type="button" aria-label={$_('Close')} onclick={close}>
        <i class="ph-light ph-x"></i>
      </button>
    </header>

    {#if _isCustomizing}
      <ListCustomize
        kind={_entry?.kind ?? kindOf(_tab)}
        styles={startLevels()}
        level={context.level}
        hasLevels={_tab === 'outline' || _tab === 'custom'}
        onDone={customize}
        onCancel={() => (_isCustomizing = false)}
      />
    {:else if view === 'value'}
      <div class="ld-body ld-form">
        <label class="ld-choice">
          <input type="radio" name="start" value={true} bind:group={_isNewList} />
          {$_('Start new list')}
        </label>
        <label class="ld-choice">
          <input
            type="radio"
            name="start"
            value={false}
            disabled={!context.canContinue}
            bind:group={_isNewList}
          />
          {$_('Continue from previous list')}
        </label>
        <label class="ld-field">
          <span>{$_('Set value to')}</span>
          <input type="number" min="0" max="9999" bind:value={_value} disabled={!_isNewList} />
          <b>{_valueLabel}</b>
        </label>
      </div>
      <footer><span></span>{@render end(apply, close)}</footer>
    {:else if view === 'indents'}
      <div class="ld-body ld-form"><ListPlace bind:style={_place} /></div>
      <footer><span></span>{@render end(apply, close)}</footer>
    {:else}
      <div class="ld-tabs" role="tablist">
        {#each TABS as [id, name] (id)}
          <button
            type="button"
            role="tab"
            aria-selected={_tab === id}
            class:on={_tab === id}
            onclick={() => (_tab = id)}
          >
            {$_(name)}
          </button>
        {/each}
      </div>
      <div class="ld-body">
        {#if entries[_tab].length}
          <ListLibrary
            isLarge
            entries={entries[_tab]}
            title={$_(TABS.find(([id]) => id === _tab)![1])}
            active={_active}
            onPick={(_picked_, i) => (_picked[_tab] = i)}
            onOpen={apply}
          />
        {:else}
          <p class="ld-empty">
            {$_('The lists you make with "Customize..." are kept here.')}
          </p>
        {/if}
      </div>
      <div class="ld-start">
        {#if _tab !== 'bullets' && _tab !== 'custom'}
          {#each [[false, 'Restart numbering'], [true, 'Continue from previous list']] as const as [goesOn, name] (name)}
            <label class="ld-choice">
              <input
                type="radio"
                name="numbering"
                value={goesOn}
                disabled={context.kind !== 'orderedList' ||
                  (goesOn && !context.canContinue && !_goesOn)}
                bind:group={_goesOn}
                onchange={() => (_hasPickedStart = true)}
              />
              {$_(name)}
            </label>
          {/each}
        {/if}
      </div>
      <footer>
        {#if _tab === 'custom'}
          <button
            type="button"
            class="ld-button"
            disabled={!_entry}
            onclick={() => {
              customLists.update((lists) => lists.filter((_list, i) => i !== _active))
              _picked = { ..._picked, custom: undefined }
            }}
          >
            {$_('Delete')}
          </button>
        {/if}
        <button
          type="button"
          class="ld-button"
          disabled={!!_entry && !_entry.style && !_entry.levels}
          onclick={() => (_isCustomizing = true)}
        >
          {$_('Customize...')}
        </button>
        <span></span>
        {@render end(apply, close)}
      </footer>
    {/if}
  </div>
</div>

<style>
  .ld-shell {
    position: fixed;
    inset: 0;
    z-index: 1200;
    display: grid;
    place-items: center;
    background: rgb(0 0 0 / 0.18);
  }
  .ld-dialog {
    box-sizing: border-box;
    width: 560px;
    max-width: calc(100vw - 24px);
    max-height: calc(100vh - 24px);
    overflow-y: auto;
    border: 1px solid var(--rb-line);
    border-radius: 8px;
    outline: none;
    background: var(--color-base-100);
    box-shadow: 0 12px 36px rgb(0 0 0 / 0.24);
    color: var(--color-base-content);
    font-family: var(--brand-font-sans);
    font-size: 12.5px;
  }
  .ld-dialog.is-wide {
    width: 640px;
  }
  .ld-dialog.is-narrow {
    width: 340px;
  }
  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 10px 10px 8px 16px;
    font-weight: 600;
  }
  header button {
    display: grid;
    place-items: center;
    width: 24px;
    height: 24px;
    border: 0;
    border-radius: 4px;
    background: none;
    color: inherit;
  }
  header button:hover {
    background: var(--rb-hover);
  }
  .ld-tabs {
    display: flex;
    gap: 18px;
    padding: 0 16px;
    border-bottom: 1px solid var(--rb-line);
  }
  .ld-tabs button {
    margin-bottom: -1px;
    padding: 4px 0 7px;
    border: 0;
    border-bottom: 2px solid transparent;
    background: none;
    color: inherit;
    font: inherit;
  }
  .ld-tabs .on {
    border-color: var(--color-primary);
    font-weight: 600;
  }
  .ld-dialog :global(.ld-body) {
    padding: 14px 16px 0;
  }
  .ld-form {
    display: grid;
    gap: 10px;
  }
  .ld-empty {
    display: grid;
    place-items: center;
    height: 218px;
    margin: 0;
    opacity: 0.6;
  }
  .ld-start {
    display: flex;
    gap: 20px;
    min-height: 20px;
    padding: 12px 16px 0;
  }
  .ld-dialog :global(.ld-choice) {
    display: flex;
    gap: 6px;
    align-items: center;
  }
  .ld-dialog :global(:is(input[type='radio'], input[type='checkbox'])) {
    margin: 0;
    accent-color: var(--color-primary);
  }
  .ld-dialog :global(:is(.ld-choice, .ld-field):has(> :disabled)),
  .ld-dialog :global(.ld-button:disabled) {
    opacity: 0.55;
  }
  .ld-dialog :global(.ld-field) {
    display: flex;
    gap: 8px;
    align-items: center;
  }
  .ld-dialog :global(:is(input:not([type='radio'], [type='checkbox'], [type='color']), select)) {
    box-sizing: border-box;
    min-width: 0;
    height: 26px;
    padding: 0 6px;
    border: 1px solid var(--rb-line);
    border-radius: 4px;
    outline: none;
    background: var(--color-base-100);
    color: inherit;
    font: inherit;
  }
  .ld-dialog :global(:is(input, select, button):focus-visible) {
    border-color: var(--color-primary);
    outline: 1px solid var(--color-primary);
  }
  .ld-dialog :global(input[type='number']) {
    width: 76px;
  }
  .ld-dialog :global(footer) {
    display: flex;
    gap: 8px;
    padding: 16px;
  }
  .ld-dialog :global(footer > span) {
    flex: 1;
  }
  .ld-dialog :global(.ld-button) {
    min-width: 76px;
    height: 28px;
    padding: 0 12px;
    border: 1px solid var(--rb-line);
    border-radius: 4px;
    background: none;
    color: inherit;
    font: inherit;
  }
  .ld-dialog :global(.ld-button:hover:enabled) {
    background: var(--rb-hover);
  }
  .ld-dialog :global(.ld-button.is-main) {
    border-color: transparent;
    background: var(--color-primary);
    color: var(--color-primary-content);
  }
</style>
