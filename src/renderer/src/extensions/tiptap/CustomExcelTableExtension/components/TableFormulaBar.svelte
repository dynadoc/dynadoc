<script lang="ts">
  /**
   * The bar of a table that calculates, while the cursor is in it: the name of the cell,
   * its formula and how its number is shown.
   */
  import { onMount } from 'svelte'
  import { _ } from 'svelte-i18n'
  import toast from 'svelte-hot-french-toast'
  import type { EditorView } from '@tiptap/pm/view'
  import { _$_tableDialog } from '../../../../stores/tableDialog.store'
  import { _$_activeCell, setPointer, type ActiveCell } from '../SheetEditor'
  import { NUMBER_FORMATS } from '../utils/cellValue'
  import { isWaiting } from '../utils/sheetFormula'
  import { functionNames } from '../utils/TableBook'

  let { view }: { view: EditorView } = $props()

  interface Choice {
    label: string
    insert: string
    start: number
  }

  const PREVIEW_PAUSE = 200
  const MOST_CHOICES = 8

  const cell = $derived($_$_activeCell?.editor.isIn(view) ? $_$_activeCell : null)
  let _field = $state<HTMLInputElement>()
  let _text = $state('')
  /** The cell that the field is about, from the first key. */
  let _edited = $state.raw<ActiveCell | null>(null)
  let _preview = $state<string | null>(null)
  let _choices = $state.raw<Choice[]>([])
  let _choice = $state(0)
  /** What a click on a cell wrote last: the next one goes in its place. */
  let pointed: { start: number; end: number; text: string } | null = null
  let timer: ReturnType<typeof setTimeout> | undefined

  const isEditing = $derived(_edited !== null)
  $effect(() => {
    if (!isEditing) _text = cell?.input ?? ''
  })

  const caret = (): number => _field?.selectionStart ?? _text.length

  function write(text: string, start: number, end: number, at = start + text.length): void {
    _edited ??= cell
    _text = _text.slice(0, start) + text + _text.slice(end)
    _field?.focus()
    // After the field has the text.
    requestAnimationFrame(() => _field?.setSelectionRange(at, at))
    showPreview()
  }

  onMount(() => {
    const isPointed = (): boolean => pointed?.text === _text && caret() === pointed.end
    const pointer = {
      isWaiting: () =>
        !!cell && document.activeElement === _field && (isPointed() || isWaiting(_text, caret())),
      point: (ref: string) => {
        const start = pointed?.text === _text ? pointed.start : caret()
        const end = pointed?.text === _text ? pointed.end : start
        write(ref, start, end)
        pointed = { start, end: start + ref.length, text: _text }
        _choices = []
      }
    }
    // The bar of the editor that is written in has it.
    const stopListening = _$_activeCell.subscribe((active) => {
      if (active?.editor.isIn(view)) setPointer(pointer)
    })
    return () => {
      clearTimeout(timer)
      stopListening()
    }
  })

  function showPreview(): void {
    clearTimeout(timer)
    const target = _edited
    if (!target || !_text.startsWith('=')) {
      _preview = null
      return
    }
    timer = setTimeout(async () => {
      const result = await target.editor.preview(_text, target.format)
      if (_edited === target) _preview = result
    }, PREVIEW_PAUSE)
  }

  /** The functions, tables and named cells that begin with what is written. */
  function findChoices(): void {
    _choice = 0
    const before = _text.slice(0, caret())
    const [word] = before.match(/(?:\{[^{}]*|'?\[?[\p{L}_][^\s=+\-*/^&<>,;(){}!]*)$/u) ?? []
    if (!_text.startsWith('=') || !word || /"[^"]*$/.test(before.replace(/"[^"]*"/g, ''))) {
      _choices = []
      return
    }
    const { tables, variables } = cell?.editor.completions() ?? { tables: [], variables: [] }
    const starts = (name: string): boolean =>
      name.toLowerCase().startsWith(word.toLowerCase()) && name.length > word.length
    _choices = [
      ...functionNames().map((name) => ({ label: name, insert: `${name}(` })),
      ...tables.map((name) => ({ label: name, insert: name })),
      ...variables.map((name) => ({ label: `{${name}}`, insert: `{${name}}` }))
    ]
      .filter(({ label }) => starts(label))
      // The short ones are the usual ones: SUM before SUBSTITUTE.
      .sort((a, b) => a.label.length - b.label.length)
      .slice(0, MOST_CHOICES)
      .map((choice) => ({ ...choice, start: before.length - word.length }))
  }

  function choose({ insert, start }: Choice): void {
    write(insert, start, caret())
    _choices = []
  }

  function onInput(): void {
    _edited ??= cell
    showPreview()
    findChoices()
  }

  function stop(): void {
    clearTimeout(timer)
    _edited = null
    _preview = null
    _choices = []
    pointed = null
  }

  async function commit(): Promise<void> {
    const target = _edited
    const text = _text
    stop()
    if (target && text !== target.input) await target.editor.commit(target.pos, text, target.format)
  }

  async function onKeydown(event: KeyboardEvent): Promise<void> {
    if (event.isComposing || !cell) return
    const target = cell
    if (_choices.length && ['ArrowDown', 'ArrowUp', 'Tab', 'Enter'].includes(event.key)) {
      event.preventDefault()
      if (event.key === 'ArrowDown') _choice = (_choice + 1) % _choices.length
      else if (event.key === 'ArrowUp') _choice = (_choice || _choices.length) - 1
      else choose(_choices[_choice])
    } else if (event.key === 'Enter') {
      event.preventDefault()
      await commit()
      target.editor.goDown(target)
    } else if (event.key === 'Tab') {
      event.preventDefault()
      await commit()
      target.editor.focus()
    } else if (event.key === 'Escape') {
      event.preventDefault()
      if (_choices.length) {
        _choices = []
        return
      }
      stop()
      target.editor.focus()
    }
  }

  /** `C5` goes to that cell. Another text is a name for this one. */
  function nameCell(field: HTMLInputElement): void {
    if (!cell) return
    const name = field.value.trim()
    const known = cell.variable ?? cell.name
    if (name && name !== known && !cell.editor.goTo(name) && !cell.editor.nameCell(cell.pos, name))
      toast.error($_('This name is already used.'))
    field.value = cell.variable ?? cell.name
  }

  function nameTable(field: HTMLInputElement): void {
    if (!cell) return
    if (!cell.editor.renameTable(cell.tablePos, field.value))
      toast.error($_('This name cannot be given to a table.'))
    field.value = $_$_activeCell?.table ?? ''
  }

  function onNameKey(event: KeyboardEvent): void {
    const field = event.currentTarget as HTMLInputElement
    if (event.key === 'Escape') field.value = field.defaultValue
    if (event.key === 'Escape' || event.key === 'Enter') {
      event.preventDefault()
      cell?.editor.focus()
    }
  }
</script>

<div class="formula-bar-host app-component-no-print">
  {#if cell}
    <div class="formula-bar" role="toolbar" aria-label={$_('Formula')}>
      <input
        class="table-name"
        value={cell.table}
        defaultValue={cell.table}
        size={Math.max(6, cell.table.length)}
        title={$_('Name of the table')}
        aria-label={$_('Name of the table')}
        spellcheck="false"
        onkeydown={onNameKey}
        onchange={(event) => nameTable(event.currentTarget)}
      />
      <input
        class="cell-name"
        value={cell.variable ?? cell.name}
        defaultValue={cell.variable ?? cell.name}
        title={$_('Name this cell to use its value anywhere, or go to a cell')}
        aria-label={$_('Name of the cell')}
        spellcheck="false"
        onfocus={(event) => event.currentTarget.select()}
        onkeydown={onNameKey}
        onchange={(event) => nameCell(event.currentTarget)}
      />
      <i class="ph-light ph-function" aria-hidden="true"></i>
      <div class="field">
        <input
          bind:this={_field}
          bind:value={_text}
          placeholder={$_('Value or =formula')}
          aria-label={$_('Formula')}
          spellcheck="false"
          autocomplete="off"
          oninput={onInput}
          onkeydown={onKeydown}
          onblur={commit}
        />
        {#if _preview !== null}
          <output class:is-wrong={_preview.startsWith('#')}>{_preview}</output>
        {/if}
        {#if _choices.length}
          <ul role="listbox">
            {#each _choices as choice, i (choice.label)}
              <li role="option" aria-selected={i === _choice}>
                <button
                  type="button"
                  tabindex="-1"
                  onmousedown={(event) => {
                    event.preventDefault()
                    choose(choice)
                  }}
                >
                  {choice.label}
                </button>
              </li>
            {/each}
          </ul>
        {/if}
      </div>
      <select
        value={cell.format}
        disabled={!cell.isFormula}
        title={$_('Number format')}
        aria-label={$_('Number format')}
        onchange={(event) =>
          void cell.editor.commit(cell.pos, cell.input, event.currentTarget.value)}
      >
        <option value="">{$_('General')}</option>
        {#each NUMBER_FORMATS as format (format)}<option value={format}>{format}</option>{/each}
      </select>
      <button
        type="button"
        title={$_('Table Sheets')}
        aria-label={$_('Table Sheets')}
        onclick={() => _$_tableDialog.set('sheets')}
      >
        <i class="ph-light ph-grid-nine"></i>
      </button>
    </div>
  {/if}
</div>

<style>
  /* Like the bar of the modes, on the other side of the page. */
  .formula-bar-host {
    position: relative;
    z-index: 121;
    flex: none;
    height: 0;
  }
  .formula-bar {
    position: absolute;
    top: 4px;
    inset-inline-start: 20px;
    display: flex;
    gap: 4px;
    align-items: center;
    box-sizing: border-box;
    width: min(620px, calc(100% - 380px));
    min-width: min(340px, calc(100% - 40px));
    height: 44px;
    padding: 6px;
    border: 1px solid var(--line);
    border-radius: 10px;
    background: var(--panel, var(--color-base-100));
    box-shadow: 0 6px 20px rgb(15 23 42 / 0.1);
    color: var(--text, var(--color-base-content));
    font-family: var(--brand-font-sans, system-ui, sans-serif);
    font-size: 12.5px;
  }
  input,
  select {
    box-sizing: border-box;
    min-width: 0;
    height: 28px;
    padding: 0 6px;
    border: 1px solid transparent;
    border-radius: 6px;
    outline: none;
    background: none;
    color: inherit;
    font: inherit;
  }
  :is(input, select):hover:enabled {
    background: var(--hover, color-mix(in srgb, currentColor 8%, transparent));
  }
  :is(input, select, button):focus-visible {
    border-color: var(--color-primary);
    background: var(--color-base-100);
  }
  select:disabled {
    opacity: 0.5;
  }
  .table-name {
    flex: 0 1 auto;
    max-width: 120px;
    color: var(--inert, inherit);
    text-overflow: ellipsis;
  }
  .cell-name {
    flex: 0 0 72px;
    width: 72px;
    border-color: var(--line);
    font-weight: 600;
    text-align: center;
    text-overflow: ellipsis;
  }
  .formula-bar > i {
    padding-inline: 4px;
    font-size: 16px;
  }
  .field {
    position: relative;
    display: flex;
    flex: 1;
    align-items: center;
    min-width: 0;
    border: 1px solid var(--line);
    border-radius: 6px;
  }
  .field:focus-within {
    border-color: var(--color-primary);
  }
  .field input,
  .field input:hover {
    flex: 1;
    height: 26px;
    border: 0;
    background: none;
    font-family: ui-monospace, 'SF Mono', Menlo, Consolas, monospace;
  }
  output {
    overflow: hidden;
    max-width: 40%;
    padding-inline: 8px;
    color: var(--inert, inherit);
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  output::before {
    content: '= ';
  }
  output.is-wrong {
    color: var(--color-error);
  }
  output.is-wrong::before {
    content: '';
  }
  ul {
    position: absolute;
    top: calc(100% + 6px);
    inset-inline-start: 0;
    min-width: 180px;
    margin: 0;
    padding: 4px;
    border: 1px solid var(--line);
    border-radius: 8px;
    background: var(--panel, var(--color-base-100));
    box-shadow: 0 6px 20px rgb(15 23 42 / 0.16);
    list-style: none;
  }
  li button {
    width: 100%;
    padding: 5px 8px;
    border: 0;
    border-radius: 5px;
    background: none;
    color: inherit;
    font: inherit;
    text-align: start;
  }
  li[aria-selected='true'] button,
  li button:hover {
    background: var(--hover, color-mix(in srgb, currentColor 8%, transparent));
  }
  .formula-bar > button {
    display: grid;
    flex: none;
    place-items: center;
    width: 28px;
    height: 28px;
    border: 1px solid transparent;
    border-radius: 6px;
    background: none;
    color: inherit;
    font-size: 16px;
  }
  .formula-bar > button:hover {
    background: var(--hover, color-mix(in srgb, currentColor 8%, transparent));
  }
  @media (max-width: 900px) {
    .formula-bar {
      width: calc(100% - 40px);
    }
    .table-name,
    select {
      display: none;
    }
  }
</style>
