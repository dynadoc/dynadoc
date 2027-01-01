<!-- The documents opened lately, by day; the pinned ones first. -->
<script lang="ts">
  import { _, locale } from 'svelte-i18n'
  import { authStore } from '../../../../stores/auth.store'
  import { _$_pinnedRecentDocuments, _$_recentDocuments } from '../../../../stores/common.store'
  import { _$_documentEditorsList } from '../../../../stores/editor.store'
  import { DocumentModel } from '../../../../models/Document'
  import { openRecent } from '../../../../services/file/fileActions'
  import {
    groupRecent,
    searchRecent,
    toRow,
    type RecentRow
  } from '../../../../services/file/recentDocuments'
  import { formatDate, KIND_LOOK } from '../kinds'

  let {
    cacheDir,
    isDesktop,
    run
  }: { cacheDir: string; isDesktop: boolean; run: (action: () => unknown) => void } = $props()

  let query = $state('')
  let deadlines = $state<Record<string, number>>({})

  const TITLES = {
    pinned: 'Pinned',
    today: 'Today',
    yesterday: 'Yesterday',
    week: 'Last 7 days',
    older: 'Older'
  }

  const rows = $derived.by(() => {
    const org = $authStore?.activeOrg || ''
    const pins = new Set($_$_pinnedRecentDocuments || [])
    return ($_$_recentDocuments || [])
      .filter((entry) => entry?.path && (!entry.accountOrg || entry.accountOrg === org))
      .map((entry) => toRow(entry, { cacheDir, isDesktop, pinned: pins.has(entry.id) }))
  })
  const groups = $derived(groupRecent(searchRecent(rows, query)))
  const openIds = $derived(
    new Set(
      ($_$_documentEditorsList || []).flatMap((editor) => [editor.uuid, editor.document?.uuid])
    )
  )

  // Documents that expire say so.
  $effect(() => {
    const entries = rows.map(({ entry }) => entry)
    let isCurrent = true
    void Promise.all(
      entries.map(async (entry) => {
        const status = await DocumentModel.getEphemeralStatusForPath(
          (isDesktop && entry.dirPath) || entry.path
        ).catch(() => null)
        return status?.deadlineAt ? ([entry.id, Date.parse(status.deadlineAt)] as const) : null
      })
    ).then((found) => {
      if (isCurrent) deadlines = Object.fromEntries(found.filter((item) => !!item))
    })
    return () => {
      isCurrent = false
    }
  })

  function expiry(id: string): string {
    const left = deadlines[id] - Date.now()
    if (!Number.isFinite(left)) return ''
    if (left <= 0) return $_('Expired')
    const format = new Intl.RelativeTimeFormat($locale || undefined, { numeric: 'always' })
    const hours = left / 3_600_000
    const when =
      hours >= 24
        ? format.format(Math.round(hours / 24), 'day')
        : hours >= 1
          ? format.format(Math.round(hours), 'hour')
          : format.format(Math.max(1, Math.round(hours * 60)), 'minute')
    return $_('Expires {when}', { values: { when } })
  }

  function open({ entry }: RecentRow): void {
    run(() => openRecent(entry))
  }

  function togglePin({ entry }: RecentRow): void {
    _$_pinnedRecentDocuments.update((list) => {
      const pins = Array.isArray(list) ? list : []
      return pins.includes(entry.id) ? pins.filter((id) => id !== entry.id) : [entry.id, ...pins]
    })
  }

  // Only the list forgets it: the file and its tab stay.
  function forget({ entry }: RecentRow): void {
    _$_pinnedRecentDocuments.update((list) => (list || []).filter((id) => id !== entry.id))
    _$_recentDocuments.update((list) => (list || []).filter((item) => item.id !== entry.id))
  }

  const placeOf = (row: RecentRow): string =>
    row.folder || $_(row.place === 'cloud' ? 'In your drive' : 'Not saved yet')
</script>

