<script lang="ts">
  /** The protected texts of the document, and what people may do with it. */
  import { _ } from 'svelte-i18n'
  import type { Editor } from '@tiptap/core'
  import { NodeSelection } from '@tiptap/pm/state'
  import toast from 'svelte-hot-french-toast'
  import { _$_documentEditorsList, _$_wysiwygEditorsList } from '../../../../stores/editor.store'
  import { _$_protectionTab } from '../../../../stores/documentView.store'
  import { openConfirmModal } from '../../../../stores/confirmModal.store'
  import { currentAuthor } from '../../../../services/currentAuthor'
  import PaneHead from '../../../../components/sideBar/secondarySideBar/components/PaneHead.svelte'
  import InfoPopover from '../../../../components/common/info/InfoPopover.svelte'
  import {
    listProtected,
    lockAgain,
    needsPassword,
    onOpened,
    openedText,
    protectText,
    reveal,
    unlock,
    unprotect,
    type SecuredScope,
    type ShieldMethod
  } from '../securedContent'
  import { LOOKS } from '../looks'
  import EditingRules from './EditingRules.svelte'
  import ExpiryRules from './ExpiryRules.svelte'

  const SCOPES: { id: SecuredScope; label: string }[] = [
    { id: 'selection', label: 'Selection' },
    { id: 'word', label: 'Word at the cursor' },
    { id: 'sentence', label: 'Sentence' },
    { id: 'paragraph', label: 'Paragraph' },
    { id: 'section', label: 'Section, with its heading' },
    { id: 'document', label: 'Whole document' }
  ]

  const _entryStore = _$_wysiwygEditorsList.getActive()
  const _documentStore = _$_documentEditorsList.getActive()
  const _translationStore = _$_documentEditorsList.getActiveTranslation()
  const _editor = $derived.by((): Editor | null => {
    void [$_entryStore, $_documentStore, $_translationStore]
    return (_$_wysiwygEditorsList.getDisplayedEntry()?.editor as Editor) ?? null
  })

  let _version = $state(0)
  let _scope = $state<SecuredScope>('selection')
  let _look = $state<ShieldMethod>('lock')
  let _hasPassword = $state(true)
  let _password = $state('')
  let _isShown = $state(false)
  let _hint = $state('')
  let _label = $state('')
  let _isBusy = $state(false)
  let _error = $state('')
  let _openPassword = $state('')
  let _isWrong = $state(false)

  $effect(() => {
    const editor = _editor
    if (!editor || editor.isDestroyed) return undefined
    const refresh = (): void => void (_version += 1)
    editor.on('transaction', refresh)
    const stop = onOpened(editor, refresh)
    return () => {
      editor.off('transaction', refresh)
      stop()
    }
  })

  const _items = $derived.by(() => {
    void _version
    if (!_editor || _editor.isDestroyed) return []
    return listProtected(_editor).map(({ pos, node }) => ({
      pos,
      id: String(node.attrs.id ?? pos),
      look: node.attrs.shieldMethod as ShieldMethod,
      isSecret: needsPassword(node),
      isOpen: Boolean(openedText(_editor, node)),
      text: openedText(_editor, node)?.value ?? '',
      label: String(node.attrs.label ?? ''),
      hint: String(node.attrs.hint ?? '')
    }))
  })
  const _locked = $derived(_items.filter((item) => item.isSecret && !item.isOpen))
  const _canEdit = $derived.by(() => {
    void _version
    return Boolean(_editor?.isEditable)
  })
  const _hasSelection = $derived.by(() => {
    void _version
    return Boolean(_editor && !_editor.isDestroyed && !_editor.state.selection.empty)
  })
  const _needsSelection = $derived(_scope === 'selection' && !_hasSelection)

  async function protect(event: SubmitEvent): Promise<void> {
    event.preventDefault()
    if (!_editor || _isBusy || _needsSelection) return
    _isBusy = true
    _error = ''
    const { done, skipped } = await protectText(_editor, {
      scope: _scope,
      look: _look,
      password: _hasPassword ? _password : '',
      hint: _hasPassword ? _hint.trim() : '',
      label: _label.trim(),
      author: currentAuthor()
    })
    _isBusy = false
    if (!done) {
      _error = $_('There is no text to protect here.')
      return
    }
    _password = ''
    _hint = ''
    _label = ''
    toast.success(
      skipped ? $_('Protected. Pictures and code stay visible.') : $_('The text is protected.')
    )
  }

  async function open(event: SubmitEvent): Promise<void> {
    event.preventDefault()
    if (!_editor || !_openPassword || _isBusy) return
    _isBusy = true
    const count = await unlock(_editor, _openPassword)
    _isBusy = false
    _isWrong = !count
    if (count) _openPassword = ''
  }

  function goTo(pos: number): void {
    if (!_editor) return
    const { state, view } = _editor
    view.dispatch(state.tr.setSelection(NodeSelection.create(state.doc, pos)).scrollIntoView())
    ;(view.nodeDOM(pos) as HTMLElement | null)?.scrollIntoView({ block: 'center' })
  }

  async function removeAll(): Promise<void> {
    const open = _items.filter((item) => !item.isSecret || item.isOpen)
    const isSure = await openConfirmModal({
      title: $_('Remove protection'),
      message: $_('Show the text of {count} protected places to everyone?', {
        values: { count: open.length }
      }),
      confirmText: $_('Remove protection')
    })
    if (!isSure || !_editor) return
    // From the end: the places before do not move.
    const places = listProtected(_editor).reverse()
    for (const { pos } of places) unprotect(_editor, pos)
  }
