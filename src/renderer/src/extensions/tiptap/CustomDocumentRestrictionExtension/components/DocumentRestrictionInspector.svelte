<script lang="ts">
  /** How much of each thing the document may have, next to how much it has. */
  import { _ } from 'svelte-i18n'
  import { _$_documentEditorsList } from '../../../../stores/editor.store'
  import PaneHead from '../../../../components/sideBar/secondarySideBar/components/PaneHead.svelte'
  import InfoPopover from '../../../../components/common/info/InfoPopover.svelte'
  import { saveDocumentRestrictionRules } from '../utils/common.utils'
  import {
    defaultDocumentRestrictionRules,
    documentRestrictionRulesTypes,
    type DocumentRestrictionRules
  } from '../utils/restriction.defaults'
  import { LIMIT_PRESETS, limitOf, stateOf } from '../utils/limitStates'
  import { nodeCounts } from '../stores/restriction.store'

  const TEXT = ['words', 'characters', 'pages', 'sentences', 'paragraph', 'heading']

  const _documentStore = _$_documentEditorsList.getActive()
  const _translationStore = _$_documentEditorsList.getActiveTranslation()

  const _counts = $derived.by((): Record<string, number> => {
    // The text of a document is known by its file, the document by its own ID.
    const ids = [
      $_translationStore?.path,
      $_documentStore?.id,
      $_documentStore?.document?.getMainFilePath?.()
    ]
    const id = ids.find((one) => one && $nodeCounts[one])
    return (id ? $nodeCounts[id] : {}) as unknown as Record<string, number>
  })
  const _rules = $derived({
    ...defaultDocumentRestrictionRules,
    ...$_documentStore?.document?.config?.restrictionRules
  })

  let _preset = $state('')
  let _isMoreOpen = $state(false)

  const _rows = $derived(
    documentRestrictionRulesTypes.map(({ key, label, icon }) => {
      const limit = limitOf(_rules[key])
      const count = _counts[key as string] ?? 0
      return {
        key: key as string,
        label: label ?? '',
        icon,
        count,
        ...limit,
        state: stateOf(limit, count)
      }
    })
  )
  const _groups = $derived([
    TEXT.flatMap((key) => _rows.filter((row) => row.key === key)),
    _rows.filter((row) => !TEXT.includes(row.key))
  ])
  const _active = $derived(_rows.filter((row) => row.state !== 'none'))
  const _isMore = $derived(_isMoreOpen || _groups[1].some((row) => row.state !== 'none'))

  function save(rules: Record<string, unknown>): void {
    const document = $_documentStore?.document
    if (document) saveDocumentRestrictionRules(document, rules as DocumentRestrictionRules)
  }

  function change(key: string, side: 'min' | 'max', text: string): void {
    const value = Math.round(Number(text))
    if (text !== '' && (!Number.isFinite(value) || value < 0)) return
    const limit = limitOf(_rules[key])
    const next = { ...limit, [side]: text === '' ? (side === 'min' ? 0 : null) : value }
    // The other one follows: a least that is over the most can never be right.
    if (next.max !== null && next.min > next.max) {
      if (side === 'min') next.max = next.min
      else next.min = next.max
    }
    save({ ..._rules, [key]: { min: next.min, max: next.max ?? Infinity } })
  }

  function usePreset(): void {
    const preset = LIMIT_PRESETS.find(({ id }) => id === _preset)
    if (!preset) return
    const rules: Record<string, unknown> = {
      ...defaultDocumentRestrictionRules,
      onlyWarn: _rules.onlyWarn
    }
    for (const [key, { min = 0, max = Infinity }] of Object.entries(preset.rules)) {
      rules[key] = { min, max }
    }
    save(rules)
    _preset = ''
  }

  const number = (value: number): string => new Intl.NumberFormat().format(value)
</script>

