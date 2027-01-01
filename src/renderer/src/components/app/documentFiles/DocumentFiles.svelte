<!-- The files and folders of one document, in the left pane and in a dialog of their own. -->
<script lang="ts">
  import { onMount, tick, untrack } from 'svelte'
  import { SvelteSet } from 'svelte/reactivity'
  import { _, locale } from 'svelte-i18n'
  import {
    addFiles,
    askRename,
    deleteChildren,
    duplicateChild,
    moveInto,
    openChild
  } from '../../../services/document/documentFileMenu'
  import {
    extensionOf,
    isInside,
    languageName,
    translationOf,
    withoutExtension
  } from '../../../services/document/documentFiles'
  import { fileIcon, type FileIcon } from '../../../services/document/fileIcon'
  import { listDocument, type ListedFile } from '../../../services/document/newFile'
  import {
    _$_documentFileDialog,
    _$_documentFilesChange,
    type DocumentRoot
  } from '../../../stores/documentFiles.store'
  import { _$_documentEditorsList } from '../../../stores/editor.store'
  import Platform from '../../../libs/platform'
  import { _$_currentView } from '../../../stores/common.store'
  import { openPrimarySearchPane } from '../../../stores/search.store'
  import EditorCommonUtils from '../../../utils/common.utils'
  import { nodeApi } from '../../../utils/shims/node'
  import type { FileNode } from '../../../utils/treeActions'
  import PopMenu, { type PopMenuItem } from './PopMenu.svelte'

  let { root, name, onOpen }: DocumentRoot & { onOpen?: () => void } = $props()

  const TREE_ITEM = 'application/x-ddoc-tree-item'
  const activeEntry = _$_documentEditorsList.getActive()

  let files = $state.raw<ListedFile[]>([])
  let isRead = $state(false)
  let query = $state('')
  let isAll = $state(false)
  const expanded = new SvelteSet<string>()
  const selected = new SvelteSet<string>()
  /** The row the keyboard is on. */
  let current = $state('')
  let menu = $state.raw<{ x: number; y: number; title: string; items: PopMenuItem[] } | null>(null)
  let dropOn = $state('')
  let list = $state<HTMLElement>()

  const _tabs = $derived(
    ($_$_documentEditorsList ?? []).filter((tab) => tab.document?.cachePath === root)
  )
  const pathOfTab = (tab: (typeof _tabs)[number]): string =>
    tab.document.isFilePartOfAParentDocument() ? tab.document.path : mainPath()
  const mainPath = (): string => files.find((file) => file.isMainFile)?.path ?? ''
  const _open = $derived(new Set(files.length ? _tabs.map(pathOfTab) : []))
  const _active = $derived.by(() => {
    const tab = _tabs.find((one) => one.uuid === $activeEntry?.uuid)
    return tab && files.length ? pathOfTab(tab) : ''
  })

  const _shown = $derived(files.filter((file) => isAll || !file.isTechnical))
  const _rows = $derived.by(() => {
    const words = query.trim().toLowerCase()
    if (words) return _shown.filter((file) => labelOf(file).toLowerCase().includes(words))
    return _shown.filter((file) => {
      for (let dir = nodeApi.path.dirname(file.path); dir !== root;) {
        if (!expanded.has(dir)) return false
        const up = nodeApi.path.dirname(dir)
        if (up === dir) break
        dir = up
      }
      return true
    })
  })

  function labelOf(file: ListedFile): string {
    if (file.isMainFile) return name
    const language = !file.folder && translationOf(file.name)
    if (language) {
      return `${name} — ${languageName(language, $locale)}`
    }
    return !file.isFolder && !file.isTechnical && extensionOf(file.name) === '.html'
      ? withoutExtension(file.name)
      : file.name
  }
  const levelOf = (file: ListedFile): number =>
    query.trim() || !file.folder ? 0 : file.folder.split('/').length
  const iconOf = (file: ListedFile): FileIcon =>
    file.isFolder
      ? {
          icon: `ph-light ${expanded.has(file.path) ? 'ph-folder-open' : 'ph-folder'}`,
          color: 'color-mix(in srgb, var(--accent) 72%, var(--color-base-content))'
        }
      : !file.folder && translationOf(file.name)
        ? { icon: 'ph-light ph-translate', color: 'var(--accent-text)' }
        : fileIcon(
            extensionOf(file.name),
            file.isMainFile
              ? _tabs.find((tab) => !tab.document.isFilePartOfAParentDocument())?.document.info
                  ?.contentType || file.contentType
              : file.contentType
          )
  const nodeOf = (file: ListedFile): FileNode => ({
    name: file.name,
    path: file.path,
    isFolder: file.isFolder,
    isMainFile: file.isMainFile,
    displayName: labelOf(file)
  })

  let reading = 0
  async function read(): Promise<void> {
    const turn = ++reading
    const found = await listDocument(root)
    if (turn !== reading) return
    files = found
    isRead = true
    const paths = new Set(found.map((file) => file.path))
    for (const path of selected) if (!paths.has(path)) selected.delete(path)
  }

  const _root = $derived(root) // the same text again is no change
  $effect(() => {
    void _root
    untrack(() => {
      expanded.clear()
      selected.clear()
      isRead = false
      void read()
    })
  })

  // A change made in the app opens the folder it was made in.
  $effect(() => {
    const { folder } = $_$_documentFilesChange
    untrack(() => {
      expandTo(folder)
      void read()
    })
  })

  // So does showing a file of a folder.
  $effect(() => {
    if (_active) untrack(() => expandTo(nodeApi.path.dirname(_active)))
  })

  function expandTo(folder: string): void {
    for (let dir = folder; dir && dir !== root && isInside(root, dir);) {
      expanded.add(dir)
      dir = nodeApi.path.dirname(dir)
    }
  }

  onMount(() => {
    // Files may have come from the Finder, a script or the terminal meanwhile.
    const again = (): void => void read()
    window.addEventListener('focus', again)
    return () => window.removeEventListener('focus', again)
  })

  const folderFor = (file?: ListedFile): string =>
    !file ? root : file.isFolder ? file.path : nodeApi.path.dirname(file.path)
  const targets = (file: ListedFile): ListedFile[] =>
    selected.has(file.path) ? files.filter((one) => selected.has(one.path)) : [file]

  function create(mode: 'file' | 'folder', file?: ListedFile): void {
    _$_documentFileDialog.set({ root, name, mode, folder: folderFor(file) })
  }

  async function open(file: ListedFile): Promise<void> {
    if (file.isFolder) {
      if (!expanded.delete(file.path)) expanded.add(file.path)
      return
    }
    await openChild(file.path)
    _$_currentView.set('editor')
    onOpen?.()
  }

  function onRowClick(event: MouseEvent, file: ListedFile): void {
    current = file.path
    if (event.metaKey || event.ctrlKey) {
      if (!selected.delete(file.path)) selected.add(file.path)
      return
    }
    if (event.shiftKey && selected.size) {
      const paths = _rows.map((row) => row.path)
      const from = paths.indexOf([...selected][0])
      const to = paths.indexOf(file.path)
      selected.clear()
      const range = from <= to ? paths.slice(from, to + 1) : paths.slice(to, from + 1).reverse()
      for (const path of range) selected.add(path)
      return
    }
    selected.clear()
    selected.add(file.path)
    void open(file)
  }

  function showMenu(x: number, y: number, file?: ListedFile): void {
    const key = (text: string): string => (Platform.isDesktopPlatform ? text : '')
    const items: PopMenuItem[] = []
    const many = file ? targets(file) : []
    if (file && many.length < 2) {
      items.push({
        icon: file.isFolder ? 'ph-folder-open' : 'ph-arrow-square-out',
        label: $_('Open'),
        run: () => open(file)
      })
    }
    if (many.length < 2) {
      items.push(
        { icon: 'ph-note-blank', label: $_('New file…'), run: () => create('file', file) },
        { icon: 'ph-folder-plus', label: $_('New folder…'), run: () => create('folder', file) },
        {
          icon: 'ph-upload-simple',
          label: $_('Add files from this device…'),
          run: () => addFiles(folderFor(file))
        }
      )
    }
    if (file && many.length < 2) {
      items.push({
        icon: 'ph-clipboard-text',
        label: $_('Copy path'),
        isFirst: true,
        run: () =>
          EditorCommonUtils.copyToClipboard(file.folder ? `${file.folder}/${file.name}` : file.name)
      })
    }
    if (many.length < 2) {
      items.push({
        icon: 'ph-brackets-curly',
        label: $_('Find Variable Usages'),
        run: () =>
          openPrimarySearchPane({
            mode: 'variable',
            query: '',
            scopePath: folderFor(file),
            scopeType: 'folder',
            sourcePath: file?.path ?? root,
            autoFocus: true
          })
      })
    }
    const changeable = many.filter((one) => !one.isMainFile && !one.isTechnical)
    if (changeable.length) {
      if (many.length === 1 && !(translationOf(file!.name) && !file!.folder)) {
        items.push({
          icon: 'ph-pencil-simple',
          label: $_('Rename or move…'),
          hint: key('F2'),
          run: () => askRename({ root, name }, nodeOf(file!))
        })
      }
      items.push(
        {
          icon: 'ph-copy',
          label: $_('Duplicate'),
          run: async () => {
            for (const one of changeable) await duplicateChild(nodeOf(one), false)
          }
        },
        {
          icon: 'ph-trash',
          label: many.length > 1 ? $_('Delete selected') : $_('Delete'),
          hint: key('Del'),
          isDanger: true,
          isFirst: true,
          run: () => deleteChildren(changeable.map(nodeOf))
        }
      )
    }
    menu = { x, y, title: file ? labelOf(file) : name, items }
  }

  function onContextMenu(event: MouseEvent, file?: ListedFile): void {
    event.preventDefault()
    event.stopPropagation()
    if (file && !selected.has(file.path)) {
      selected.clear()
      selected.add(file.path)
    }
    showMenu(event.clientX, event.clientY, file)
  }

  async function goTo(index: number): Promise<void> {
    const row = _rows[Math.max(0, Math.min(index, _rows.length - 1))]
    if (!row) return
    current = row.path
    selected.clear()
    selected.add(row.path)
    await tick()
    list?.querySelector<HTMLElement>('[tabindex="0"]')?.focus()
  }

  function onRowKeydown(event: KeyboardEvent, file: ListedFile): void {
    if (event.target !== event.currentTarget) return
    const at = _rows.indexOf(file)
    const isOpenFolder = file.isFolder && expanded.has(file.path)
    const actions: Record<string, () => unknown> = {
      ArrowDown: () => goTo(at + 1),
      ArrowUp: () => goTo(at - 1),
      Home: () => goTo(0),
      End: () => goTo(_rows.length - 1),
      ArrowRight: () => (file.isFolder && !isOpenFolder ? expanded.add(file.path) : goTo(at + 1)),
      ArrowLeft: () =>
        isOpenFolder
          ? expanded.delete(file.path)
          : goTo(_rows.findIndex((row) => row.path === nodeApi.path.dirname(file.path))),
      Enter: () => open(file),
      ' ': () => open(file),
      F2: () => !file.isMainFile && !file.isTechnical && askRename({ root, name }, nodeOf(file)),
      Delete: () => remove(file),
      Backspace: () => (event.metaKey || event.ctrlKey) && remove(file),
      ContextMenu: () => fromRow()
    }
    const fromRow = (): void => {
      const { left, bottom } = (event.currentTarget as HTMLElement).getBoundingClientRect()
      showMenu(left + 24, bottom, file)
    }
    const action = event.key === 'F10' && event.shiftKey ? fromRow : actions[event.key]
    if (!action) return
    event.preventDefault()
    event.stopPropagation()
    void action()
  }

  function remove(file: ListedFile): void {
    const gone = targets(file).filter((one) => !one.isMainFile && !one.isTechnical)
    if (gone.length) void deleteChildren(gone.map(nodeOf))
  }

  // ------------------------------------------------------------ drag and drop
  let dragged: ListedFile[] = []

  function onDragStart(event: DragEvent, file: ListedFile): void {
    dragged = targets(file)
    event.dataTransfer?.setData(TREE_ITEM, file.path)
    if (event.dataTransfer) event.dataTransfer.effectAllowed = 'copyMove'
  }

  function onDragOver(event: DragEvent, file?: ListedFile): void {
    const isFile = event.dataTransfer?.types.includes('Files')
    if (!isFile && !dragged.length) return
    const folder = folderFor(file)
    event.stopPropagation()
    const isPointless =
      !isFile &&
      dragged.every(
        (one) =>
          one.isMainFile ||
          one.isTechnical ||
          nodeApi.path.dirname(one.path) === folder ||
          isInside(one.path, folder)
      )
    dropOn = isPointless ? '' : folder
    if (isPointless) return
    event.preventDefault()
    if (event.dataTransfer) event.dataTransfer.dropEffect = isFile ? 'copy' : 'move'
  }

  async function onDrop(event: DragEvent, file?: ListedFile): Promise<void> {
    event.preventDefault()
    event.stopPropagation()
    dropOn = ''
    const folder = folderFor(file)
    const added = [...(event.dataTransfer?.items ?? [])]
      // A folder has no content to read here.
      .filter((one) => one.kind === 'file' && !one.webkitGetAsEntry?.()?.isDirectory)
      .map((one) => one.getAsFile())
      .filter((one): one is File => Boolean(one))
    if (added.length) await addFiles(folder, added)
    else if (dragged.length) {
      await moveInto(folder, dragged.filter((one) => !one.isTechnical).map(nodeOf))
    }
    dragged = []
  }
