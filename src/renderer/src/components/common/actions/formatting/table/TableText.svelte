<script lang="ts">
  /** "Convert Table to Text" and "Convert Text to Table": what is between the cells. */
  import { _ } from 'svelte-i18n'
  import toast from 'svelte-hot-french-toast'
  import {
    tableToText,
    textToTable
  } from '../../../../../extensions/tiptap/CustomTableExtension/tableCommands'
  import OptionsDialog from '../../../modal/OptionsDialog.svelte'
  import DialogButtons from './DialogButtons.svelte'
  import { activeEditor, onTable } from './tableActions'

  let { view, onClose }: { view: 'toText' | 'toTable'; onClose: () => void } = $props()

  const CHOICES: [string, string][] = [
    ['\n', 'Paragraph marks'],
    ['\t', 'Tabs'],
    [',', 'Commas'],
    ['other', 'Other']
  ]
  // Not derived: closing empties the view before the action runs.
  // svelte-ignore state_referenced_locally
  const isToText = view === 'toText'

  /** What the lines that are selected have between their parts. */
  function guess(): string {
    const editor = activeEditor()
    if (view === 'toText' || !editor) return '\t'
    const { from, to } = editor.state.selection
    const text = editor.state.doc.textBetween(from, to, '\n')
    return ['\t', ';', ','].find((mark) => text.includes(mark)) ?? '\n'
  }
  const found = guess()
  const isListed = CHOICES.some(([value]) => value === found)
  let _choice = $state(isListed ? found : 'other')
  let _other = $state(isListed ? '-' : found)
  let _columns = $state(1)

  function apply(): void {
    const separator = _choice === 'other' ? _other || ' ' : _choice
    onClose()
    if (isToText) {
      onTable(tableToText(separator))
      return
    }
    const editor = activeEditor()
    if (!editor) return
    const columns = separator === '\n' ? Math.min(63, Math.max(1, _columns || 1)) : 0
    if (!textToTable(separator, columns)(editor.state, editor.view.dispatch)) {
      toast.error($_('Select the lines to put in a table.'))
    }
    editor.view.focus()
  }
</script>

<OptionsDialog
  title={$_(isToText ? 'Convert Table to Text' : 'Convert Text to Table')}
  size="narrow"
  step={view}
  {onClose}
  onEnter={apply}
>
  <div class="ld-body ld-form">
    <b>{$_('Separate text with')}</b>
    {#each CHOICES as [value, label] (value)}
      <label class="ld-choice">
        <input type="radio" name="table-separator" {value} bind:group={_choice} />
        {$_(label)}
        {#if value === 'other'}
          <input
            class="other"
            maxlength="3"
            aria-label={$_('Other')}
            bind:value={_other}
            onfocus={() => (_choice = 'other')}
          />
        {/if}
      </label>
    {/each}
    {#if !isToText && _choice === '\n'}
      <label class="ld-field">
        <span>{$_('Number of columns')}</span>
        <input type="number" min="1" max="63" bind:value={_columns} />
      </label>
    {/if}
  </div>
  <DialogButtons onApply={apply} {onClose} />
</OptionsDialog>

<style>
  .other {
    width: 44px;
  }
  .ld-field span {
    flex: 1;
  }
</style>
