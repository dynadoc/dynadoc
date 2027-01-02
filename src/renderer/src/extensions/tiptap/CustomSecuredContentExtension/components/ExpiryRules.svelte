<script lang="ts">
  /** When the document stops opening: on a day, after some time, or after some openings. */
  import { _ } from 'svelte-i18n'
  import { get } from 'svelte/store'
  import toast from 'svelte-hot-french-toast'
  import { _$_documentEditorsList } from '../../../../stores/editor.store'
  import { authStore } from '../../../../stores/auth.store'
  import type { EphemeralRule } from '../../../../models/DocumentInfo'

  const MODES = [
    { id: 'absolute', label: 'On a date' },
    { id: 'afterCreated', label: 'After its creation' },
    { id: 'afterFirstRead', label: 'After its first opening' }
  ] as const
  const UNITS = [
    { id: 'hour', label: 'hours' },
    { id: 'day', label: 'days' },
    { id: 'week', label: 'weeks' },
    { id: 'month', label: 'months' }
  ] as const

  const HOUR = 3_600_000
  const LENGTHS: Record<string, number> = {
    minute: HOUR / 60,
    hour: HOUR,
    day: HOUR * 24,
    week: HOUR * 168,
    month: HOUR * 720,
    year: HOUR * 8760
  }

  const _documentStore = _$_documentEditorsList.getActive()
  let _isOn = $state(false)
  let _mode = $state<string>('absolute')
  let _deadline = $state('')
  let _amount = $state(7)
  let _unit = $state<string>('day')
  let _maxReads = $state<number | null>(null)
  let _error = $state('')

  const localTime = (iso: string): string => {
    const date = new Date(iso)
    return Number.isNaN(date.getTime())
      ? ''
      : new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
  }

  let shownId = ''
  $effect(() => {
    const active = $_documentStore
    if (!active || active.id === shownId) return
    shownId = active.id
    const ephemeral = active.document?.config?.security?.ephemeral
    const rule = ephemeral?.rules?.[0]
    _isOn = Boolean(ephemeral?.enabled)
    _mode = rule?.mode ?? 'absolute'
    _deadline = rule?.deadlineAt ? localTime(rule.deadlineAt) : ''
    _amount = rule?.duration?.value ?? 7
    _unit = rule?.duration?.unit ?? 'day'
    _maxReads = rule?.maxReads ?? null
    _error = ''
  })

  function save(event?: Event): void {
    event?.preventDefault()
    const id = $_documentStore?.id
    if (!id) return
    _error = ''
    if (_isOn && _mode === 'absolute') {
      const deadline = new Date(_deadline).getTime()
      if (Number.isNaN(deadline) || deadline <= Date.now()) {
        _error = $_('Choose a date that is still to come.')
        return
      }
    }
    if (_isOn && _mode !== 'absolute' && !(_amount > 0)) {
      _error = $_('Choose how long it stays open.')
      return
    }
    const created = new Date($_documentStore?.document?.info?.createdAt ?? Date.now()).getTime()
    if (_isOn && _mode === 'afterCreated' && created + _amount * LENGTHS[_unit] <= Date.now()) {
      _error = $_('This time is over already: the document would not open again.')
      return
    }
    _$_documentEditorsList.updateDocumentConfig(id, (doc) => {
      const security = { ...doc.config.security }
      const ephemeral = { ...security.ephemeral }
      const [first, ...others] = ephemeral.rules ?? []
      const rule = {
        ...(first ?? { id: 'default', deleteForOwner: false }),
        enabled: _isOn,
        mode: _mode,
        maxReads: _maxReads && _maxReads > 0 ? Math.round(_maxReads) : undefined,
        deadlineAt:
          _mode === 'absolute' && _deadline ? new Date(_deadline).toISOString() : undefined,
        duration: _mode === 'absolute' ? undefined : { value: Number(_amount), unit: _unit },
        durationMs: undefined
      } as EphemeralRule
      // The owner is not locked out of their own document.
      const user = get(authStore)?.user
      security.ownerEmail ||= user?.email ?? ''
      security.ephemeral = { ...ephemeral, enabled: _isOn, rules: [rule, ...others] }
      doc.config.security = security
    })
    toast.success(_isOn ? $_('The end date is saved.') : $_('The document has no end date.'))
  }
</script>

<form class="pane-section" onsubmit={save}>
  <h3>{$_('End date')}</h3>
  <label class="pane-check">
    <input
      type="checkbox"
      bind:checked={_isOn}
      onchange={() => {
        if (!_isOn) save()
      }}
    />
    <span>{$_('Stop opening this document')}</span>
  </label>
  {#if _isOn}
    <select class="pane-field" aria-label={$_('When')} bind:value={_mode}>
      {#each MODES as mode (mode.id)}<option value={mode.id}>{$_(mode.label)}</option>{/each}
    </select>
    {#if _mode === 'absolute'}
      <input
        type="datetime-local"
        class="pane-field"
        style="margin-top: 6px"
        aria-label={$_('Date')}
        bind:value={_deadline}
      />
    {:else}
      <div class="pane-row" style="margin-top: 6px">
        <input
          type="number"
          min="1"
          class="pane-field"
          aria-label={$_('How long')}
          bind:value={_amount}
        />
        <select class="pane-field" aria-label={$_('Unit')} bind:value={_unit}>
          {#each UNITS as unit (unit.id)}<option value={unit.id}>{$_(unit.label)}</option>{/each}
        </select>
      </div>
    {/if}
    <label class="pane-label" for="expiry-reads">{$_('Or after this many openings')}</label>
    <input
      id="expiry-reads"
      type="number"
      min="1"
      class="pane-field"
      placeholder={$_('No limit')}
      bind:value={_maxReads}
    />
    {#if !$authStore?.user}
      <p class="pane-note">
        {$_('Sign in first, to keep opening it yourself: without an account it ends for you too.')}
      </p>
    {/if}
    {#if _error}<p class="pane-error" role="alert">{_error}</p>{/if}
    <button type="submit" class="pane-button is-main is-wide" style="margin-top: 10px">
      {$_('Save')}
    </button>
  {/if}
</form>
