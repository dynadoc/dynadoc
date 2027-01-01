<!-- Makes a file or a folder in the document, or gives one another name. -->
<script lang="ts">
  import { onMount, untrack } from 'svelte'
  import { _ } from 'svelte-i18n'
  import toast from 'svelte-hot-french-toast'
  import { openChild, relocate } from '../../../services/document/documentFileMenu'
  import {
    extensionOf,
    freeName,
    isInside,
    isSidecar,
    nameProblem,
    renamed,
    shownName,
    withoutExtension
  } from '../../../services/document/documentFiles'
  import {
    CODE_EXTENSIONS,
    createDocumentFile,
    createDocumentFolder,
    FILE_KINDS,
    fileNameFor,
    listDocument,
    namesIn,
    type FileKind
  } from '../../../services/document/newFile'
  import {
    _$_documentFileDialog,
    _$_documentFilesDialog,
    documentFilesChanged,
    type DocumentFileRequest
  } from '../../../stores/documentFiles.store'
  import { nodeApi } from '../../../utils/shims/node'
  import FilesDialog from './FilesDialog.svelte'

  let { request }: { request: DocumentFileRequest } = $props()

  const { root, name: documentName, mode, item } = untrack(() => request)
  const isPage = Boolean(item) && !item!.isFolder && extensionOf(item!.name) === '.html'
  const FOLDER: FileKind = {
    id: 'folder',
    label: 'Folder',
    name: 'New folder',
    icon: 'ph-folder',
    color: 'var(--accent-text)',
    extension: ''
  }

  let kind = $state.raw(mode === 'folder' ? FOLDER : FILE_KINDS[0])
  let extension = $state(CODE_EXTENSIONS[0])
  let folder = $state(
    untrack(() => request.folder) || (item ? nodeApi.path.dirname(item.path) : root)
  )
  let folders = $state.raw<{ path: string; label: string }[]>([])
  let siblings = $state.raw<string[]>([])
  let name = $state(item ? (isPage ? withoutExtension(item.name) : item.name) : '')
  /** Until something is typed, the name follows the kind and the folder. */
  let isTyped = $state(Boolean(item))
  let isBusy = $state(false)
  let input = $state<HTMLInputElement>()

  const _isFolder = $derived(item ? item.isFolder : kind.id === 'folder')
  const _extension = $derived(kind.id === 'code' ? extension : kind.extension)
  const _fileName = $derived.by(() => {
    if (item) return name.trim() && renamed(name, item.name, item.isFolder)
    return _isFolder ? name.trim() : fileNameFor(name, kind, _extension)
  })
  const _problem = $derived.by(() => {
    const isHere = item && nodeApi.path.dirname(item.path) === folder
    const problem = nameProblem(_fileName, { siblings, current: isHere ? item.name : '' })
    if (problem) return problem
    // The app keeps the settings of a page beside it, under names like these.
    return isSidecar(_fileName, siblings) ? 'This name is reserved. Choose another one.' : ''
  })
  const _path = $derived(
    [
      documentName,
      ...(folder === root ? [] : folder.slice(root.length + 1).split(/[\\/]/)),
      _isFolder ? _fileName : shownName(_fileName)
    ].join(' › ')
  )
  const _isSame = $derived(Boolean(item) && nodeApi.path.join(folder, _fileName) === item!.path)
  const _title = $derived(
    item ? $_('Rename or move') : _isFolder ? $_('New folder') : $_('New file in this document')
  )

  const close = (): void => _$_documentFileDialog.set(null)

  $effect(() => {
    let isStale = false
    void namesIn(folder).then((names) => {
      if (!isStale) siblings = names
    })
    return () => (isStale = true)
  })

  $effect(() => {
    if (isTyped) return
    const proposed = freeName($_(kind.name) + _extension, siblings)
    name = _extension ? proposed.slice(0, -_extension.length) : proposed
    queueMicrotask(() => input?.select())
  })

  onMount(() => {
    input?.focus()
    if (item) {
      input?.setSelectionRange(0, item.isFolder ? name.length : withoutExtension(name).length)
    }
    void listDocument(root).then((files) => {
      folders = files
        // A folder cannot go into itself.
        .filter((file) => file.isFolder && !file.isTechnical && !isInside(item?.path, file.path))
        .map((file) => ({
          path: file.path,
          label: [...(file.folder ? file.folder.split('/') : []), file.name].join(' › ')
        }))
    })
  })

  function pick(next: FileKind): void {
    kind = next
    input?.focus()
  }

  async function submit(event: Event): Promise<void> {
    event.preventDefault()
    if (isBusy) return
    if (_isSame) return close()
    if (_problem) return input?.focus()
    isBusy = true
    const made = _fileName
    try {
      if (item) {
        await relocate({ ...item }, nodeApi.path.join(folder, made))
        documentFilesChanged(folder)
        close()
        return
      }
      // Another window or program may have made it meanwhile.
      siblings = await namesIn(folder)
      if (nameProblem(made, { siblings })) return
      if (_isFolder) {
        await createDocumentFolder(folder, made)
        documentFilesChanged(nodeApi.path.join(folder, made))
        close()
        toast.success($_('Folder "{name}" created.', { values: { name: made } }))
        return
      }
      const path = await createDocumentFile(folder, made, kind)
      documentFilesChanged(folder)
      close()
      // The list of files would hide the new one.
      _$_documentFilesDialog.set(null)
      await openChild(path)
    } catch (error) {
      console.error('The file could not be written', error)
      toast.error($_(item ? 'Rename failed' : 'This could not be created. Try again.'))
    } finally {
      isBusy = false
    }
  }

  /** Arrows go from one kind to the next. */
  function onTilesKeydown(event: KeyboardEvent): void {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key]
    if (!step) return
    event.preventDefault()
    const kinds = [...FILE_KINDS, FOLDER]
    kind = kinds.at((kinds.indexOf(kind) + step) % kinds.length)!
    ;(event.currentTarget as HTMLElement).querySelectorAll('button')[kinds.indexOf(kind)]?.focus()
  }
