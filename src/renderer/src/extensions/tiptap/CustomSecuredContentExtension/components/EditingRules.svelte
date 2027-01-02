<script lang="ts">
  /** "Restrict editing": what people may change in the document. */
  import { _ } from 'svelte-i18n'
  import { _$_documentEditorsList } from '../../../../stores/editor.store'
  import {
    EDITING_MODES,
    editingRule,
    setEditingRule,
    type EditingMode
  } from '../../CustomEditRestrictionExtension/editRestriction'

  const _documentStore = _$_documentEditorsList.getActive()
  const _id = $derived($_documentStore?.id)
  const _rule = $derived(editingRule($_documentStore?.document))

  let _picked = $state<EditingMode | null>(null)
  let _password = $state('')
  let _isWrong = $state(false)
  let _isBusy = $state(false)
  const _mode = $derived(_picked ?? _rule.mode)
  const _isNew = $derived(_mode !== _rule.mode)

  // Another document: what was typed was not for it.
  $effect(() => {
    void _id
    _picked = null
    _password = ''
    _isWrong = false
  })

  async function save(event: SubmitEvent): Promise<void> {
    event.preventDefault()
    const id = _id
    if (!id || _isBusy) return
    _isBusy = true
    const isDone = await setEditingRule(id, _mode, { current: _password, next: _password })
    _isBusy = false
    _isWrong = !isDone
    if (!isDone) return
    _picked = null
    _password = ''
  }
</script>

<form class="pane-section" onsubmit={save}>
  <h3>{$_('What people can do')}</h3>
  <div role="radiogroup" aria-label={$_('What people can do')}>
    {#each EDITING_MODES as mode (mode.id)}
      <button
        type="button"
        role="radio"
        class="pane-option"
        aria-checked={_mode === mode.id}
        onclick={() => (_picked = mode.id)}
      >
        <i class="ph-light {mode.icon}" aria-hidden="true"></i>
        <span>{$_(mode.label)}<small>{$_(mode.note)}</small></span>
      </button>
    {/each}
  </div>
  {#if _isNew}
    <input
      type="password"
      class="pane-field"
      style="margin-top: 8px"
      aria-label={_rule.seal ? $_('Password of this rule') : $_('Password to change it (optional)')}
      placeholder={_rule.seal
        ? $_('Password of this rule')
        : $_('Password to change it (optional)')}
      aria-invalid={_isWrong}
      autocomplete="off"
      hidden={!_rule.seal && _mode === 'free'}
      bind:value={_password}
      oninput={() => (_isWrong = false)}
    />
    {#if _isWrong}<p class="pane-error" role="alert">{$_('This is not the password.')}</p>{/if}
    <button
      type="submit"
      class="pane-button is-main is-wide"
      style="margin-top: 8px"
      disabled={_isBusy || (Boolean(_rule.seal) && !_password)}
    >
      {_mode === 'free' ? $_('Stop restricting') : $_('Apply')}
    </button>
  {:else if _rule.mode !== 'free'}
    <p class="pane-note">
      <i class="ph-light ph-lock-simple"></i>
      {_rule.seal ? $_('Changing it asks for the password.') : $_('Anyone can change it.')}
    </p>
  {/if}
</form>