<div class="pane" data-pane="limits">
  <PaneHead title={$_('Document limits')}>
    <InfoPopover title={$_('Document limits')} maxWidth={320}>
      <p>
        {$_(
          'Set the least and the most that this document may have. The count follows what you write, and the status bar shows the nearest limit.'
        )}
      </p>
      <p>{$_('Limits guide who writes in dynadoc: someone who can edit can also change them.')}</p>
    </InfoPopover>
  </PaneHead>
  {#if !$_documentStore}
    <p class="pane-empty">{$_('Open a document first.')}</p>
  {:else}
    <div class="pane-body">
      <div class="pane-section">
        <select
          class="pane-field"
          aria-label={$_('Ready-made limits')}
          bind:value={_preset}
          onchange={usePreset}
        >
          <option value="">{$_('Ready-made limits…')}</option>
          {#each LIMIT_PRESETS as preset (preset.id)}
            <option value={preset.id}>{$_(preset.label)}</option>
          {/each}
        </select>
      </div>

      <div class="limits pane-section">
        <div class="limit limit-names" aria-hidden="true">
          <span></span><span>{$_('Now')}</span><span>{$_('Least')}</span><span>{$_('Most')}</span>
        </div>
        {#each _isMore ? [..._groups[0], ..._groups[1]] : _groups[0] as row (row.key)}
          <div class="limit" role="group" aria-label={$_(row.label)} data-state={row.state}>
            <span class="limit-name" title={$_(row.label)}>
              {@html row.icon}<span>{$_(row.label)}</span>
            </span>
            <span class="limit-now">{number(row.count)}</span>
            <input
              type="number"
              min="0"
              class="pane-field"
              aria-label={`${$_(row.label)}: ${$_('Least')}`}
              placeholder="–"
              value={row.min || ''}
              onchange={(event) => change(row.key, 'min', event.currentTarget.value)}
            />
            <input
              type="number"
              min="0"
              class="pane-field"
              aria-label={`${$_(row.label)}: ${$_('Most')}`}
              placeholder="–"
              value={row.max ?? ''}
              onchange={(event) => change(row.key, 'max', event.currentTarget.value)}
            />
            {#if row.max}
              <span class="limit-bar">
                <span style:width={`${Math.min(100, (row.count / row.max) * 100)}%`}></span>
              </span>
            {/if}
            {#if row.state === 'over'}
              <small>
                {$_('{count} too many', { values: { count: number(row.count - (row.max ?? 0)) } })}
              </small>
            {:else if row.state === 'under'}
              <small>
                {$_('{count} more needed', { values: { count: number(row.min - row.count) } })}
              </small>
            {/if}
          </div>
        {/each}
        {#if !_isMore}
          <button type="button" class="pane-link" onclick={() => (_isMoreOpen = true)}>
            {$_('Lists, tables, pictures and more…')}
          </button>
        {/if}
      </div>

      <div class="pane-section">
        <span class="pane-label" style="margin-top: 0">{$_('When a limit is reached')}</span>
        <div class="pane-choices" role="group" aria-label={$_('When a limit is reached')}>
          <button
            type="button"
            aria-pressed={!_rules.onlyWarn}
            onclick={() => save({ ..._rules, onlyWarn: false })}
          >
            {$_('Stop typing')}
          </button>
          <button
            type="button"
            aria-pressed={Boolean(_rules.onlyWarn)}
            onclick={() => save({ ..._rules, onlyWarn: true })}
          >
            {$_('Only show it')}
          </button>
        </div>
        {#if _active.length}
          <button
            type="button"
            class="pane-button is-wide"
            style="margin-top: 10px"
            onclick={() => save({ ...defaultDocumentRestrictionRules, onlyWarn: _rules.onlyWarn })}
          >
            {$_('Remove all limits')}
          </button>
        {/if}
      </div>
    </div>
  {/if}
</div>

<style>
  .limit {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto 47px 47px;
    align-items: center;
    gap: 3px 5px;
    padding: 4px 0;
  }
  .limit-names {
    color: var(--inert);
    font-size: 11.5px;
  }
  .limit-names span:nth-child(n + 3) {
    padding-inline-start: 2px;
  }
  .limit-name {
    display: flex;
    align-items: center;
    gap: 5px;
    min-width: 0;
  }
  .limit-name span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .limit-name :global(i) {
    color: var(--inert);
    font-size: 15px;
  }
  .limit-now {
    min-width: 24px;
    font-variant-numeric: tabular-nums;
    text-align: end;
  }
  .limit .pane-field {
    height: 28px;
    padding: 0 6px;
    font-variant-numeric: tabular-nums;
    text-align: end;
    appearance: textfield;
  }
  .limit .pane-field::-webkit-inner-spin-button {
    display: none;
  }
  .limit-bar {
    grid-column: 1 / -1;
    height: 3px;
    overflow: hidden;
    border-radius: 3px;
    background: var(--hover);
  }
  .limit-bar span {
    display: block;
    height: 100%;
    background: var(--accent);
  }
  .limit small {
    grid-column: 1 / -1;
    font-size: 11.5px;
  }
  .limit[data-state='near'] .limit-bar span {
    background: #e0a100;
  }
  .limit[data-state='over'] .limit-bar span {
    background: #d64545;
  }
  .limit:is([data-state='over'], [data-state='under']) :is(.limit-now, small) {
    color: light-dark(#b42318, #ff9b90);
    font-weight: 600;
  }
  .limit[data-state='under'] :is(.limit-now, small) {
    color: light-dark(#8a5a00, #f2c14e);
  }
</style>