</script>

<FilesDialog title={_title} subtitle={item ? '' : documentName} onClose={close}>
  <form id="document-file-form" onsubmit={submit} novalidate>
    {#if !item}
      <div
        class="df-kinds"
        role="radiogroup"
        aria-label={$_('Type')}
        tabindex="-1"
        onkeydown={onTilesKeydown}
      >
        {#each [...FILE_KINDS, FOLDER] as one (one.id)}
          <button
            type="button"
            role="radio"
            aria-checked={kind === one}
            tabindex={kind === one ? 0 : -1}
            data-kind={one.id}
            onclick={() => pick(one)}
          >
            <i aria-hidden="true" class="ph-light {one.icon}" style:color={one.color}></i>
            <span>{$_(one.label)}</span>
          </button>
        {/each}
      </div>
    {/if}

    <label for="document-file-name">{$_('Name')}</label>
    <div class="df-name" class:is-wrong={_problem && isTyped}>
      <input
        bind:this={input}
        id="document-file-name"
        type="text"
        autocomplete="off"
        autocapitalize="off"
        spellcheck="false"
        enterkeyhint="done"
        aria-invalid={Boolean(_problem && isTyped)}
        aria-describedby="document-file-help"
        bind:value={name}
        oninput={() => (isTyped = true)}
      />
      {#if !item && kind.id === 'code'}
        <select aria-label={$_('Type')} bind:value={extension}>
          {#each CODE_EXTENSIONS as one (one)}<option>{one}</option>{/each}
        </select>
      {:else if !item && !_isFolder && !kind.contentType && _fileName.endsWith(_extension)}
        <span>{name.trim().toLowerCase().endsWith(_extension) ? '' : _extension}</span>
      {/if}
    </div>

    {#if folders.length}
      <label for="document-file-folder">{$_('Folder')}</label>
      <select id="document-file-folder" class="df-folder" bind:value={folder}>
        <option value={root}>{documentName}</option>
        {#each folders as one (one.path)}
          <option value={one.path}>{documentName} › {one.label}</option>
        {/each}
      </select>
    {/if}

    <p id="document-file-help" class:is-wrong={_problem && isTyped} aria-live="polite">
      {#if _problem && isTyped}{$_(
          _problem
        )}{:else if _fileName && isInside(root, folder)}{_path}{/if}
    </p>
  </form>

  {#snippet footer()}
    <button type="button" onclick={close}>{$_('Cancel')}</button>
    <button
      type="submit"
      form="document-file-form"
      class="is-main"
      disabled={isBusy || Boolean(_problem)}
    >
      {item ? $_('OK') : $_('Create')}
    </button>
  {/snippet}
</FilesDialog>

<style>
  .df-kinds {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(88px, 1fr));
    gap: 8px;
    margin-bottom: 16px;
    outline: none;
  }
  .df-kinds button {
    display: flex;
    flex-direction: column;
    gap: 6px;
    align-items: center;
    justify-content: center;
    min-width: 0;
    height: 74px;
    padding: 4px;
    border: 1px solid var(--theme-border-subtle);
    border-radius: 9px;
    background: none;
    color: inherit;
    font-size: 12px;
    cursor: pointer;
  }
  .df-kinds button:hover {
    background: var(--color-base-200);
  }
  .df-kinds button[aria-checked='true'] {
    border-color: var(--accent);
    background: color-mix(in srgb, var(--accent) 9%, transparent);
    box-shadow: inset 0 0 0 1px var(--accent);
    font-weight: 600;
  }
  .df-kinds button:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
  .df-kinds i {
    font-size: 24px;
  }
  .df-kinds span {
    overflow: hidden;
    max-width: 100%;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  label {
    display: block;
    margin: 0 0 5px;
    font-size: 12px;
    font-weight: 600;
  }
  .df-name,
  .df-folder {
    display: flex;
    align-items: center;
    width: 100%;
    height: 38px;
    border: 1px solid color-mix(in srgb, currentcolor 24%, transparent);
    border-radius: 7px;
    background: var(--color-base-100);
    color: inherit;
    font-size: 14px;
  }
  .df-name {
    margin-bottom: 14px;
  }
  .df-folder {
    margin-bottom: 14px;
    padding: 0 8px;
  }
  .df-name:focus-within,
  .df-folder:focus {
    border-color: var(--accent);
    outline: none;
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--accent) 22%, transparent);
  }
  .df-name.is-wrong {
    border-color: #d13b30;
    box-shadow: 0 0 0 2px rgb(209 59 48 / 0.18);
  }
  input {
    flex: 1;
    min-width: 0;
    height: 100%;
    padding: 0 11px;
    border: 0;
    outline: none;
    background: none;
    color: inherit;
    font-size: inherit;
  }
  .df-name > span {
    padding-right: 11px;
    opacity: 0.55;
  }
  .df-name > select {
    height: 100%;
    padding: 0 8px;
    border: 0;
    border-left: 1px solid var(--theme-border-subtle);
    outline: none;
    background: none;
    color: inherit;
    font-size: inherit;
  }
  p {
    min-height: 18px;
    margin: -4px 0 0;
    font-size: 12px;
    line-height: 18px;
    opacity: 0.65;
    overflow-wrap: anywhere;
  }
  p.is-wrong {
    color: #d13b30;
    opacity: 1;
  }
  @media (max-width: 768px) {
    .df-kinds {
      grid-template-columns: repeat(3, 1fr);
    }
    /* Under 16 px an iPhone zooms in on the field. */
    .df-name,
    .df-folder {
      height: 46px;
      font-size: 16px;
    }
  }
  @media (max-height: 560px) {
    .df-kinds {
      grid-template-columns: repeat(auto-fill, minmax(128px, 1fr));
    }
    .df-kinds button {
      flex-direction: row;
      height: 42px;
    }
    .df-kinds i {
      font-size: 18px;
    }
  }
</style>
