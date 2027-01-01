<!--
  Lists the values that repeat in the documents of a folder, and turns those the
  user accepts into variables. Nothing is written before "Replace".
-->
<script lang="ts">
  import { untrack } from 'svelte'
  import { _ } from 'svelte-i18n'
  import Platform from '../../../../libs/platform'
  import { isCellVarName } from '../utils/sheetVariables.utils'
  import {
    applySuggestions,
    showOccurrence,
    type DocumentOutcome,
    type SuggestionScope
  } from './applySuggestions'
  import { suggestVariableNames, variableNameKey, type VariableCandidate } from './findCandidates'
  import { MAX_DOCUMENTS } from './readFolder'
  import { scanFolder, type ScanResult } from './scanFolder'
  import { _$_variableSuggestions } from './suggestions.store'

  type Row = {
    candidate: VariableCandidate
    accepted: boolean
    name: string
    scope: SuggestionScope
    expanded: boolean
  }

  // App.svelte keeps this many editors alive; the others lose their undo history.
  const LIVE_EDITORS = 10

  const isDesktop = Platform.getPlatform() === Platform.SUPPORTED_PLATFORMS.desktop
  const KIND_LABELS: Partial<Record<VariableCandidate['kind'], string>> = {
    email: 'E-mail',
    iban: 'IBAN',
    date: 'Date',
    amount: 'Amount',
    phone: 'Phone number',
    company: 'Company',
    address: 'Address'
  }
  const PROBLEM_LABELS = {
    unavailable: 'Could not be opened',
    'read-only': 'Read-only, not changed',
    suggesting: 'In Suggesting mode, not changed'
  }

  let folder = $state('')
  let phase = $state<'scan' | 'review' | 'apply' | 'done' | 'error'>('scan')
  let recursive = $state(true)
  let minDocuments = $state(2)
  let progress = $state({ done: 0, total: 0 })
  let scan = $state.raw<ScanResult | null>(null)
  let rows = $state<Row[]>([])
  let outcomes = $state.raw<DocumentOutcome[]>([])
  // The list steps aside while an occurrence is looked at in its document.
  let aside = $state(false)
  let occurrenceMissing = $state(false)
  let controller: AbortController | null = null
  let dialog = $state<HTMLElement | null>(null)

  const shown = $derived(
    rows.filter(({ candidate }) => candidate.documents.length >= (minDocuments || 2))
  )
  const accepted = $derived(shown.filter((row) => row.accepted))
  const targets = $derived(
    new Set(accepted.flatMap(({ candidate }) => candidate.documents.map(({ id }) => id)))
  )
  const replaced = $derived(outcomes.reduce((sum, outcome) => sum + outcome.replaced, 0))
  const skipped = $derived(outcomes.reduce((sum, outcome) => sum + outcome.skipped, 0))
  const changedDocuments = $derived(outcomes.filter((outcome) => outcome.replaced).length)

  $effect(() => {
    const request = $_$_variableSuggestions
    if (!request.open) return
    // Only a new request starts over, not a change of the options.
    untrack(() => {
      folder = request.folder
      aside = false
      void startScan()
    })
    return () => controller?.abort()
  })

  $effect(() => {
    if (!aside) dialog?.focus()
  })

  async function startScan(): Promise<void> {
    controller?.abort()
    const current = new AbortController()
    controller = current
    phase = 'scan'
    progress = { done: 0, total: 0 }
    rows = []
    try {
      const result = await scanFolder(folder, {
        recursive,
        signal: current.signal,
        onProgress: (done, total) => {
          if (controller === current) progress = { done, total }
        }
      })
      if (controller !== current) return
      scan = result
      const names = suggestVariableNames(
        result.candidates.map(({ text }) => text),
        result.takenNames
      )
      // In several documents: one variable for all, so one edit changes them all.
      rows = result.candidates.map((candidate, index) => ({
        candidate,
        accepted: false,
        name: names[index],
        scope: 'desktop',
        expanded: false
      }))
      phase = 'review'
    } catch (error) {
      if (controller !== current || current.signal.aborted) return
      console.error('[variable suggestions] scan failed', error)
      phase = 'error'
    }
  }

  function close(): void {
    // Documents already changed stay changed: let the current one end.
    controller?.abort()
    if (phase !== 'apply') _$_variableSuggestions.set({ open: false, folder: '' })
  }

  async function chooseFolder(): Promise<void> {
    const chosen = await window.api.openDialogDirectory()
    const path = Array.isArray(chosen) ? chosen[0] : chosen
    if (!path) return
    folder = path
    await startScan()
  }

  function nameError(row: Row): string {
    const key = variableNameKey(row.name)
    if (!key) return $_('Please enter a variable name.')
    if (!isCellVarName(row.name.trim())) {
      return $_('Use letters, digits and _, not starting with a digit.')
    }
    if (key === variableNameKey(row.candidate.text)) {
      return $_('The name cannot be the value itself.')
    }
    const isDouble = accepted.some((other) => other !== row && variableNameKey(other.name) === key)
    if (isDouble || scan?.takenNames.has(key)) {
      return $_('Variable "{name}" already exists.', { values: { name: row.name.trim() } })
    }
    return ''
  }

  const canApply = $derived(accepted.length > 0 && !accepted.some((row) => nameError(row)))

  async function apply(): Promise<void> {
    const current = new AbortController()
    controller = current
    phase = 'apply'
    outcomes = await applySuggestions(
      accepted.map(({ candidate, name, scope }) => ({
        text: candidate.text,
        name: name.trim(),
        scope,
        paths: candidate.documents.map(({ id }) => id)
      })),
      {
        signal: current.signal,
        onProgress: (done, total) => (progress = { done, total })
      }
    )
    phase = 'done'
  }

  async function show(path: string, text: string, index: number): Promise<void> {
    aside = true
    occurrenceMissing = false
    occurrenceMissing = !(await showOccurrence(path, text, index).catch(() => false))
  }

  function onKeydown(event: KeyboardEvent): void {
    if (event.key !== 'Escape') return
    event.preventDefault()
    event.stopPropagation()
    close()
  }

  const documentName = (path: string): string => scan?.documents.get(path) || path