</script>

<section class="files" aria-label={$_('Files of this document')}>
  <div class="files-bar">
    <label>
      <i aria-hidden="true" class="ph-light ph-magnifying-glass"></i>
      <input type="search" placeholder={$_('Find a file')} bind:value={query} />
    </label>
    {#snippet tool(icon: string, label: string, run: () => unknown, isOn?: boolean)}
      <button type="button" title={label} aria-label={label} aria-pressed={isOn} onclick={run}>
        <i aria-hidden="true" class="ph-light {icon}"></i>
      </button>
    {/snippet}
    {@render tool('ph-file-plus', $_('New file…'), () => create('file'))}
    {@render tool('ph-folder-plus', $_('New folder…'), () => create('folder'))}
    {@render tool('ph-upload-simple', $_('Add files from this device…'), () => addFiles(root))}
    {@render tool(
      isAll ? 'ph-eye' : 'ph-eye-slash',
      $_('Show the files of the app'),
      () => (isAll = !isAll),
      isAll
    )}
  </div>

  <div
    bind:this={list}
    class="files-list"
    class:is-drop={dropOn === root}
    role="tree"
    tabindex="-1"
    aria-multiselectable="true"
    oncontextmenu={(event) => onContextMenu(event)}
    ondragover={(event) => onDragOver(event)}
    ondragleave={() => (dropOn = '')}
    ondrop={(event) => onDrop(event)}
  >
    {#each _rows as file, index (file.path)}
      {@const { icon, color } = iconOf(file)}
      <div
        class="file"
        class:is-active={file.path === _active}
        class:is-selected={selected.has(file.path)}
        class:is-drop={dropOn === file.path}
        class:is-technical={file.isTechnical}
        role="treeitem"
        aria-level={levelOf(file) + 1}
        aria-selected={selected.has(file.path)}
        aria-expanded={file.isFolder ? expanded.has(file.path) : undefined}
        aria-current={file.path === _active ? 'page' : undefined}
        tabindex={(_rows.some((row) => row.path === current) ? file.path === current : index === 0)
          ? 0
          : -1}
        title={file.folder ? `${file.folder}/${file.name}` : labelOf(file)}
        style:padding-left="{6 + levelOf(file) * 16}px"
        draggable={!file.isMainFile && !file.isTechnical}
        onclick={(event) => onRowClick(event, file)}
        oncontextmenu={(event) => onContextMenu(event, file)}
        onkeydown={(event) => onRowKeydown(event, file)}
        ondragstart={(event) => onDragStart(event, file)}
        ondragend={() => {
          dragged = []
          dropOn = ''
        }}
        ondragover={(event) => onDragOver(event, file)}
        ondrop={(event) => onDrop(event, file)}
      >
        <i
          aria-hidden="true"
          class="file-caret ph-bold ph-caret-right"
          class:is-open={expanded.has(file.path)}
          class:is-none={!file.isFolder || query.trim()}
        ></i>
        <i aria-hidden="true" class="file-icon {icon}" style:color></i>
        <span class="file-name">
          {labelOf(file)}
          {#if query.trim() && file.folder}<small>{file.folder}</small>{/if}
        </span>
        {#if file.isMainFile}<small class="file-tag">{$_('Main')}</small>{/if}
        {#if _open.has(file.path)}<span class="file-open" title={$_('Open in a tab')}></span>{/if}
        <button
          type="button"
          class="file-more"
          tabindex="-1"
          aria-label={$_('Actions for {name}', { values: { name: labelOf(file) } })}
          onclick={(event) => {
            event.stopPropagation()
            const { left, bottom } = event.currentTarget.getBoundingClientRect()
            if (!selected.has(file.path)) selected.clear()
            showMenu(left, bottom + 2, file)
          }}
        >
          <i aria-hidden="true" class="ph-bold ph-dots-three"></i>
        </button>
      </div>
    {/each}

    {#if isRead && query.trim() && !_rows.length}
      <p>{$_('No file with this name.')}</p>
    {:else if isRead && !query.trim() && _rows.length <= 1}
      <p>{$_('Add pages, notes, pictures or folders: they are saved with the document.')}</p>
      <button type="button" class="files-first" onclick={() => create('file')}>
        <i aria-hidden="true" class="ph-light ph-file-plus"></i>{$_('New file…')}
      </button>
    {/if}
  </div>
</section>

{#if menu}<PopMenu {...menu} onClose={() => (menu = null)} />{/if}

<style>
  .files {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-height: 0;
    color: var(--color-base-content);
    font-size: 13px;
  }
  .files-bar {
    display: flex;
    flex: none;
    gap: 2px;
    align-items: center;
    padding: 2px 6px 6px;
  }
  .files-bar label {
    display: flex;
    flex: 1;
    gap: 6px;
    align-items: center;
    min-width: 60px;
    height: 28px;
    margin-right: 4px;
    padding: 0 8px;
    border: 1px solid var(--theme-border-subtle);
    border-radius: 6px;
  }
  .files-bar label:focus-within {
    border-color: var(--accent);
  }
  .files-bar input {
    width: 100%;
    min-width: 0;
    border: 0;
    outline: none;
    background: none;
    color: inherit;
    font-size: 12px;
  }
  button {
    border: 0;
    background: none;
    color: inherit;
    cursor: pointer;
  }
  .files-bar button {
    display: grid;
    flex: none;
    place-items: center;
    width: 28px;
    height: 28px;
    border-radius: 6px;
    font-size: 16px;
    opacity: 0.75;
  }
  .files-bar button:hover,
  .files-bar button[aria-pressed='true'] {
    background: var(--color-base-200);
    opacity: 1;
  }
  .files-list {
    flex: 1;
    min-height: 90px;
    overflow: hidden auto;
    padding: 0 6px 12px;
    border-radius: 8px;
    outline: none;
  }
  .file {
    display: flex;
    gap: 6px;
    align-items: center;
    height: 28px;
    padding-right: 4px;
    border-radius: 6px;
    outline: none;
    cursor: pointer;
    user-select: none;
  }
  .file:hover {
    background: color-mix(in srgb, currentcolor 6%, transparent);
  }
  .file.is-selected {
    background: color-mix(in srgb, currentcolor 9%, transparent);
  }
  .file.is-active {
    background: color-mix(in srgb, var(--accent) 15%, transparent);
    font-weight: 600;
  }
  .file:focus-visible {
    box-shadow: inset 0 0 0 1.5px var(--accent);
  }
  .is-drop {
    background: color-mix(in srgb, var(--accent) 12%, transparent);
    box-shadow: inset 0 0 0 1.5px var(--accent);
  }
  .file.is-technical {
    opacity: 0.55;
  }
  .file > i {
    flex: none;
  }
  .file-caret {
    width: 12px;
    font-size: 10px;
    opacity: 0.6;
    transition: transform 0.12s;
  }
  .file-caret.is-open {
    transform: rotate(90deg);
  }
  .file-caret.is-none {
    visibility: hidden;
  }
  .file-icon {
    font-size: 16px;
  }
  .file-name {
    flex: 1;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  small {
    font-size: 11px;
    font-weight: 400;
    opacity: 0.6;
  }
  .file-tag {
    flex: none;
    padding: 0 6px;
    border: 1px solid var(--theme-border-subtle);
    border-radius: 9px;
    font-size: 10px;
    line-height: 16px;
    opacity: 0.75;
  }
  .file-open {
    flex: none;
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--accent);
  }
  .file-more {
    display: grid;
    flex: none;
    place-items: center;
    width: 24px;
    height: 24px;
    border-radius: 5px;
    font-size: 16px;
    opacity: 0;
  }
  .file:hover .file-more,
  .file:focus-within .file-more,
  .file:focus .file-more {
    opacity: 0.75;
  }
  .file-more:hover {
    background: color-mix(in srgb, currentcolor 12%, transparent);
  }
  .files-list p {
    margin: 10px 8px;
    font-size: 12px;
    line-height: 18px;
    opacity: 0.65;
  }
  .files-first {
    display: inline-flex;
    gap: 7px;
    align-items: center;
    height: 30px;
    margin: 0 8px;
    padding: 0 12px;
    border: 1px solid var(--theme-border-subtle);
    border-radius: 7px;
    font-size: 12px;
  }
  .files-first:hover {
    background: var(--color-base-200);
  }
  /* A finger has no hover and needs more room. */
  @media (hover: none), (max-width: 768px) {
    .file {
      gap: 9px;
      height: 44px;
      font-size: 15px;
    }
    .file-icon {
      font-size: 20px;
    }
    .file-more {
      width: 44px;
      height: 44px;
      font-size: 20px;
      opacity: 0.7;
    }
    .files-bar button,
    .files-bar label {
      height: 40px;
    }
    .files-bar button {
      width: 40px;
      font-size: 20px;
    }
    .files-bar input {
      font-size: 16px;
    }
    .files-first {
      height: 42px;
      font-size: 14px;
    }
  }
</style>
