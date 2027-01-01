<!-- The documents of a folder of the computer, to open the ones that are wanted. -->
<script lang="ts">
  import { onDestroy } from 'svelte'
  import { _ } from 'svelte-i18n'
  import EditorCommonUtils from '../../../../utils/common.utils'
  import { documentsIn, type FolderFile } from '../../../../services/file/fileActions'
  import { baseName, kindOf, type DocumentKind } from '../../../../services/file/recentDocuments'
  import { KIND_LOOK } from '../kinds'

  let { run }: { run: (action: () => unknown) => void } = $props()

  let root = $state('')
  let files = $state.raw<FolderFile[]>([])
  let isCut = $state(false)
  let isReading = $state(false)
  let query = $state('')
  let chosen = $state<string[]>([])
  let turn = 0

  onDestroy(() => {
    turn += 1
  })

  const shown = $derived.by(() => {
    const text = query.trim().toLocaleLowerCase()
    return text
      ? files.filter((file) => file.path.slice(root.length).toLocaleLowerCase().includes(text))
      : files
  })

  async function choose(): Promise<void> {
    const folder = await window.api.openDialogDirectory()
    if (!folder) return
    turn += 1
    const mine = turn
    root = folder
    files = []
    chosen = []
    query = ''
    isReading = true
    const found = await documentsIn(folder, () => mine === turn)
    if (mine !== turn) return
    files = found.files
    isCut = found.isCut
    isReading = false
  }

  const look = (path: string): (typeof KIND_LOOK)[DocumentKind] =>
    KIND_LOOK[kindOf({ id: path, name: '', path })]

  function openChosen(): void {
    const paths = [...chosen]
    run(async () => {
      for (const path of paths) {
        await EditorCommonUtils.openDocumentFromInput(path, { parentPath: null })
      }
    })
  }
</script>

<div class="top">
  <button type="button" class="choose" onclick={choose}>
    <i class="ph-light ph-folder-open" aria-hidden="true"></i>
    {$_(root ? 'Choose another folder' : 'Choose a folder')}
  </button>
  {#if root}<span class="root" title={root}>{root}</span>{/if}
</div>

{#if isReading}
  <p class="note" role="status">{$_('Looking for documents…')}</p>
{:else if root && !files.length}
  <p class="note">{$_('No document was found in this folder.')}</p>
{:else if files.length}
  <input
    class="filter"
    type="search"
    bind:value={query}
    placeholder={$_('Search in this folder')}
    aria-label={$_('Search in this folder')}
  />
  <div class="list">
    {#each shown as file (file.path)}
      {@const kind = look(file.path)}
      <label>
        <input type="checkbox" value={file.path} bind:group={chosen} />
        <i class="ph-light ph-{kind.icon}" style:color={kind.tile} aria-hidden="true"></i>
        <span class="name">{baseName(file.path)}</span>
        <span class="folder">{file.folder.slice(root.length).replace(/^[\\/]/, '')}</span>
      </label>
    {/each}
  </div>
  {#if isCut}
    <p class="note">
      {$_('Only the first {count} documents are listed.', { values: { count: files.length } })}
    </p>
  {/if}
  <div class="bottom">
    <button type="button" class="go" disabled={!chosen.length} onclick={openChosen}>
      {$_('Open the chosen documents')}{chosen.length ? ` (${chosen.length})` : ''}
    </button>
  </div>
{:else}
  <p class="note">
    {$_('Choose a folder to see its documents and open the ones you want.')}
  </p>
{/if}

<style>
  .top {
    display: flex;
    align-items: center;
    gap: 12px;
    margin-bottom: 14px;
  }
  .choose,
  .go {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: 8px;
    height: 34px;
    padding: 0 14px;
    border: 1px solid var(--line);
    border-radius: 8px;
    color: var(--text);
    font-size: 13px;
  }
  .choose:hover {
    background: var(--hover);
  }
  .go {
    border-color: var(--accent);
    background: var(--accent);
    color: var(--accent-on);
    font-weight: 600;
  }
  .go:disabled {
    opacity: 0.45;
  }
  .root,
  .name,
  .folder {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .root,
  .folder,
  .note {
    color: var(--muted);
    font-size: 12px;
  }
  .filter {
    width: 100%;
    height: 34px;
    margin-bottom: 8px;
    padding: 0 12px;
    border: 1px solid var(--line);
    border-radius: 8px;
    background: var(--field, var(--panel));
    color: var(--text);
    font-size: 13px;
    outline: none;
  }
  .filter:focus {
    border-color: var(--accent);
  }
  label {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
    padding: 7px 8px;
    border-radius: 7px;
    font-size: 13px;
  }
  label:hover {
    background: var(--hover);
  }
  label input {
    accent-color: var(--accent);
  }
  label i {
    font-size: 17px;
  }
  .name {
    flex: 1;
    color: var(--text);
  }
  .folder {
    max-width: 45%;
  }
  .bottom {
    position: sticky;
    bottom: -20px;
    padding: 12px 0 20px;
    background: var(--panel);
  }
</style>