</script>

{#if $_$_variableSuggestions.open && aside}
  <div class="aside" role="status">
    <span>
      {occurrenceMissing
        ? $_('This occurrence is no longer in the document.')
        : $_('Variable suggestions')}
    </span>
    <button type="button" class="button primary" onclick={() => (aside = false)}>
      {$_('Back to the list')}
    </button>
  </div>
{:else if $_$_variableSuggestions.open}
  <div class="backdrop">
    <div
      class="card"
      role="dialog"
      aria-modal="true"
      aria-label={$_('Variable suggestions')}
      tabindex="-1"
      bind:this={dialog}
      onkeydown={onKeydown}
    >
      <header>
        <div class="min-w-0">
          <h3>{$_('Variable suggestions')}</h3>
          <p class="muted truncate" title={folder}>{folder}</p>
        </div>
        {#if phase !== 'apply'}
          <button type="button" class="icon" aria-label={$_('Close')} onclick={close}>
            <i class="ph-bold ph-x" aria-hidden="true"></i>
          </button>
        {/if}
      </header>

      {#if phase === 'scan' || phase === 'apply'}
        <div class="body center" role="status">
          <p>
            {phase === 'scan'
              ? $_('Reading documents: {done} of {total}', { values: progress })
              : $_('Replacing: document {done} of {total}', {
                  values: { done: progress.done + 1, total: progress.total }
                })}
          </p>
          <progress
            class="progress progress-primary"
            value={progress.done}
            max={progress.total || 1}
          ></progress>
        </div>
      {:else if phase === 'error'}
        <div class="body center" role="alert">
          <p>{$_('This folder could not be read.')}</p>
          {#if isDesktop}
            <button type="button" class="button" onclick={chooseFolder}>
              {$_('Choose a folder…')}
            </button>
          {/if}
        </div>
      {:else if phase === 'review' && scan}
        <div class="options">
          <label>
            <input type="checkbox" bind:checked={recursive} onchange={startScan} />
            {$_('Include subfolders')}
          </label>
          <label>
            {$_('In at least')}
            <input class="field number" type="number" min="2" bind:value={minDocuments} />
            {$_('documents')}
          </label>
          <span class="muted">
            {$_('{count} documents read', { values: { count: scan.documents.size } })}
          </span>
        </div>
        {#if scan.truncated}
          <p class="note">
            {$_('Only the first {max} documents were read.', { values: { max: MAX_DOCUMENTS } })}
          </p>
        {/if}
        {#if scan.unread}
          <p class="note">
            {$_(
              '{count} documents or folders could not be read (protected, too large or not allowed).',
              {
                values: { count: scan.unread }
              }
            )}
          </p>
        {/if}
        <div class="body">
          {#each shown as row (row.candidate.text)}
            {@const { candidate } = row}
            {@const error = row.accepted ? nameError(row) : ''}
            <div class="row" data-testid="variable-suggestion">
              <input
                type="checkbox"
                aria-label={candidate.text}
                checked={row.accepted}
                onchange={(event) => (row.accepted = event.currentTarget.checked)}
              />
              <div class="value">
                <span class="text" dir="auto">{candidate.text}</span>
                <button
                  type="button"
                  class="counts"
                  aria-expanded={row.expanded}
                  onclick={() => (row.expanded = !row.expanded)}
                >
                  <i
                    class="ph-bold {row.expanded ? 'ph-caret-down' : 'ph-caret-right'}"
                    aria-hidden="true"
                  ></i>
                  {$_('{count} times in {documents} documents', {
                    values: { count: candidate.count, documents: candidate.documents.length }
                  })}
                  {#if candidate.skipped}
                    · {$_('{count} with mixed formatting, left as text', {
                      values: { count: candidate.skipped }
                    })}
                  {/if}
                  {#if KIND_LABELS[candidate.kind]}
                    · {$_(KIND_LABELS[candidate.kind]!)}
                  {/if}
                </button>
              </div>
              {#if row.accepted}
                <input
                  class="field"
                  type="text"
                  aria-label={$_('Variable Name')}
                  aria-invalid={Boolean(error)}
                  bind:value={row.name}
                />
                <select class="field" aria-label={$_('Scope')} bind:value={row.scope}>
                  <option value="desktop">{$_('All my files')}</option>
                  <option value="package">{$_('Each document')}</option>
                </select>
              {/if}
              {#if error}<p class="error" role="alert">{error}</p>{/if}
              {#if row.expanded}
                <ul>
                  {#each candidate.documents as document (document.id)}
                    <li>
                      <span class="name" title={document.id}>
                        {documentName(document.id)} ({document.count})
                      </span>
                      {#each document.excerpts as excerpt, index (index)}
                        <button
                          type="button"
                          class="excerpt"
                          title={$_('Show in the document')}
                          onclick={() => show(document.id, candidate.text, index)}
                        >
                          {excerpt.before}<mark>{candidate.text}</mark>{excerpt.after}
                        </button>
                      {/each}
                    </li>
                  {/each}
                </ul>
              {/if}
            </div>
          {:else}
            <p class="center muted">
              {$_('No value repeats in {count} documents or more.', {
                values: { count: minDocuments || 2 }
              })}
            </p>
          {/each}
        </div>
        {#if accepted.length}
          <p class="note">
            {$_(
              '{count} documents will open in tabs. Each one can be undone there with one undo.',
              {
                values: { count: targets.size }
              }
            )}
            {#if targets.size > LIVE_EDITORS}
              {$_('Only the last {max} keep their undo history.', {
                values: { max: LIVE_EDITORS }
              })}
            {/if}
            {#if accepted.some((row) => row.scope === 'desktop')}
              {$_('A variable in “All my files” is shared: editing it updates every document.')}
            {/if}
          </p>
        {/if}
      {:else if phase === 'done'}
        <div class="body">
          <p class="summary" role="status">
            {$_('{replaced} replacements in {documents} documents, {skipped} skipped', {
              values: { replaced, documents: changedDocuments, skipped }
            })}
          </p>
          <ul>
            {#each outcomes as outcome (outcome.path)}
              <li data-testid="variable-suggestion-outcome">
                <span class="name" title={outcome.path}>{documentName(outcome.path)}</span>
                <span class="muted">
                  {outcome.problem
                    ? $_(PROBLEM_LABELS[outcome.problem])
                    : $_('{replaced} replaced, {skipped} skipped', {
                        values: { replaced: outcome.replaced, skipped: outcome.skipped }
                      })}
                </span>
              </li>
            {/each}
          </ul>
        </div>
      {/if}

      <footer>
        <button type="button" class="button" onclick={close}>
          {phase === 'done' ? $_('Close') : phase === 'apply' ? $_('Stop') : $_('Cancel')}
        </button>
        {#if phase === 'review'}
          <button type="button" class="button primary" disabled={!canApply} onclick={apply}>
            {$_('Replace with variables')}
          </button>
        {/if}
      </footer>
    </div>
  </div>
{/if}

<style>
  .backdrop {
    position: fixed;
    inset: 0;
    z-index: 1180;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 1rem;
    background: rgb(0 0 0 / 0.6);
  }
  .card,
  .aside {
    color: var(--theme-text-1);
    background: var(--theme-surface-1);
    border: 1px solid var(--theme-border-subtle);
    box-shadow: var(--theme-popover-shadow);
    font-size: 12px;
  }
  .card {
    display: flex;
    flex-direction: column;
    width: 100%;
    max-width: 760px;
    max-height: 85vh;
    border-radius: 0.75rem;
    outline: none;
  }
  .aside {
    position: fixed;
    inset-inline: 0;
    bottom: 3rem;
    z-index: 1180;
    display: flex;
    align-items: center;
    gap: 0.75rem;
    width: fit-content;
    margin-inline: auto;
    padding: 0.5rem 0.75rem;
    border-radius: 0.5rem;
  }
  header,
  footer,
  .options {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    padding: 0.75rem 1.25rem;
  }
  header {
    justify-content: space-between;
  }
  footer {
    justify-content: flex-end;
    border-top: 1px solid var(--theme-border-subtle);
  }
  .options {
    flex-wrap: wrap;
    padding-block: 0 0.5rem;
  }
  .options label {
    display: flex;
    align-items: center;
    gap: 0.4rem;
  }
  h3 {
    font-size: 1.1rem;
    font-weight: 600;
  }
  .muted,
  .counts {
    color: color-mix(in srgb, var(--theme-text-1) 72%, transparent);
  }
  .note {
    margin: 0;
    padding: 0.35rem 1.25rem;
  }
  .body {
    flex: 1;
    min-height: 8rem;
    overflow-y: auto;
    padding: 0.25rem 1.25rem 0.75rem;
  }
  .center {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 0.75rem;
    padding-block: 1.5rem;
  }
  .row {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) 11rem 8rem;
    align-items: center;
    gap: 0.25rem 0.75rem;
    padding: 0.5rem 0;
    border-bottom: 1px solid var(--theme-border-subtle);
  }
  .row > ul,
  .row > .error {
    grid-column: 2 / -1;
  }
  .text {
    display: block;
    font-weight: 600;
    overflow-wrap: anywhere;
  }
  .counts {
    text-align: start;
  }
  .error {
    margin: 0;
    color: color-mix(in srgb, var(--color-error) 65%, var(--theme-text-1));
  }
  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li {
    padding: 0.25rem 0;
  }
  .name {
    font-weight: 600;
  }
  .excerpt {
    display: block;
    width: 100%;
    padding: 0.15rem 0.35rem;
    overflow: hidden;
    border-radius: 0.25rem;
    text-align: start;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .excerpt:hover {
    background: color-mix(in srgb, var(--theme-text-1) 8%, transparent);
  }
  .summary {
    margin: 0.5rem 0;
    font-weight: 600;
  }
  .field {
    min-width: 0;
    padding: 0.25rem 0.5rem;
    color: inherit;
    background: transparent;
    border: 1px solid color-mix(in srgb, var(--theme-text-1) 30%, transparent);
    border-radius: 0.375rem;
  }
  .field option {
    color: var(--theme-text-1);
    background: var(--theme-surface-1);
  }
  .number {
    width: 4rem;
  }
  .button {
    padding: 0.5rem 1rem;
    border: 1px solid color-mix(in srgb, var(--theme-text-1) 30%, transparent);
    border-radius: 0.5rem;
    font-weight: 600;
  }
  .primary {
    color: var(--color-primary-content);
    background: var(--color-primary);
    border-color: transparent;
  }
  .button:disabled {
    cursor: not-allowed;
    opacity: 0.5;
  }
  @media (max-width: 640px) {
    .row {
      grid-template-columns: auto minmax(0, 1fr);
    }
    .row > .field {
      grid-column: 2;
    }
  }
</style>
