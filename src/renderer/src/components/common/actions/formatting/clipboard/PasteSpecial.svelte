<script lang="ts">
  /** How to paste what is in the clipboard, and how to paste from now on. */
  import { get } from 'svelte/store'
  import { _ } from 'svelte-i18n'
  import OptionsDialog from '../../../modal/OptionsDialog.svelte'
  import DialogButtons from '../table/DialogButtons.svelte'
  import type { PasteMode } from '../../../../../services/clipboard/clipboardData'
  import { _$_pasteMode } from '../../../../../stores/pasteMode.store'
  import { _$_isPasteSpecial } from '../../../../../stores/pasteSpecial.store'
  import { GenericFormatingEditorCommands } from '../commands/GenericFormatingEditorCommands.svelte'

  const MODES: { id: PasteMode; name: string; hint: string }[] = [
    {
      id: 'source',
      name: 'Keep Source Formatting',
      hint: 'The text looks as it does where it was copied.'
    },
    {
      id: 'match',
      name: 'Matching Current Format',
      hint: 'The text takes the font, size and color of the place. Lists, tables and links stay.'
    },
    { id: 'text', name: 'Unformatted Text', hint: 'Only the words.' }
  ]

  const usual = get(_$_pasteMode)
  let _mode = $state<PasteMode>(usual)
  let _isUsual = $state(false)

  const close = (): void => _$_isPasteSpecial.set(false)

  function keep(): void {
    if (_isUsual) GenericFormatingEditorCommands.setDefaultPaste(_mode)
  }

  function paste(): void {
    keep()
    close()
    // Once the dialog has given the keyboard back to the text.
    setTimeout(() => GenericFormatingEditorCommands.paste(_mode))
  }
</script>

<OptionsDialog title={$_('Paste Special')} size="form" onClose={close} onEnter={paste}>
  <div class="ld-body ld-form">
    <div class="modes" role="radiogroup" aria-label={$_('Paste')}>
      {#each MODES as { id, name, hint } (id)}
        <label class:is-on={_mode === id}>
          <input type="radio" name="paste-mode" value={id} bind:group={_mode} />
          <span>
            <b>{$_(name)}{id === usual ? ` (${$_('Default')})` : ''}</b>
            <small>{$_(hint)}</small>
          </span>
        </label>
      {/each}
    </div>
    <label class="usual">
      <input type="checkbox" bind:checked={_isUsual} />
      {$_('Always paste this way')}
    </label>
  </div>
  <DialogButtons onApply={paste} onClose={close} />
</OptionsDialog>

<style>
  .modes {
    display: grid;
    gap: 6px;
  }
  .modes label {
    display: flex;
    gap: 10px;
    align-items: flex-start;
    padding: 8px 10px;
    border: 1px solid var(--rb-line);
    border-radius: 6px;
    cursor: pointer;
  }
  .modes label.is-on {
    border-color: var(--color-primary);
    background: var(--rb-press);
  }
  .modes span {
    display: grid;
    gap: 2px;
  }
  .modes small {
    color: var(--muted);
  }
  .usual {
    display: flex;
    gap: 8px;
    align-items: center;
  }
</style>
