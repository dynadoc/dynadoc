<script lang="ts">
  /** When a text is shown: a variable, and what it has to be. */
  import { _ } from 'svelte-i18n'
  import { untrack } from 'svelte'
  import type { Editor } from '@tiptap/core'
  import { CONDITION_OPS, isMet, plainValue, type Condition } from '../conditions'
  import { valueOfVariable, variableNames } from '../conditionText'
  import { openPane } from '../../../../services/view/documentView'

  interface Props {
    editor: Editor
    /** Without one, the selection gets a new condition. */
    condition?: Condition & { id: string }
    close: () => void
  }
  let { editor, condition, close }: Props = $props()

  const names = variableNames()
  const given = untrack(() => condition)
  // A variable that was deleted is still what the text waits for.
  const _names = given && !names.includes(given.variable) ? [given.variable, ...names] : names
  let _variable = $state(given?.variable ?? names[0] ?? '')
  let _op = $state(given?.op ?? 'is')
  let _value = $state(given?.value ?? '')
  const _takesValue = $derived(CONDITION_OPS.find(({ id }) => id === _op)?.takesValue ?? true)
  const _now = $derived(_variable ? valueOfVariable(_variable) : '')
  const _isShown = $derived(isMet({ variable: _variable, op: _op, value: _value }, _now))

  function save(event: SubmitEvent): void {
    event.preventDefault()
    const next = { variable: _variable, op: _op, value: _takesValue ? _value.trim() : '' }
    if (given) editor.commands.updateCondition(given.id, next)
    else editor.chain().focus().setCondition(next).run()
    close()
  }
  function remove(): void {
    if (given) editor.commands.removeCondition(given.id)
    close()
  }
  function openVariables(): void {
    openPane('variablesManager')
    close()
  }
</script>

<div class="pop-title"><i class="ph-light ph-git-branch"></i>{$_('Show this text when')}</div>
{#if !_names.length}
  <p class="pane-note">{$_('A condition needs a variable. This document has none yet.')}</p>
  <div class="pop-actions">
    <button type="button" class="pane-button is-main" onclick={openVariables}>
      {$_('Create a variable')}
    </button>
  </div>
{:else}
  <form class="is-column" onsubmit={save}>
    <select class="pane-field" aria-label={$_('Variable')} bind:value={_variable}>
      {#each _names as name (name)}<option value={name}>@{name}</option>{/each}
    </select>
    <select class="pane-field" aria-label={$_('Condition')} bind:value={_op}>
      {#each CONDITION_OPS as op (op.id)}<option value={op.id}>
          {$_(`condition.${op.id}`)}
        </option>{/each}
    </select>
    {#if _takesValue}
      <input
        class="pane-field"
        aria-label={$_('Value')}
        placeholder={plainValue(_now) || $_('Value')}
        bind:value={_value}
      />
    {/if}
    <p class="pane-note">
      {_isShown ? $_('Shown now') : $_('Hidden now')} · @{_variable} = {plainValue(_now) ||
        $_('empty')}
    </p>
    <div class="pane-row">
      <button type="submit" class="pane-button is-main" disabled={!_variable}>{$_('Save')}</button>
      {#if given}
        <button type="button" class="pane-button" onclick={remove}>{$_('Always show')}</button>
      {/if}
    </div>
  </form>
{/if}