</script>

<div class="pane" data-pane="protection">
  <PaneHead title={$_('Protection')}>
    <InfoPopover title={$_('What protects what')} maxWidth={340}>
      <p>
        {$_(
          'With a password, a text is encrypted in the file: nobody reads it without the password, and a lost password cannot be recovered.'
        )}
      </p>
      <p>
        {$_(
          'Without a password, a text is only covered: anyone can show it again. The same goes for editing rules and dates: they guide people in dynadoc.'
        )}
      </p>
      <p>{$_('Copies that were saved or sent before are not changed.')}</p>
    </InfoPopover>
  </PaneHead>

  <div class="pane-tabs" role="tablist">
    <button
      type="button"
      role="tab"
      aria-selected={$_$_protectionTab === 'text'}
      onclick={() => _$_protectionTab.set('text')}
    >
      {$_('Text')}
    </button>
    <button
      type="button"
      role="tab"
      aria-selected={$_$_protectionTab === 'document'}
      onclick={() => _$_protectionTab.set('document')}
    >
      {$_('Document')}
    </button>
  </div>

  <div class="pane-body">
    {#if $_$_protectionTab === 'document'}
      <EditingRules />
      <ExpiryRules />
    {:else if !_editor}
      <p class="pane-empty">{$_('Open a document first.')}</p>
    {:else}
      {#if _canEdit}
        <form class="pane-section" onsubmit={protect}>
          <label class="pane-label" for="protect-scope" style="margin-top: 0">
            {$_('Protect')}
          </label>
          <select id="protect-scope" class="pane-field" bind:value={_scope}>
            {#each SCOPES as scope (scope.id)}
              <option value={scope.id}>{$_(scope.label)}</option>
            {/each}
          </select>

          <span class="pane-label">{$_('Look')}</span>
          <div class="pane-choices" role="group" aria-label={$_('Look')}>
            {#each LOOKS as look (look.id)}
              <button
                type="button"
                aria-pressed={_look === look.id}
                onclick={() => (_look = look.id)}
              >
                <i class="ph-light {look.icon}"></i>{$_(look.label)}
              </button>
            {/each}
          </div>

          {#if _look === 'lock'}
            <label class="pane-label" for="protect-label">{$_('Shown instead (optional)')}</label>
            <input
              id="protect-label"
              class="pane-field"
              maxlength="60"
              placeholder={$_('Salary')}
              bind:value={_label}
            />
          {/if}

          <label class="pane-check" style="margin-top: 8px">
            <input type="checkbox" bind:checked={_hasPassword} />
            <span>{$_('Encrypt with a password')}</span>
          </label>
          {#if _hasPassword}
            <div class="pane-row">
              <input
                type={_isShown ? 'text' : 'password'}
                class="pane-field"
                aria-label={$_('Password')}
                placeholder={$_('Password')}
                autocomplete="new-password"
                bind:value={_password}
              />
              <button
                type="button"
                class="pane-icon"
                aria-pressed={_isShown}
                title={$_('Show the password')}
                aria-label={$_('Show the password')}
                onclick={() => (_isShown = !_isShown)}
              >
                <i class="ph-light {_isShown ? 'ph-eye-slash' : 'ph-eye'}"></i>
              </button>
            </div>
            <input
              class="pane-field"
              style="margin-top: 6px"
              aria-label={$_('Hint (optional)')}
              placeholder={$_('Hint (optional)')}
              maxlength="120"
              bind:value={_hint}
            />
            <p class="pane-note">{$_('A lost password cannot be recovered.')}</p>
          {:else}
            <p class="pane-note">{$_('Covered only: anyone can show it again.')}</p>
          {/if}

          <button
            type="submit"
            class="pane-button is-main is-wide"
            style="margin-top: 10px"
            disabled={_isBusy || _needsSelection || (_hasPassword && !_password)}
          >
            {_isBusy ? $_('Encrypting…') : $_('Protect')}
          </button>
          {#if _needsSelection}<p class="pane-note">{$_('Select the text to protect.')}</p>{/if}
          {#if _error}<p class="pane-error" role="alert">{_error}</p>{/if}
        </form>
      {/if}

      <section class="pane-section">
        <h3>{$_('In this document')} <span class="pane-count">{_items.length}</span></h3>
        {#if _locked.length}
          <form class="pane-row" onsubmit={open}>
            <input
              type="password"
              class="pane-field"
              aria-label={$_('Password to open')}
              placeholder={$_('Password to open')}
              aria-invalid={_isWrong}
              autocomplete="off"
              bind:value={_openPassword}
              oninput={() => (_isWrong = false)}
            />
            <button type="submit" class="pane-button" disabled={!_openPassword || _isBusy}>
              {$_('Open')}
            </button>
          </form>
          {#if _isWrong}
            <p class="pane-error" role="alert">{$_('This password does not open any of them.')}</p>
          {/if}
        {/if}
        {#each _items as item (item.pos)}
          <div class="pane-item" data-protected={item.isSecret ? 'sealed' : 'covered'}>
            <i
              class="ph-light {item.isOpen
                ? 'ph-lock-open'
                : item.isSecret
                  ? 'ph-lock-key'
                  : 'ph-eye-slash'}"
            ></i>
            <button type="button" class="pane-go" onclick={() => goTo(item.pos)}>
              {item.text || item.label || $_('Protected text')}
              {#if item.hint && !item.isOpen}<small>{$_('Hint')}: {item.hint}</small>{/if}
            </button>
            {#if item.isOpen}
              <button
                type="button"
                class="pane-icon"
                title={$_('Cover again')}
                aria-label={$_('Cover again')}
                onclick={() => _editor && lockAgain(_editor, item.pos)}
              >
                <i class="ph-light ph-lock"></i>
              </button>
            {:else if !item.isSecret}
              <button
                type="button"
                class="pane-icon"
                title={$_('Show the text')}
                aria-label={$_('Show the text')}
                onclick={() => _editor && reveal(_editor, item.pos)}
              >
                <i class="ph-light ph-eye"></i>
              </button>
            {/if}
            {#if _canEdit && (item.isOpen || !item.isSecret)}
              <button
                type="button"
                class="pane-icon"
                title={$_('Remove protection')}
                aria-label={$_('Remove protection')}
                onclick={() => _editor && unprotect(_editor, item.pos)}
              >
                <i class="ph-light ph-shield-slash"></i>
              </button>
            {/if}
          </div>
        {:else}
          <p class="pane-note">{$_('Nothing is protected yet.')}</p>
        {/each}
        {#if _items.length > 1}
          <div class="pane-row" style="margin-top: 8px; flex-wrap: wrap">
            {#if _items.some((item) => item.isOpen)}
              <button
                type="button"
                class="pane-button"
                onclick={() => _editor && lockAgain(_editor)}
              >
                {$_('Cover all again')}
              </button>
            {/if}
            {#if _canEdit && _locked.length < _items.length}
              <button type="button" class="pane-button" onclick={removeAll}>
                {$_('Remove all')}
              </button>
            {/if}
          </div>
        {/if}
      </section>
    {/if}
  </div>
</div>