{#if rows.length}
  <label class="search">
    <i class="ph-light ph-magnifying-glass" aria-hidden="true"></i>
    <input
      type="search"
      bind:value={query}
      placeholder={$_('Search by name or folder')}
      aria-label={$_('Search by name or folder')}
    />
  </label>
{/if}

{#each groups as group (group.id)}
  <section>
    <h3>{$_(TITLES[group.id])}</h3>
    {#each group.rows as row (row.entry.id)}
      {@const look = KIND_LOOK[row.kind]}
      {@const ends = expiry(row.entry.id)}
      <div class="row">
        <button type="button" class="open" title={row.folder || row.name} onclick={() => open(row)}>
          <span class="tile" style:color={look.tile} style:background={look.tint}>
            <i class="ph-light ph-{look.icon}" aria-hidden="true"></i>
          </span>
          <span class="words">
            <span class="name">
              <span class="cut">{row.name}</span>
              {#if openIds.has(row.entry.id)}<span class="mark">{$_('Open now')}</span>{/if}
              {#if ends}<span class="mark late">{ends}</span>{/if}
            </span>
            <span class="place cut">{placeOf(row)}</span>
          </span>
          <span class="when">{formatDate(row.when, $locale || undefined)}</span>
        </button>
        {#if isDesktop && row.folder}
          <button
            type="button"
            class="tool"
            title={$_('Show in folder')}
            aria-label={$_('Show in folder')}
            onclick={() => window.api.openFile(row.folder)}
          >
            <i class="ph-light ph-folder-open"></i>
          </button>
        {/if}
        <button
          type="button"
          class="tool"
          class:on={row.pinned}
          aria-pressed={row.pinned}
          title={$_(row.pinned ? 'Unpin' : 'Pin')}
          aria-label={$_(row.pinned ? 'Unpin' : 'Pin')}
          onclick={() => togglePin(row)}
        >
          <i class="{row.pinned ? 'ph-fill' : 'ph-light'} ph-push-pin"></i>
        </button>
        <button
          type="button"
          class="tool"
          title={$_('Remove from the list')}
          aria-label={$_('Remove from the list')}
          onclick={() => forget(row)}
        >
          <i class="ph-light ph-x"></i>
        </button>
      </div>
    {/each}
  </section>
{:else}
  <p class="empty">
    <i class="ph-light ph-clock-counter-clockwise" aria-hidden="true"></i>
    {$_(query ? 'No document matches your search.' : 'The documents you open will be listed here.')}
  </p>
{/each}

<style>
  .search {
    position: sticky;
    top: 0;
    z-index: 1;
    display: flex;
    align-items: center;
    gap: 8px;
    height: 36px;
    margin-bottom: 14px;
    padding: 0 12px;
    border: 1px solid var(--line);
    border-radius: 9px;
    background: var(--field, var(--panel));
    color: var(--muted);
  }
  .search:focus-within {
    border-color: var(--accent);
  }
  input {
    flex: 1;
    min-width: 0;
    padding: 0;
    border: 0;
    background: none;
    color: var(--text);
    font-size: 13px;
    outline: none;
  }
  h3 {
    margin: 0 0 4px;
    color: var(--muted);
    font-size: 11.5px;
    font-weight: 600;
  }
  section {
    margin-bottom: 16px;
  }
  .row {
    display: flex;
    align-items: center;
    gap: 2px;
    padding-right: 6px;
    border-radius: 9px;
  }
  .row:hover,
  .row:focus-within {
    background: var(--hover);
  }
  .open {
    display: flex;
    flex: 1;
    align-items: center;
    gap: 12px;
    min-width: 0;
    padding: 7px 8px;
    text-align: left;
  }
  .tile {
    display: grid;
    place-items: center;
    flex: none;
    width: 34px;
    height: 34px;
    border-radius: 8px;
    font-size: 18px;
  }
  .words {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-width: 0;
  }
  .name {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    color: var(--text);
    font-size: 13px;
    font-weight: 500;
  }
  .cut {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .place,
  .when {
    color: var(--muted);
    font-size: 11.5px;
  }
  .when {
    flex: none;
  }
  .mark {
    flex: none;
    padding: 1px 7px;
    border-radius: 99px;
    background: var(--accent-soft);
    color: var(--accent-text);
    font-size: 10.5px;
  }
  .mark.late {
    background: var(--brand-tint-presentation);
    color: var(--brand-tile-presentation);
  }
  .tool {
    display: grid;
    place-items: center;
    flex: none;
    width: 30px;
    height: 30px;
    border-radius: 7px;
    color: var(--muted);
    font-size: 15px;
    opacity: 0;
  }
  .row:hover .tool,
  .row:focus-within .tool,
  .tool.on,
  :global(html[data-touch]) .tool {
    opacity: 1;
  }
  .tool:hover,
  .tool.on {
    color: var(--accent-text);
  }
  .tool:hover {
    background: var(--panel);
  }
  .empty {
    display: grid;
    justify-items: center;
    gap: 10px;
    padding: 70px 20px;
    color: var(--muted);
    font-size: 13px;
    text-align: center;
  }
  .empty i {
    font-size: 30px;
  }
  :global(html[data-device='phone']) .when {
    display: none;
  }
  :global(html[data-touch]) .open {
    min-height: 52px;
  }
  :global(html[data-touch]) .tool {
    width: 40px;
    height: 40px;
  }
  :global(html[data-touch]) input {
    font-size: 16px;
  }
</style>
