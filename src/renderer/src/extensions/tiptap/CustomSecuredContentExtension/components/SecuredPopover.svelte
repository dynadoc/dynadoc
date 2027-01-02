<script lang="ts">
  /** What can be done with one protected text, next to it. */
  import { _ } from 'svelte-i18n'
  import type { Editor } from '@tiptap/core'
  import {
    changePassword,
    lockAgain,
    needsPassword,
    onOpened,
    openedText,
    reveal,
    unlock,
    unprotect,
    updateProtected,
    type ShieldMethod
  } from '../securedContent'
  import { LOOKS } from '../looks'

  interface Props {
    editor: Editor
    getPos: () => number | undefined
    close: () => void
  }
  let { editor, getPos, close }: Props = $props()

  let _version = $state(0)
  let _password = $state('')
  let _next = $state('')
  let _hint = $state('')
  let _isWrong = $state(false)
  let _isBusy = $state(false)
  let _isChanging = $state(false)

  $effect(() => {
    const refresh = (): void => void (_version += 1)
    editor.on('transaction', refresh)
    const stop = onOpened(editor, refresh)
    return () => {
      editor.off('transaction', refresh)
      stop()
    }
  })

  const _node = $derived.by(() => {
    void _version
    const pos = getPos()
    return pos === undefined ? null : editor.state.doc.nodeAt(pos)
  })
  const _isSecret = $derived(Boolean(_node && needsPassword(_node)))
  const _isOpen = $derived.by(() => {
    void _version
    return Boolean(_node && openedText(editor, _node))
  })
  const _canEdit = $derived.by(() => {
    void _version
    return editor.isEditable
  })
  const _date = $derived(_node?.attrs.at ? new Date(_node.attrs.at).toLocaleDateString() : '')

  async function open(event: SubmitEvent): Promise<void> {
    event.preventDefault()
    if (!_password || _isBusy) return
    _isBusy = true
    const count = await unlock(editor, _password)
    _isBusy = false
    _isWrong = !count || !_isOpen
    if (count) _password = ''
  }

  async function savePassword(event: SubmitEvent): Promise<void> {
    event.preventDefault()
    const pos = getPos()
    if (pos === undefined || _isBusy) return
    _isBusy = true
    const isDone = await changePassword(editor, pos, _next, _hint.trim())
    _isBusy = false
    if (isDone) close()
  }

  const at = (act: (pos: number) => unknown): void => {
    const pos = getPos()
    if (pos !== undefined) act(pos)
  }
  const focus = (element: HTMLElement): void => element.focus()
</script>

{#if _node}
  <div class="pop-title">
    <i class="ph-light {_isSecret ? 'ph-lock-key' : 'ph-eye-slash'}"></i>
    <span>{_node.attrs.label || $_('Protected text')}</span>
  </div>
  {#if _node.attrs.author || _date}
    <div class="pop-by">{[_node.attrs.author, _date].filter(Boolean).join(' · ')}</div>
  {/if}

  {#if _isSecret && !_isOpen}
    <form onsubmit={open}>
      <input
        type="password"
        class="pane-field"
        placeholder={$_('Password')}
        aria-label={$_('Password')}
        aria-invalid={_isWrong}
        autocomplete="off"
        bind:value={_password}
        oninput={() => (_isWrong = false)}
        use:focus
      />
      <button type="submit" class="pane-button is-main" disabled={!_password || _isBusy}>
        {_isBusy ? $_('Opening…') : $_('Open')}
      </button>
    </form>
    {#if _isWrong}<p class="pane-error" role="alert">
        {$_('This password does not open it.')}
      </p>{/if}
    {#if _node.attrs.hint}<p class="pane-note">{$_('Hint')}: {_node.attrs.hint}</p>{/if}
  {:else}
    <div class="pop-actions">
      {#if _isOpen}
        <button
          type="button"
          class="pane-button"
          onclick={() => at((pos) => lockAgain(editor, pos))}
        >
          <i class="ph-light ph-lock"></i>{$_('Cover again')}
        </button>
      {:else}
        <button type="button" class="pane-button" onclick={() => at((pos) => reveal(editor, pos))}>
          <i class="ph-light ph-eye"></i>{$_('Show the text')}
        </button>
      {/if}
      {#if _canEdit}
        <button
          type="button"
          class="pane-button"
          onclick={() => at((pos) => unprotect(editor, pos) && close())}
        >
          <i class="ph-light ph-shield-slash"></i>{$_('Remove protection')}
        </button>
      {/if}
    </div>
  {/if}

  {#if _canEdit}
    <div class="pane-choices" role="group" aria-label={$_('Look')}>
      {#each LOOKS as look (look.id)}
        <button
          type="button"
          aria-pressed={_node.attrs.shieldMethod === look.id}
          onclick={() =>
            at((pos) => updateProtected(editor, pos, { shieldMethod: look.id as ShieldMethod }))}
        >
          <i class="ph-light {look.icon}"></i>{$_(look.label)}
        </button>
      {/each}
    </div>
    {#if !_isSecret || _isOpen}
      {#if _isChanging}
        <form class="is-column" onsubmit={savePassword}>
          <input
            type="password"
            class="pane-field"
            placeholder={_isSecret ? $_('New password, or nothing for none') : $_('Password')}
            aria-label={$_('New password')}
            autocomplete="new-password"
            bind:value={_next}
            use:focus
          />
          <input class="pane-field" placeholder={$_('Hint (optional)')} bind:value={_hint} />
          <button
            type="submit"
            class="pane-button is-main"
            disabled={_isBusy || (!_isSecret && !_next)}
          >
            {$_('Save')}
          </button>
        </form>
      {:else}
        <button type="button" class="pane-link" onclick={() => (_isChanging = true)}>
          {_isSecret ? $_('Change the password…') : $_('Add a password…')}
        </button>
      {/if}
    {/if}
  {/if}
{/if}
