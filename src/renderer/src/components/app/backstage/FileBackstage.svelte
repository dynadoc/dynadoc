<!--
 Copyright (C) 2024 Dashmake Inc.

 This file is part of DDoc Office.

 DDoc Office is free software: you can redistribute it and/or modify
 it under the terms of the GNU General Public License as published by
 the Free Software Foundation, either version 3 of the License, or
 (at your option) any later version.

 DDoc Office is distributed in the hope that it will be useful,
 but WITHOUT ANY WARRANTY; without even the implied warranty of
 MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 GNU General Public License for more details.

 You should have received a copy of the GNU General Public License
 along with DDoc Office.  If not, see <https://www.gnu.org/licenses/>.
-->
<!-- The File menu: what can be done on the left, the page of the chosen one on the right.
     A phone shows one, then the other. -->
<script lang="ts">
  import { tick } from 'svelte'
  import { _ } from 'svelte-i18n'
  import icon from '@resources/img/icon.png'
  import Platform from '../../../libs/platform'
  import type { DocumentContentType } from '../../../models/Document'
  import { isSlideDeckInfo } from '../../../extensions/tiptap/CustomSlideExtension/stores/slide.store'
  import { isMacPlatform } from '../../../services/save/saveShortcut'
  import * as actions from '../../../services/file/fileActions'
  import { _$_documentEditorsList, _$_wysiwygEditorsList } from '../../../stores/editor.store'
  import {
    _$_fileBackstageOpen,
    _$_fileBackstagePage,
    closeFileBackstage,
    type FilePage
  } from '../../../stores/fileBackstage.store'
  import { isSecureLeaseAvailable } from '../../../stores/secureLease.store'
  import { openSettingsModal } from '../../../stores/settingsModal.store'
  import { activeSheet } from '../../../stores/sheetBridge.store'
  import { viewport } from '../../../stores/viewport.store'
  import { goToNewDocumentScreen } from '../../../utils/common.utils'
  import FileCard from './FileCard.svelte'
  import FolderPage from './pages/FolderPage.svelte'
  import HelpPage from './pages/HelpPage.svelte'
  import InfoPage from './pages/InfoPage.svelte'
  import RecentPage from './pages/RecentPage.svelte'
  import VersionsPage from './pages/VersionsPage.svelte'

  type Entry = {
    id: string
    label: string
    icon: string
    keys?: string
    page?: FilePage
    action?: () => unknown
    needsDocument?: boolean
  }

  const isDesktop = Platform.getPlatform() === Platform.SUPPORTED_PLATFORMS.desktop
  const isMac = isMacPlatform(navigator)
  const key = (letter: string, withShift = false): string =>
    isMac ? `${withShift ? '⇧' : ''}⌘${letter}` : `Ctrl+${withShift ? 'Shift+' : ''}${letter}`

  const groups: Entry[][] = [
    [
      { id: 'recent', label: 'Recent', icon: 'clock-counter-clockwise', page: 'recent' },
      { id: 'new', label: 'New', icon: 'file-plus', page: 'new' },
      {
        id: 'open',
        label: 'Open…',
        icon: 'folder-open',
        keys: key('O'),
        action: actions.openFromDisk
      },
      ...(isDesktop
        ? [{ id: 'folder', label: 'Folder', icon: 'folder', page: 'folder' } as Entry]
        : []),
      {
        id: 'link',
        label: 'Open shared link',
        icon: 'link',
        action: actions.openSharedLink
      }
    ],
    [
      { id: 'info', label: 'Information', icon: 'info', page: 'info' },
      { id: 'save', label: 'Save', icon: 'floppy-disk', keys: key('S'), action: actions.save },
      { id: 'save-as', label: 'Save As', icon: 'floppy-disk-back', page: 'save-as' },
      { id: 'export', label: 'Export', icon: 'export', page: 'export' },
      {
        id: 'print',
        label: 'Print',
        icon: 'printer',
        keys: key('P'),
        action: () => actions.exportDocument('print')
      },
      { id: 'share', label: 'Share', icon: 'share-network', action: actions.share },
      { id: 'versions', label: 'Versions', icon: 'git-branch', page: 'versions' },
      {
        id: 'close',
        label: 'Close document',
        icon: 'x-circle',
        keys: isDesktop ? key('W') : '',
        action: actions.closeDocument
      }
    ].map((entry) => ({ ...entry, needsDocument: entry.id !== 'versions' }) as Entry),
    [
      {
        id: 'options',
        label: 'Options',
        icon: 'gear',
        action: () => openSettingsModal('general')
      },
      { id: 'help', label: 'Help', icon: 'question', page: 'help' }
    ]
  ]

  const NEW_KINDS: { id: DocumentContentType; label: string; icon: string; brand: string }[] = [
    { id: 'text', label: 'Document', icon: 'file-text', brand: 'document' },
    { id: 'sheet', label: 'Spreadsheet', icon: 'table', brand: 'spreadsheet' },
    { id: 'slide', label: 'Presentation', icon: 'presentation-chart', brand: 'presentation' },
    { id: 'design', label: 'Design', icon: 'paint-brush-broad', brand: 'design' },
    { id: 'form', label: 'Form', icon: 'textbox', brand: 'form' },
    { id: 'meeting', label: 'Meeting', icon: 'video-camera', brand: 'meeting' }
  ]
  const TITLES: Record<FilePage, string> = {
    recent: 'Recent documents',
    new: 'New document',
    folder: 'Open from a folder',
    info: 'Information',
    'save-as': 'Save As',
    export: 'Export',
    versions: 'Versions',
    help: 'Help'
  }

  // Made by the dynadoc server, which the phone app does not ask yet.
  const canOpenDocument = Boolean(window.api?.convertOffice)

  let page = $state<FilePage>('recent')
  /** On a phone: the page is shown, and not the list. */
  let isPageShown = $state(false)
  let cacheDir = $state('')
  let box = $state<HTMLElement>()
  let pageBox = $state<HTMLElement>()

  const isPhone = $derived($viewport.isMobile)
  const active = $derived(($_$_documentEditorsList || []).find((editor) => editor.isActive) ?? null)
  const isDeck = $derived(isSlideDeckInfo(active?.document?.info))
  const hasSheet = $derived(!!($activeSheet as { methods?: unknown } | null)?.methods)

  // What the editor holds when the menu opens: it does not change behind it.
  const content = $derived.by(() => {
    const editor = $_$_fileBackstageOpen && active ? _$_wysiwygEditorsList.getActive2() : null
    if (!editor) return { hasSelection: false, hasTable: false, isInTable: false }
    let hasTable = false
    editor.state.doc.descendants((node) => {
      if (node.type.name === 'table') hasTable = true
      return !hasTable
    })
    return {
      hasSelection: !editor.state.selection.empty,
      hasTable,
      isInTable: editor.isActive('table')
    }
  })

  $effect(() => {
    if (!$_$_fileBackstageOpen) return
    const wanted = $_$_fileBackstagePage
    const before = document.activeElement as HTMLElement | null
    page = wanted || 'recent'
    isPageShown = !!wanted
    void window.api?.getCacheDir?.().then((folder: string) => (cacheDir = folder || ''))
    void tick().then(() => {
      const first = box?.querySelector<HTMLElement>('nav [aria-current="page"]')
      if (first?.offsetParent) first.focus()
      else box?.focus()
    })
    return () => {
      // Back to where the keyboard was, unless an action took it elsewhere.
      if (document.activeElement === document.body) before?.focus?.({ preventScroll: true })
    }
  })

  function run(action: () => unknown): void {
    closeFileBackstage()
    // The menu is gone before a question or a window comes up.
    void tick()
      .then(action)
      .catch((error) => console.warn('File menu action failed', error))
  }

  function choose(entry: Entry): void {
    if (entry.action) {
      run(entry.action)
      return
    }
    page = entry.page as FilePage
    isPageShown = true
    if (pageBox) pageBox.scrollTop = 0
    if (isPhone) void tick().then(() => box?.querySelector<HTMLElement>('.back')?.focus())
  }

  async function backToList(): Promise<void> {
    isPageShown = false
    await tick()
    box?.querySelector<HTMLElement>('nav [aria-current="page"]')?.focus()
  }

  const canFocus = (element: HTMLElement): boolean =>
    !(element as HTMLButtonElement).disabled && element.offsetParent !== null
  const focusable = (root: HTMLElement | null | undefined): HTMLElement[] =>
    [...(root?.querySelectorAll<HTMLElement>('button, input, a[href]') || [])].filter(canFocus)

  function onKey(event: KeyboardEvent): void {
    if (!$_$_fileBackstageOpen || !box) return
    // A button that was used and is gone leaves the keyboard on the page.
    const target = box.contains(event.target as Node) ? (event.target as HTMLElement) : box
    const isTyping = target instanceof HTMLInputElement && target.type === 'search'
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      if (isPhone && isPageShown) void backToList()
      else closeFileBackstage()
      return
    }
    if (event.key === 'Tab') {
      const all = focusable(box)
      const edge = event.shiftKey ? all[0] : all[all.length - 1]
      if (target === edge || target === box) {
        event.preventDefault()
        ;(event.shiftKey ? all[all.length - 1] : all[0])?.focus()
      }
      return
    }
    if (event.ctrlKey || event.metaKey || event.altKey) return
    const isInList = !!target.closest('nav')
    const isUpDown = event.key === 'ArrowDown' || event.key === 'ArrowUp'
    if (isUpDown || (isInList && (event.key === 'Home' || event.key === 'End'))) {
      const all = focusable(isInList ? box?.querySelector('nav') : pageBox).filter(
        (element) => !element.matches('.tool')
      )
      const row = target.matches('.tool')
        ? target.parentElement?.querySelector<HTMLElement>('.open')
        : target
      const at = all.indexOf(row || target)
      const last = all.length - 1
      const next =
        event.key === 'Home'
          ? 0
          : event.key === 'End'
            ? last
            : event.key === 'ArrowDown'
              ? Math.min(last, at + 1)
              : Math.max(0, at - 1)
      event.preventDefault()
      all[next]?.focus()
      return
    }
    if (isTyping) return
    if (isInList && event.key === 'ArrowRight' && !isPhone) {
      event.preventDefault()
      focusable(pageBox)[0]?.focus()
    } else if (
      !isInList &&
      event.key === 'ArrowRight' &&
      target.nextElementSibling?.matches('.tool')
    ) {
      event.preventDefault()
      ;(target.nextElementSibling as HTMLElement).focus()
    } else if (!isInList && event.key === 'ArrowLeft' && !isPhone) {
      event.preventDefault()
      const previous = target.matches('.tool') ? target.previousElementSibling : null
      ;(
        (previous as HTMLElement) || box?.querySelector<HTMLElement>('nav [aria-current="page"]')
      )?.focus()
    }
  }

  const noDocument = $derived(active ? '' : $_('Open a document first.'))
  const noSheet = $derived(noDocument || (hasSheet ? '' : $_('Click in a spreadsheet first.')))
  const noDeck = $derived(noDocument || (isDeck ? '' : $_('Only for presentations.')))
  const isText = $derived(
    !['sheet', 'slide', 'design'].includes(active?.document?.info?.contentType || '')
  )
  const noText = $derived(noDocument || (isText ? '' : $_('Only for text documents.')))
  const noSelection = $derived(
    noDocument || (content.hasSelection ? '' : $_('Select something in the document first.'))
  )
  const noTable = $derived(
    noDocument || (content.hasTable ? '' : $_('There is no table in this document.'))
  )
  const noSelectedTable = $derived(
    noTable || (content.isInTable ? '' : $_('Click in a table first.'))
  )
  type TableFormat = 'csv' | 'html' | 'markdown'
  const TABLE_FORMATS = [
    ['csv', 'CSV'],
    ['html', 'HTML'],
    ['markdown', 'Markdown']
  ]
  const parts = $derived([
    {
      title: 'Only the selection',
      reason: noSelection,
      formats: [
        ['txt', 'Plain Text'],
        ['markdown', 'Markdown'],
        ['html', 'HTML']
      ],
      go: (format: string) => actions.exportSelection(format as 'txt' | 'markdown' | 'html')
    },
    {
      title: 'Every table',
      reason: noTable,
      formats: TABLE_FORMATS,
      go: (format: string) => actions.exportTables(format as TableFormat, 'all')
    },
    {
      title: 'The table with the cursor',
      reason: noSelectedTable,
      formats: TABLE_FORMATS,
      go: (format: string) => actions.exportTables(format as TableFormat, 'selected')
    }
  ])
  const office = (format: actions.ExportFormat) => () => run(() => actions.exportDocument(format))
</script>

{#snippet card(
  icon: string,
  title: string,
  text: string,
  reason: string,
  onclick: () => void,
  brand = ''
)}
  <FileCard
    {icon}
    title={$_(title)}
    text={text && $_(text)}
    {reason}
    {onclick}
    tile={brand ? `var(--brand-tile-${brand})` : undefined}
    tint={brand ? `var(--brand-tint-${brand})` : undefined}
  />
{/snippet}

<svelte:window onkeydowncapture={onKey} />

{#if $_$_fileBackstageOpen}
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <div class="veil" role="presentation" onclick={closeFileBackstage}>
    <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
    <div
      class="file-backstage"
      class:page-shown={isPageShown}
      role="dialog"
      aria-modal="true"
      aria-label={$_('File')}
      tabindex="-1"
      bind:this={box}
      onclick={(event) => event.stopPropagation()}
    >
      <aside>
        <div class="brand">
          <img src={icon} alt="" />
          <span>dynadoc</span>
          {#if isPhone}
            <button
              type="button"
              class="round"
              aria-label={$_('Close')}
              onclick={closeFileBackstage}
            >
              <i class="ph-light ph-x"></i>
            </button>
          {/if}
        </div>
        <nav aria-label={$_('File')}>
          {#each groups as group, index (index)}
            <div class="group" class:last={index === groups.length - 1}>
              {#if index === 1 && active}
                <p class="current" title={active.document?.name}>
                  {active.document?.name || $_('Untitled')}
                </p>
              {/if}
              {#each group as entry (entry.id)}
                <button
                  type="button"
                  disabled={entry.needsDocument && !active}
                  aria-current={entry.page === page ? 'page' : undefined}
                  onclick={() => choose(entry)}
                >
                  <i class="ph-light ph-{entry.icon}" aria-hidden="true"></i>
                  <span>{$_(entry.label)}</span>
                  {#if entry.keys}
                    <kbd class="file-backstage__key">{entry.keys}</kbd>
                  {:else if isPhone && entry.page}
                    <i class="ph-light ph-caret-right more" aria-hidden="true"></i>
                  {/if}
                </button>
              {/each}
            </div>
          {/each}
        </nav>
      </aside>

      <main>
        <header>
          {#if isPhone}
            <button type="button" class="round back" aria-label={$_('Back')} onclick={backToList}>
              <i class="ph-light ph-arrow-left"></i>
            </button>
          {/if}
          <h2>{$_(TITLES[page])}</h2>
          {#if !isPhone}
            <button
              type="button"
              class="round"
              title={$_('Close')}
              aria-label={$_('Close')}
              onclick={closeFileBackstage}
            >
              <i class="ph-light ph-x"></i>
            </button>
          {/if}
        </header>
        <div class="page" bind:this={pageBox}>
          {#if page === 'recent'}
            <RecentPage {cacheDir} {isDesktop} {run} />
          {:else if page === 'new'}
            <div class="cards">
              {#each NEW_KINDS as kind (kind.id)}
                {@render card(
                  kind.icon,
                  kind.label,
                  '',
                  '',
                  () => run(() => actions.newDocument(kind.id)),
                  kind.brand
                )}
              {/each}
            </div>
            <div class="cards apart">
              {@render card(
                'squares-four',
                'Start from a template',
                'Letters, reports, invoices and more.',
                '',
                () => run(goToNewDocumentScreen)
              )}
            </div>
          {:else if page === 'folder'}
            <FolderPage {run} />
          {:else if page === 'info' && active}
            <InfoPage editor={active} {cacheDir} {isDesktop} {run} />
          {:else if page === 'save-as'}
            <div class="cards">
              {@render card(
                'file-text',
                'dynadoc document (.xddoc)',
                'Keeps everything. Best for going on with your work.',
                noDocument,
                () => run(actions.saveAs),
                'document'
              )}
              {@render card(
                'shield-check',
                'Protected document (.sddoc)',
                isSecureLeaseAvailable()
                  ? 'Only the people you choose can open it.'
                  : 'Needs a licence for protected documents.',
                noDocument,
                () => run(actions.saveProtected),
                'meeting'
              )}
            </div>
            <h3>{$_('For other applications')}</h3>
            <div class="cards">
              {@render card('file-doc', 'Word (.docx)', '', noDocument, office('docx'), 'document')}
              {@render card(
                'file-xls',
                'Excel (.xlsx)',
                '',
                noSheet,
                office('xlsx'),
                'spreadsheet'
              )}
              {@render card(
                'file-ppt',
                'PowerPoint (.pptx)',
                '',
                noDeck,
                office('pptx'),
                'presentation'
              )}
            </div>
          {:else if page === 'export'}
            <div class="cards">
              {@render card(
                'file-pdf',
                'PDF (.pdf)',
                'Looks the same everywhere.',
                noDocument,
                office('pdf'),
                'presentation'
              )}
              {@render card(
                'image',
                'Picture',
                'One picture of the whole document.',
                noDocument,
                office('picture'),
                'design'
              )}
              {@render card('file-doc', 'Word (.docx)', '', noDocument, office('docx'), 'document')}
              {#if canOpenDocument}
                {@render card(
                  'file-text',
                  'OpenDocument Text (.odt)',
                  'For LibreOffice. Needs an account and internet.',
                  noDocument,
                  office('odt'),
                  'document'
                )}
              {/if}
              {@render card(
                'file-xls',
                'Excel (.xlsx)',
                '',
                noSheet,
                office('xlsx'),
                'spreadsheet'
              )}
              {@render card(
                'file-ppt',
                'PowerPoint (.pptx)',
                '',
                noDeck,
                office('pptx'),
                'presentation'
              )}
              {#if canOpenDocument}
                {@render card(
                  'presentation-chart',
                  'OpenDocument Presentation (.odp)',
                  'For LibreOffice. Needs an account and internet.',
                  noDeck,
                  office('odp'),
                  'presentation'
                )}
              {/if}
              {@render card(
                'markdown-logo',
                'Markdown (.md)',
                'For notes and code projects. Without the pictures of the document.',
                noText,
                office('markdown'),
                'design'
              )}
            </div>
            {#each parts as part (part.title)}
              <div class="part" role="group" aria-label={$_(part.title)}>
                <div>
                  <h3>{$_(part.title)}</h3>
                  {#if part.reason}<p>{part.reason}</p>{/if}
                </div>
                {#each part.formats as [format, label] (format)}
                  <button
                    type="button"
                    disabled={!!part.reason}
                    onclick={() => run(() => part.go(format))}
                  >
                    {$_(label)}
                  </button>
                {/each}
              </div>
            {/each}
          {:else if page === 'versions'}
            <VersionsPage editor={active} {run} />
          {:else if page === 'help'}
            <HelpPage hasDocument={!!active} {isDesktop} {run} />
          {/if}
        </div>
      </main>
    </div>
  </div>
{/if}

<style>
  .veil {
    position: fixed;
    inset: 0;
    z-index: 999;
    background: rgb(0 0 0 / 0.25);
  }
  .file-backstage {
    display: flex;
    width: min(96vw, 980px);
    height: min(calc(100% - 110px), 720px);
    margin: 78px 0 0 12px;
    overflow: hidden;
    border: 1px solid var(--line);
    border-radius: 12px;
    background: var(--panel);
    color: var(--text);
    box-shadow: 0 18px 50px rgb(0 0 0 / 0.28);
    outline: none;
  }
  aside {
    display: flex;
    flex-direction: column;
    flex: none;
    width: 232px;
    border-right: 1px solid var(--line);
    background: var(--chrome, var(--panel));
  }
  .brand {
    display: flex;
    align-items: center;
    gap: 9px;
    flex: none;
    height: 54px;
    padding: 0 16px;
    font-size: 14px;
    font-weight: 700;
  }
  .brand img {
    width: 26px;
    height: 26px;
  }
  .brand .round {
    margin-left: auto;
  }
  nav {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-height: 0;
    overflow-y: auto;
    padding: 0 8px 8px;
  }
  .group {
    padding-bottom: 6px;
    margin-bottom: 6px;
    border-bottom: 1px solid var(--line);
  }
  .group.last {
    margin: auto 0 0;
    padding: 0;
    border: 0;
  }
  .current {
    margin: 4px 10px 3px;
    overflow: hidden;
    color: var(--muted);
    font-size: 11.5px;
    font-weight: 600;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  nav button {
    display: flex;
    align-items: center;
    gap: 11px;
    width: 100%;
    min-height: 33px;
    padding: 0 10px;
    border-radius: 7px;
    font-size: 13px;
    text-align: left;
  }
  nav button > i:first-child {
    font-size: 17px;
  }
  nav button span {
    flex: 1;
    min-width: 0;
  }
  nav button:hover:not(:disabled) {
    background: var(--hover);
  }
  nav button[aria-current='page'] {
    background: var(--accent-soft);
    color: var(--accent-text);
    font-weight: 600;
  }
  nav button:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }
  kbd {
    color: var(--muted);
    font: inherit;
    font-size: 11px;
    font-weight: 400;
  }
  .more {
    color: var(--muted);
  }
  .file-backstage :global(button:focus-visible) {
    outline: 2px solid var(--accent);
    outline-offset: -2px;
  }
  main {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-width: 0;
  }
  header {
    display: flex;
    align-items: center;
    gap: 6px;
    flex: none;
    height: 54px;
    padding: 0 12px 0 22px;
  }
  h2 {
    flex: 1;
    margin: 0;
    font-size: 17px;
    font-weight: 600;
  }
  .round {
    display: grid;
    place-items: center;
    flex: none;
    width: 32px;
    height: 32px;
    border-radius: 8px;
    color: var(--muted);
    font-size: 17px;
  }
  .round:hover {
    background: var(--hover);
    color: var(--text);
  }
  .page {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 4px 22px 20px;
  }
  .cards {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(230px, 1fr));
    gap: 10px;
  }
  .apart {
    margin-top: 18px;
  }
  h3 {
    margin: 20px 0 8px;
    color: var(--text);
    font-size: 13px;
    font-weight: 600;
  }
  .part {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
    min-height: 52px;
    padding: 9px 0;
    border-bottom: 1px solid var(--line);
  }
  .cards + .part {
    margin-top: 14px;
    border-top: 1px solid var(--line);
  }
  .part > div {
    flex: 1;
    min-width: 200px;
  }
  .part h3,
  .part p {
    margin: 0;
  }
  .part p {
    color: var(--muted);
    font-size: 12px;
  }
  .part button {
    height: 32px;
    padding: 0 13px;
    border: 1px solid var(--line);
    border-radius: 8px;
    color: var(--text);
    font-size: 12.5px;
  }
  .part button:hover:not(:disabled) {
    border-color: var(--accent);
    background: var(--hover);
  }
  .part button:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
</style>
